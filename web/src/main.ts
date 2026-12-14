import "./style.css";
import { h } from "./dom";
import { initialScenario, missingSlots, recalculate } from "./scenario";
import { loadData, openScenario, replaceScenario, restoreBackup, save } from "./store";
import { renderInput } from "./ui/input";
import { buildRace } from "./ui/raceData";
import { renderResults } from "./ui/results";
import { renderSaves } from "./ui/savesView";
import { renderSimulation } from "./ui/sim";
import { openTimeSheet } from "./ui/timeSheet";

type Tab = "input" | "sim" | "results" | "saves";
const TABS: [Tab, string][] = [["input", "予想入力"], ["sim", "シミュレーション"], ["results", "結果・共有"], ["saves", "保存一覧"]];

async function start(app: HTMLElement): Promise<void> {
  const data = await loadData();
  const opened = openScenario(data);
  let scenario = opened.scenario;
  // モデルを更新したあとでも、標準・最速のタイムは今の式に合わせる
  recalculate(data, scenario);

  const view = h("div", { class: "view" });
  const nav = h("nav", { class: "tabs" });
  const banner = h("div", { class: "banner", hidden: true });
  function notify(text: string, canRestore: boolean): void {
    banner.replaceChildren(h("span", {}, text));
    if (canRestore) {
      banner.append(
        h("button", {
          onclick: () => {
            scenario = restoreBackup(data) ?? scenario;
            recalculate(data, scenario);
            banner.hidden = true;
            show("input");
          },
        }, "自分の入力に戻す"),
      );
    }
    banner.append(h("button", { "aria-label": "閉じる", onclick: () => (banner.hidden = true) }, "×"));
    banner.hidden = false;
  }
  if (opened.notice) notify(opened.notice, opened.canRestore);

  let leave: (() => void) | undefined;
  function show(tab: Tab): void {
    leave?.();
    leave = undefined;
    nav.querySelectorAll("button").forEach((b) => b.setAttribute("aria-current", String(b.dataset.tab === tab)));
    view.className = `view view-${tab}`;
    window.scrollTo(0, 0);

    if (tab === "input") {
      renderInput(view, { data, scenario, changed: () => save(scenario), openSimulation: () => show("sim") });
      return;
    }
    if (tab === "saves") {
      renderSaves(view, {
        data,
        scenario,
        open: (next, name) => {
          recalculate(data, next);
          const changed = replaceScenario(next);
          scenario = next;
          notify(`「${name}」を開きました`, changed);
          show("input");
        },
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
          save(scenario);
          show("sim");
        }));
    } else {
      renderResults(view, race, {
        data,
        scenario,
        reset: () => {
          scenario = initialScenario(data);
          save(scenario);
          show("input");
        },
      });
    }
  }

  nav.append(...TABS.map(([tab, label]) => h("button", { "data-tab": tab, onclick: () => show(tab) }, label)));
  app.replaceChildren(
    h("header", { class: "app-head" }, h("h1", {}, `第${data.course.edition}回 箱根駅伝 予想シミュレーター`), h("small", {}, "非公式")),
    banner,
    view,
    nav,
  );
  show("input");
}

const app = document.querySelector<HTMLElement>("#app")!;
app.textContent = "読み込み中…";
start(app).catch((error: unknown) => {
  console.error(error);
  app.textContent = "データを読み込めませんでした。時間をおいて再読み込みしてください。";
});
