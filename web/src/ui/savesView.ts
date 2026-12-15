/** みんなの予想の一覧 */
import { h } from "../dom";
import type { Api, RemoteDoc } from "../remote";
import { listSaves, removeSave, type Saved } from "../saves";
import { storage } from "../store";
import { newId, type Sync } from "../sync";

export interface SavesContext {
  api: Api;
  sync: Sync;
  open: (doc: RemoteDoc) => void;
  createNew: () => void;
}

const REFRESH_MS = 30000;

export const dateTime = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
};

export function renderSaves(root: HTMLElement, ctx: SavesContext): () => void {
  const message = h("p", { class: "muted", role: "status" });
  const list = h("div", {}, h("p", { class: "muted" }, "読み込み中…"));
  const before = h("div", {});
  const failed = (error: unknown): void => {
    message.textContent = error instanceof Error ? error.message : "通信できませんでした";
  };

  function item(name: string, sub: string, button: HTMLElement): HTMLElement {
    return h("li", {}, h("span", { class: "who" }, h("b", {}, name), h("small", {}, sub)), button);
  }

  let shown = "";
  async function load(): Promise<void> {
    try {
      const { saves, deleted } = await ctx.api.list();
      message.textContent = "";
      const key = JSON.stringify([saves.map((s) => [s.id, s.version]), deleted, ctx.sync.doc?.id]);
      if (key === shown) return;
      shown = key;
      const trash = h(
        "details",
        {},
        h("summary", {}, `削除した予想（7日以内）${deleted.length}件`),
        h("ul", { class: "saves" }, ...deleted.map((d) => item(
          d.name,
          `${dateTime(d.deletedAt)} に削除`,
          h("button", { onclick: () => void ctx.api.undelete(d.id).then(load).catch(failed) }, "元に戻す"),
        ))),
      );
      list.replaceChildren(
        saves.length
          ? h("ul", { class: "saves" }, ...saves.map((s) => item(
              s.name,
              `${dateTime(s.updatedAt)} 更新`,
              s.id === ctx.sync.doc?.id
                ? h("button", { disabled: true }, "表示中")
                : h("button", { onclick: () => ctx.open(s) }, "開く"),
            )))
          : h("p", { class: "muted" }, "まだありません。上の「名前を付けて公開」で最初の予想を作れます。"),
        ...(deleted.length ? [trash] : []),
      );
    } catch (error) {
      failed(error);
      if (!shown) list.replaceChildren(h("button", { onclick: () => void load() }, "もう一度読み込む"));
    }
  }

  // 以前この端末だけに保存した予想は、みんなの予想へ移せる
  function drawBefore(): void {
    const saves = listSaves(storage);
    if (!saves.length) {
      before.replaceChildren();
      return;
    }
    const move = async (saved: Saved): Promise<void> => {
      try {
        await ctx.api.put({ id: newId(), name: saved.name, data: saved.data, base: 0, device: ctx.sync.device, snapshot: false });
        removeSave(storage, saved.name);
        drawBefore();
        await load();
      } catch (error) {
        failed(error);
        drawBefore();
      }
    };
    before.replaceChildren(
      h("h2", {}, "この端末に残っている予想"),
      h("p", { class: "muted" }, "「公開する」を押すと上の一覧に移り、みんなが見られます。"),
      h("ul", { class: "saves" }, ...saves.map((s) =>
        item(s.name, dateTime(s.savedAt), h("button", {
          onclick: (event: Event) => {
            (event.currentTarget as HTMLButtonElement).disabled = true;
            void move(s);
          },
        }, "公開する")))),
    );
  }

  root.replaceChildren(
    h("h2", {}, "みんなの予想"),
    h("button", { class: "primary wide", onclick: ctx.createNew }, "＋ 新しい予想を作る"),
    message,
    list,
    before,
  );
  drawBefore();
  void load();
  const timer = setInterval(() => void load(), REFRESH_MS);
  return () => clearInterval(timer);
}
