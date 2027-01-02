import "./style.css";
import { SHARED_URL } from "./config";
import { h } from "./dom";
import { createApi, post, type RemoteDoc } from "./remote";
import { applyOfficial, applyResults, decode, encode, initialScenario, isFixed, missingSlots, recalculate } from "./scenario";
import { loadData, openScenario, restoreBackup, save, storage } from "./store";
import { Sync } from "./sync";
import type { Scenario } from "./types";
import type { Applied } from "./scenario";
import { drawDocBar } from "./ui/docBar";
import { renderInput } from "./ui/input";
import { buildRace } from "./ui/raceData";
import { renderResults } from "./ui/results";
import { clockTime } from "./ui/docBar";
import { dateTime, renderSaves } from "./ui/savesView";
import { askName, sheet } from "./ui/sheets";
import { NAME_MAX } from "./saves";
import { renderSimulation } from "./ui/sim";
import { openTimeSheet } from "./ui/timeSheet";

type Tab = "input" | "sim" | "results";
const TABS: [Tab, string][] = [["input", "予想入力"], ["sim", "シミュレーション"], ["results", "結果・共有"]];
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
  /** この予想を開いた時点の内容。「開いた後の変更を分ける」で元に戻すのに使う */
  let baseline = encode(scenario);
  const locked = (): boolean => !!sync.doc && !sync.doc.editable;

  let bannerTimer: ReturnType<typeof setTimeout> | undefined;
  function notify(text: string, restore?: () => void): void {
    banner.replaceChildren(h("span", {}, text));
    if (restore) {
      banner.append(h("button", { onclick: () => { banner.hidden = true; restore(); } }, "自分の入力に戻す"));
    }
    banner.append(h("button", { "aria-label": "閉じる", onclick: () => (banner.hidden = true) }, "×"));
    banner.hidden = false;
    // 戻すボタンがないお知らせは、しばらくしたら消す
    clearTimeout(bannerTimer);
    if (!restore) bannerTimer = setTimeout(() => (banner.hidden = true), 6000);
  }
  const failed = (error: unknown): void => notify(error instanceof Error ? error.message : "通信できませんでした");

  /** 予想の中身を変えたら呼ぶ。まだ保存していない予想は、ここで自動的に保存を始める */
  function changed(snapshot = false): void {
    if (locked()) return;
    save(scenario);
    if (sync.doc) sync.changed(snapshot);
    else void sync.publish(autoName());
  }

  const autoName = (): string => `予想 ${dateTime(new Date().toISOString())}`;

  /** 「名前 2」「名前 3」…のうち、使っていない名前 */
  async function copyName(base: string): Promise<string> {
    let used: string[] = [base];
    try {
      used = (await api.list()).saves.map((v) => v.name);
    } catch {
      // 一覧が取れなければ、同じ名前になることを許して続ける
    }
    const stem = base.replace(/ \d+$/, "").slice(0, NAME_MAX - 4);
    let n = 2;
    while (used.includes(`${stem} ${n}`)) n++;
    return `${stem} ${n}`;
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

  /** 画面を作り直す。位置は変えない */
  function redraw(): void {
    const y = window.scrollY;
    show(tab);
    window.scrollTo(0, y);
  }

  /** 別の予想へ移る前に、いまの分を保存する。消えるものがあれば確かめる */
  async function canLeave(): Promise<boolean> {
    await sync.flush();
    const doc = sync.doc;
    const losing = doc ? doc.dirty : sync.touched;
    return !losing || confirm("保存していない変更は消えます。よろしいですか？");
  }

  async function openRemote(remote: RemoteDoc): Promise<void> {
    if (remote.id !== sync.doc?.id) {
      if (!(await canLeave()) || !load(remote.data)) return;
      sync.open(remote);
      baseline = encode(scenario);
      banner.hidden = true;
    }
    redraw();
  }

  async function createNew(): Promise<void> {
    if (!(await canLeave())) return;
    use(initialScenario(data));
    sync.detach();
    baseline = encode(scenario);
    void sync.publish(autoName());
    show("input");
  }

  function publish(): void {
    askName("名前を付けて保存", "", "保存", (name) => {
      baseline = encode(scenario);
      void sync.publish(name);
    });
  }

  /** いまの内容で新しい予想を作り、以後はそちらを編集する */
  async function duplicate(): Promise<void> {
    const doc = sync.doc;
    if (!doc) return;
    await sync.flush();
    const name = await copyName(doc.name);
    if (sync.doc !== doc) return;
    baseline = encode(scenario);
    void sync.publish(name);
    redraw();
    notify(`「${name}」を作りました。ここからの変更はこちらに保存します。`);
  }

  /** 予想を複製して、複製の方に取り込むもの */
  interface Import {
    title: string;
    /** 複製の名前の後ろに付ける */
    suffix: string;
    apply: () => Applied;
    notes: (a: Applied) => string[];
  }
  const officialImport: Import = {
    title: "区間エントリー",
    suffix: " 区間エントリー",
    apply: () => applyOfficial(data, scenario),
    notes: (a) => [
      `選手が変わる区間: ${a.changed}`,
      `引き継がない手入力タイム: ${a.lost}（元の予想には残ります）`,
      "同じ区間の同じ選手のタイムと、直した持ちタイムは引き継ぎます",
    ],
  };
  const resultsImport: Import = {
    title: "往路の結果",
    suffix: " 往路結果",
    apply: () => applyResults(data, scenario),
    notes: (a) => [
      "1〜5区は実際の走者とタイムになり、変えられません（5区は速報値）",
      `引き継がない手入力タイム: ${a.lost}（元の予想には残ります）`,
      "6〜10区の予想は引き継ぎます。往路で走った選手と当日変更で外れた選手がいる区間だけ、選手を替えます",
    ],
  };

  /** 注意を出してから、いまの予想を複製して、複製の方に反映する */
  function confirmImport(source: Import): void {
    const name = sync.doc?.name;
    const { close } = sheet(
      `${source.title}を反映`,
      h("p", {}, h("strong", {}, "予想を複製します。")),
      h("p", {}, `${source.title}は複製した方に反映します。${name ? `元の予想「${name}」` : "いまの内容"}は変わりません。`),
      h("ul", {}, ...source.notes(source.apply()).map((text) => h("li", {}, text))),
      h("button", { class: "primary wide", onclick: () => { close(); void reflect(source); } }, "複製して反映する"),
    );
  }

  async function reflect(source: Import): Promise<void> {
    // 元の予想を保存できていないうちは、移らない
    if (!sync.doc && encode(scenario) !== encode(initialScenario(data))) void sync.publish(autoName());
    if (!(await sync.flush())) {
      notify("元の予想を保存できなかったので、反映しませんでした。画面上の帯を確かめてください。");
      return;
    }
    const doc = sync.doc;
    const base = (doc?.name ?? autoName()).replace(new RegExp(`${source.suffix}( \\d+)?$`), "");
    const stem = `${base.slice(0, NAME_MAX - source.suffix.length - 4)}${source.suffix}`;
    let used: string[] = [];
    try {
      used = (await api.list()).saves.map((v) => v.name);
    } catch {
      // 一覧が取れなければ、同じ名前になることを許して続ける
    }
    let name = stem;
    for (let n = 2; used.includes(name); n++) name = `${stem} ${n}`;
    if (sync.doc !== doc) return;
    use(source.apply().scenario);
    baseline = encode(scenario);
    void sync.publish(name);
    redraw();
    notify(`複製して「${name}」を作り、${source.title}を反映しました。`);
  }

  /** 開いた後の変更を新しい予想に移し、元の予想は開いた時点に戻す */
  async function split(): Promise<void> {
    const doc = sync.doc;
    if (!doc) return;
    const mine = encode(scenario);
    const name = await copyName(doc.name);
    if (sync.doc !== doc || !load(baseline)) return;
    sync.changed(true);
    const restored = await sync.flush();
    load(mine);
    if (!restored) {
      sync.changed();
      redraw();
      notify("元の予想を戻せなかったので、分けませんでした。通信を確かめてください。");
      return;
    }
    baseline = mine;
    void sync.publish(name);
    redraw();
    notify(`変更は「${name}」に移し、「${doc.name}」は開いた時点に戻しました。`);
  }

  /** ほかの端末で更新されていたら取り込む */
  async function refresh(): Promise<void> {
    // 入力の途中で画面を作り直さない
    if (document.querySelector("dialog") || document.activeElement?.tagName === "INPUT") return;
    const remote = await sync.check();
    if (remote === "gone") {
      sync.detach();
      redraw();
      notify("開いていた予想は削除されました。内容は画面に残っています。");
    } else if (remote && load(remote.data)) {
      sync.open(remote);
      baseline = encode(scenario);
      redraw();
      notify(`ほかの端末の更新を反映しました（${clockTime(remote.updatedAt)}）`);
    }
  }

  async function reload(): Promise<void> {
    const doc = sync.doc;
    if (!doc) return;
    try {
      const remote = (await api.list()).saves.find((v) => v.id === doc.id);
      if (!remote) {
        sync.detach();
        notify("この予想は削除されました。内容は画面に残っています。");
      } else if (load(remote.data)) {
        sync.open(remote);
        baseline = encode(scenario);
      }
      redraw();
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

  function openList(): void {
    const body = h("div", {});
    const { close, element } = sheet("予想の一覧", body);
    const stop = renderSaves(body, {
      data,
      api,
      sync,
      open: (remote) => {
        close();
        stop();
        void openRemote(remote);
      },
      createNew: () => {
        close();
        stop();
        void createNew();
      },
    });
    element.addEventListener("close", stop);
    element.querySelector(".sheet-head button")!.addEventListener("click", stop);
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
      ...(encode(scenario) === baseline ? [] : [item("開いた後の変更を別の予想に分ける", () => void split())]),
      item("履歴から戻す", () => void openHistory()),
      item("この予想を削除", () => {
        if (!confirm(`「${doc.name}」を削除しますか？7日間は一覧から戻せます。`)) return;
        void api.remove(doc.id).then(() => {
          use(initialScenario(data));
          sync.detach();
          show("input");
          openList();
        }).catch(failed);
      }, "danger"),
    );
  }

  function drawBar(): void {
    drawDocBar(bar, sync, {
      list: openList,
      publish,
      duplicate: () => void duplicate(),
      menu: openMenu,
      edit: () => {
        sync.edit();
        baseline = encode(scenario);
        redraw();
      },
      reload: () => {
        if (confirm("この端末の変更を捨てて、ほかで更新された内容を読み込みますか？")) void reload();
      },
      keepAsCopy: () => void duplicate(),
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
      renderInput(view, { data, scenario, changed: () => changed(), locked: locked(), official: () => confirmImport(officialImport), results: () => confirmImport(resultsImport) });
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
      leave = renderSimulation(view, data, scenario, race, locked() ? null : (section) =>
        openTimeSheet(data, scenario, section, () => {
          changed();
          show("sim");
        }));
    } else {
      renderResults(view, race, {
        data,
        scenario,
        reset: locked() ? null : () => {
          // 反映した結果は、最初の配置に戻しても残す
          const fixed = Object.values(scenario.slots).some((list) => list.some(isFixed));
          const initial = initialScenario(data);
          scenario = fixed ? applyResults(data, initial).scenario : initial;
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
  baseline = encode(scenario);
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
