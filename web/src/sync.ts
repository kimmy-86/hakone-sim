/** いま開いている予想を、保存先へ自動で反映する */
import { Refused, type Api, type RemoteDoc } from "./remote";
import type { KeyValue } from "./saves";

export interface Doc {
  id: string;
  name: string;
  version: number;
  /** false は「見るだけ」。変更は保存先へ送らない */
  editable: boolean;
  /** 手元に、保存先へ反映していない変更がある */
  dirty: boolean;
}

export type Status = "saved" | "pending" | "saving" | "error" | "conflict";

export const DOC_KEY = "hakone103:doc";
export const DOC_BACKUP_KEY = "hakone103:doc-backup";
export const MINE_KEY = "hakone103:mine";
export const DEVICE_KEY = "hakone103:device";

/** 手が止まってから送るまで。入力し続けていても、この間隔では必ず送る */
const IDLE_MS = 3000;
const MAX_WAIT_MS = 20000;
const RETRY_MS = 30000;

export const newId = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");

interface Stored {
  doc: Doc | null;
  /** 公開していない下書きに手を入れた */
  touched: boolean;
}

export class Sync {
  doc: Doc | null = null;
  touched = false;
  status: Status = "saved";
  savedAt: string | null = null;
  error = "";
  readonly device: string;

  private changes = 0;
  private waitingSince = 0;
  private forceSnapshot = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private sending: Promise<void> | null = null;

  constructor(
    private readonly api: Api,
    private readonly store: KeyValue,
    /** いまの予想を文字列にしたもの */
    private readonly current: () => string,
    private readonly onChange: () => void = () => {},
  ) {
    this.device = store.get(DEVICE_KEY) || newId();
    store.set(DEVICE_KEY, this.device);
    this.load(DOC_KEY);
  }

  private load(key: string): void {
    try {
      const stored = JSON.parse(this.store.get(key) ?? "") as Stored;
      this.doc = stored.doc;
      this.touched = stored.touched === true;
    } catch {
      this.doc = null;
      this.touched = false;
    }
    // 以前の版は「見るだけ」でも変更できた。残っていれば捨てて、保存先の内容を取り直す
    if (this.doc && !this.doc.editable && this.doc.dirty) {
      this.doc.dirty = false;
      this.doc.version = 0;
    }
    this.status = this.doc?.dirty ? "pending" : "saved";
  }

  private persist(): void {
    this.store.set(DOC_KEY, JSON.stringify({ doc: this.doc, touched: this.touched } satisfies Stored));
  }

  private update(): void {
    this.persist();
    this.onChange();
  }

  /** この端末で作ったか、編集を選んだことがある予想は、開くとすぐ編集できる */
  private mine(): string[] {
    try {
      const list: unknown = JSON.parse(this.store.get(MINE_KEY) ?? "");
      return Array.isArray(list) ? list.filter((v): v is string => typeof v === "string") : [];
    } catch {
      return [];
    }
  }

  private remember(id: string): void {
    this.store.set(MINE_KEY, JSON.stringify([id, ...this.mine().filter((v) => v !== id)].slice(0, 500)));
  }

  /** 予想の中身を変えたら呼ぶ */
  changed(snapshot = false): void {
    if (!this.doc) {
      this.touched = true;
      this.update();
      return;
    }
    if (!this.doc.editable) return;
    this.doc.dirty = true;
    this.changes += 1;
    this.forceSnapshot ||= snapshot;
    if (this.status !== "conflict") {
      this.status = "pending";
      this.waitingSince ||= Date.now();
      this.schedule(Math.min(IDLE_MS, Math.max(0, this.waitingSince + MAX_WAIT_MS - Date.now())));
    }
    this.update();
  }

