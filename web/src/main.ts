import "./style.css";
import { SHARED_URL } from "./config";
import { h } from "./dom";
import { createApi, post, type RemoteDoc } from "./remote";
import { decode, encode, initialScenario, missingSlots, recalculate } from "./scenario";
import { loadData, openScenario, restoreBackup, save, storage } from "./store";
import { Sync } from "./sync";
import type { Scenario } from "./types";
import { drawDocBar } from "./ui/docBar";
import { renderInput } from "./ui/input";
import { buildRace } from "./ui/raceData";
import { renderResults } from "./ui/results";
import { dateTime, renderSaves } from "./ui/savesView";
import { askName, sheet } from "./ui/sheets";
import { renderSimulation } from "./ui/sim";
import { openTimeSheet } from "./ui/timeSheet";

type Tab = "input" | "sim" | "results" | "saves";
const TABS: [Tab, string][] = [["input", "予想入力"], ["sim", "シミュレーション"], ["results", "結果・共有"], ["saves", "みんなの予想"]];
/** ほかの端末の更新を確かめる間隔 */
const CHECK_MS = 60000;

async function start(app: HTMLElement): Promise<void> {
  const data = await loadData();
  const opened = openScenario(data);
  let scenario = opened.scenario;
  // モデルを更新したあとでも、標準・最速のタイムは今の式に合わせる
  recalculate(data, scenario);

  const view = h("div", { class: "view" });
  const nav = h("nav", { class: "tabs" });
  const bar = h("div", { class: "docbar" });
  const banner = h("div", { class: "banner", hidden: true });
  const api = createApi(post(SHARED_URL));
  const sync = new Sync(api, storage, () => encode(scenario), () => drawBar());
  let tab: Tab = "input";

  function notify(text: string, restore?: () => void): void {
    banner.replaceChildren(h("span", {}, text));
    if (restore) {
      banner.append(h("button", { onclick: () => { banner.hidden = true; restore(); } }, "自分の入力に戻す"));
    }
    banner.append(h("button", { "aria-label": "閉じる", onclick: () => (banner.hidden = true) }, "×"));
    banner.hidden = false;
  }
  const failed = (error: unknown): void => notify(error instanceof Error ? error.message : "通信できませんでした");

  /** 予想の中身を変えたら呼ぶ */
  function changed(snapshot = false): void {
    save(scenario);
    sync.changed(snapshot);
  }

  /** 表示する予想を差し替える */
  function use(next: Scenario): void {
    scenario = next;
    recalculate(data, scenario);
    save(scenario);
  }

  function load(text: string): boolean {
    const next = decode(data, text);
    if (next) use(next);
    else notify("この予想は読み取れませんでした");
    return !!next;
  }

  /** 別の予想へ移る前に、いまの分を保存する。消えるものがあれば確かめる */
  async function canLeave(): Promise<boolean> {
    await sync.flush();
    const doc = sync.doc;
    const losing = doc ? doc.dirty : sync.touched;
    return !losing || confirm("保存していない変更は消えます。よろしいですか？");
  }

  async function openRemote(remote: RemoteDoc): Promise<void> {
    if (!(await canLeave()) || !load(remote.data)) return;
    sync.open(remote);
    show("input");
  }

  async function createNew(): Promise<void> {
    if (!(await canLeave())) return;
    use(initialScenario(data));
    sync.detach();
    show("input");
  }

  function publish(initial = ""): void {
    askName("名前を付けて公開", initial, "公開", (name) => void sync.publish(name));
  }

  const copyName = (): string => (sync.doc ? `${sync.doc.name}のコピー`.slice(0, 30) : "");

  /** ほかの端末で更新されていたら取り込む */
  async function refresh(): Promise<void> {
    // 入力の途中で画面を作り直さない
    if (document.querySelector("dialog") || document.activeElement?.tagName === "INPUT") return;
    const remote = await sync.check();
    if (remote === "gone") {
      sync.detach();
      notify("開いていた予想は削除されました。内容は下書きとして残っています。");
    } else if (remote && load(remote.data)) {
      sync.open(remote);
      const y = window.scrollY;
      show(tab);
      window.scrollTo(0, y);
      notify("ほかの端末の更新を反映しました");
    }
  }

  async function reload(): Promise<void> {
    const doc = sync.doc;
    if (!doc) return;
    try {
      const remote = (await api.list()).saves.find((s) => s.id === doc.id);
      if (!remote) {
        sync.detach();
        notify("この予想は削除されました。内容は下書きとして残っています。");
      } else if (load(remote.data)) {
        sync.open(remote);
        show(tab);
      }
    } catch (error) {
      failed(error);
    }
  }

  async function openHistory(): Promise<void> {
    const doc = sync.doc;
    if (!doc) return;
    const body = h("div", {}, h("p", { class: "muted" }, "読み込み中…"));
    const { close } = sheet("履歴から戻す", h("p", { class: "muted" }, "編集中は約10分ごとに控えを残し、7日間保管します。"), body);
    try {
      await sync.flush();
      const snapshots = await api.history(doc.id);
      body.replaceChildren(
        snapshots.length
          ? h("ul", { class: "saves" }, ...snapshots.map((s) => h(
              "li",
              {},
              h("span", { class: "who" }, h("b", {}, dateTime(s.savedAt)), h("small", {}, s.name)),
              h("button", {
                onclick: () => {
                  if (!confirm(`${dateTime(s.savedAt)} の内容に戻しますか？いまの内容も控えに残ります。`)) return;
                  close();
                  if (sync.doc !== doc || !load(s.data)) return;
                  changed(true);
                  void sync.flush();
                  show(tab);
                },
              }, "戻す"),
            )))
          : h("p", { class: "muted" }, "控えはまだありません。"),
      );
    } catch (error) {
      body.replaceChildren(h("p", { class: "down" }, error instanceof Error ? error.message : "読み込めませんでした"));
    }
  }

  function openMenu(): void {
    const doc = sync.doc;
    if (!doc) return;
    const list = h("div", { class: "menu-list" });
    const { close } = sheet(doc.name, list);
    const item = (label: string, action: () => void, className = ""): HTMLElement =>
      h("button", { class: className, onclick: () => { close(); action(); } }, label);
    list.append(
      item("名前を変更", () => askName("名前を変更", doc.name, "変更", (name) => void sync.rename(name))),
      item("コピーして別の予想を作る", () => publish(copyName())),
      item("履歴から戻す", () => void openHistory()),
      item("新しい予想を作る", () => void createNew()),
      item("この予想を削除", () => {
        if (!confirm(`「${doc.name}」を削除しますか？7日間は「みんなの予想」から戻せます。`)) return;
        void api.remove(doc.id).then(() => {
          sync.detach();
          show("saves");
        }).catch(failed);
      }, "danger"),
    );
  }

  function drawBar(): void {
    drawDocBar(bar, sync, {
      publish: () => publish(),
      menu: openMenu,
      edit: () => void sync.edit(),
      copy: () => publish(copyName()),
      reload: () => {
        if (confirm("この端末の変更を捨てて、ほかで更新された内容を読み込みますか？")) void reload();
      },
      retry: () => void sync.flush(),
    });
  }

  let leave: (() => void) | undefined;
  function show(next: Tab): void {
    leave?.();
    leave = undefined;
    tab = next;
    nav.querySelectorAll("button").forEach((b) => b.setAttribute("aria-current", String(b.dataset.tab === tab)));
    view.className = `view view-${tab}`;
    window.scrollTo(0, 0);

    if (tab === "input") {
      renderInput(view, { data, scenario, changed: () => changed(), openSimulation: () => show("sim") });
      return;
    }
    if (tab === "saves") {
      leave = renderSaves(view, {
        api,
        sync,
        open: (remote) => void openRemote(remote),
        createNew: () => void createNew(),
      });
      return;
    }
    const race = buildRace(data, scenario);
    if (!race) {
      const count = missingSlots(data, scenario).reduce((n, m) => n + m.sections.length, 0);
      view.replaceChildren(
        h("p", {}, `未入力の区間が ${count} あります。すべて埋めるとシミュレーションできます。`),
        h("button", { class: "primary", onclick: () => show("input") }, "予想入力で確認する"),
      );
    } else if (tab === "sim") {
      leave = renderSimulation(view, data, race, (section) =>
        openTimeSheet(data, scenario, section, () => {
          changed();
          show("sim");
        }));
    } else {
      renderResults(view, race, {
        data,
        scenario,
        reset: () => {
          scenario = initialScenario(data);
          changed(true);
          show("input");
        },
      });
    }
  }

  nav.append(...TABS.map(([id, label]) => h("button", { "data-tab": id, onclick: () => show(id) }, label)));
  app.replaceChildren(
    h("header", { class: "app-head" }, h("h1", {}, `第${data.course.edition}回 箱根駅伝 予想シミュレーター`), h("small", {}, "非公式")),
    bar,
    banner,
    view,
    nav,
  );

  if (opened.fromLink) sync.stash();
  if (opened.notice) {
    notify(opened.notice, opened.canRestore
      ? () => {
          const restored = restoreBackup(data);
          if (!restored) return;
          use(restored);
          sync.unstash();
          void sync.flush();
          show("input");
        }
      : undefined);
  }
  drawBar();
  show("input");

  // 閉じる・切り替えるときに送り、戻ってきたら残りを送って他の端末の更新を取り込む
  const catchUp = (): void => void sync.flush().then(refresh).catch(() => {});
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") sync.sendNow();
    else catchUp();
  });
  window.addEventListener("pagehide", () => sync.sendNow());
  window.addEventListener("online", catchUp);
  setInterval(() => {
    if (document.visibilityState === "visible") void refresh().catch(() => {});
  }, CHECK_MS);
  catchUp();
}

const app = document.querySelector<HTMLElement>("#app")!;
app.textContent = "読み込み中…";
start(app).catch((error: unknown) => {
  console.error(error);
  app.textContent = "データを読み込めませんでした。時間をおいて再読み込みしてください。";
});