  private schedule(delay: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), delay);
  }

  /** 送っていない変更を今すぐ送る。残らなければ true */
  async flush(): Promise<boolean> {
    while (this.sending) await this.sending;
    const doc = this.doc;
    if (!doc?.editable || !doc.dirty) return true;
    if (this.status === "conflict") return false;
    this.sending = this.send(doc).finally(() => (this.sending = null));
    await this.sending;
    return this.doc !== doc || !doc.dirty;
  }

  private request(doc: Doc) {
    return {
      id: doc.id, name: doc.name, data: this.current(), base: doc.version,
      device: this.device, snapshot: this.forceSnapshot,
    };
  }

  private async send(doc: Doc): Promise<void> {
    clearTimeout(this.timer);
    this.waitingSince = 0;
    const sent = this.changes;
    const request = this.request(doc);
    this.status = "saving";
    this.onChange();
    try {
      const result = await this.api.put(request);
      if (this.doc !== doc) return;
      if ("conflict" in result) {
        this.status = "conflict";
      } else {
        doc.version = result.version;
        this.savedAt = result.updatedAt;
        this.forceSnapshot = false;
        if (sent === this.changes) {
          doc.dirty = false;
          this.status = "saved";
        } else {
          this.status = "pending";
          this.schedule(IDLE_MS);
        }
      }
    } catch (error) {
      if (this.doc !== doc) return;
      if (error instanceof Refused && error.gone) {
        // ほかの端末で削除された。内容は下書きとして手元に残す
        this.doc = null;
        this.touched = true;
        this.status = "saved";
      } else {
        this.status = "error";
        this.error = error instanceof Error ? error.message : "保存できませんでした";
        this.schedule(RETRY_MS);
      }
    }
    this.update();
  }

  /** 画面を閉じるとき。返事は待てないので、送るだけ送る */
  sendNow(): void {
    const doc = this.doc;
    if (!doc?.editable || !doc.dirty || this.status === "conflict") return;
    void this.api.put(this.request(doc), true).catch(() => {});
  }

  private reset(doc: Doc | null): void {
    clearTimeout(this.timer);
    this.doc = doc;
    this.touched = false;
    this.status = "saved";
    this.savedAt = null;
    this.changes = 0;
    this.waitingSince = 0;
    this.forceSnapshot = false;
    this.update();
  }

  /** 一覧から開いた。中身の反映は呼ぶ側で行う */
  open(remote: RemoteDoc): void {
    this.reset({
      id: remote.id, name: remote.name, version: remote.version,
      editable: this.mine().includes(remote.id), dirty: false,
    });
    this.savedAt = remote.updatedAt;
    this.onChange();
  }

  /** 下書きに戻る */
  detach(): void {
    this.reset(null);
  }

  /** いまの内容を、新しい予想として公開する */
  async publish(name: string): Promise<boolean> {
    const doc: Doc = { id: newId(), name, version: 0, editable: true, dirty: true };
    this.remember(doc.id);
    this.reset(doc);
    this.status = "pending";
    return this.flush();
  }

  /** 「見るだけ」をやめて編集できるようにする */
  edit(): void {
    if (!this.doc) return;
    this.doc.editable = true;
    this.remember(this.doc.id);
    this.update();
  }

  async rename(name: string): Promise<boolean> {
    if (!this.doc) return true;
    this.doc.name = name;
    this.changed();
    return this.flush();
  }

  /** ほかの端末の更新があれば返す。手元に未反映の変更がある間は調べない */
  async check(): Promise<RemoteDoc | "gone" | null> {
    const doc = this.doc;
    if (!doc || doc.dirty || this.sending) return null;
    const { saves } = await this.api.list();
    if (this.doc !== doc || doc.dirty || this.sending) return null;
    const remote = saves.find((s) => s.id === doc.id);
    if (!remote) return "gone";
    return remote.version > doc.version ? remote : null;
  }

  /** 別のものに置き換える前に退避する（共有リンクを開いたとき） */
  stash(): void {
    this.store.set(DOC_BACKUP_KEY, JSON.stringify({ doc: this.doc, touched: this.touched } satisfies Stored));
    this.reset(null);
  }

  unstash(): void {
    clearTimeout(this.timer);
    this.load(DOC_BACKUP_KEY);
    this.update();
  }
}
