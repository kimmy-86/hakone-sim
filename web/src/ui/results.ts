/** 結果と共有の画面 */
import { h } from "../dom";
import { formatTime } from "../format";
import type { Race } from "../race";
import { shareUrl } from "../store";
import type { Data, Scenario } from "../types";
import { sectionTable, table, timeTable } from "./tables";

export interface ResultsContext {
  data: Data;
  scenario: Scenario;
  /** 見るだけのときは null */
  reset: (() => void) | null;
}

export function renderResults(root: HTMLElement, race: Race, ctx: ResultsContext): void {
  const { data } = ctx;
  const byId = new Map(race.teams.map((t) => [t.team.id, t]));

  const awards = table(
    ["区間", "走者", "タイム"],
    race.sectionRanks.flatMap((ranked, i) =>
      ranked
        .filter((r) => r.rank === 1)
        .map((r) => {
          const t = byId.get(r.teamId)!;
          const record = r.value < data.course.sections[i]!.record.time;
          return h(
            "tr",
            {},
            h("td", {}, `${i + 1}区`),
            h("td", { class: "team", color: t.team.color }, t.runners[i]!, h("small", {}, t.team.short)),
            h("td", {}, formatTime(r.value), record ? h("small", { class: "record" }, "区間新") : null),
          );
        }),
    ),
  );

  const detail = h("div", {});
  const picker = h(
    "select",
    { "aria-label": "区間", onchange: () => drawDetail() },
    ...data.course.sections.map((s) => h("option", { value: String(s.section) }, `${s.section}区の順位`)),
  );
  const drawDetail = (): void => detail.replaceChildren(sectionTable(data, race, Number(picker.value)));
  drawDetail();

  root.replaceChildren(
    share(ctx),
    h("h2", {}, "総合順位"),
    timeTable(race, race.overall, true),
    h("h2", {}, "往路順位"),
    timeTable(race, race.outward),
    h("h2", {}, "復路順位"),
    timeTable(race, race.inbound),
    h("h2", {}, "区間賞"),
    awards,
    h("h2", {}, "区間成績"),
    picker,
    detail,
    h(
      "p",
      { class: "muted" },
      "総合タイムは10区間のタイムの和です。関東学生連合はオープン参加のため順位をつけません。",
    ),
    ctx.reset
      ? h(
          "button",
          {
            class: "danger",
            onclick: () => {
              if (confirm("区間配置・タイム・持ちタイムの上書きを、最初の状態に戻しますか？（いま開いている予想が戻ります）")) ctx.reset!();
            },
          },
          "最初の配置に戻す",
        )
      : "",
  );
}

function share(ctx: ResultsContext): HTMLElement {
  const output = h("input", { class: "share-url", readonly: true, hidden: true, "aria-label": "共有リンク" });
  const message = h("p", { class: "muted", role: "status" });
  const button = h(
    "button",
    {
      class: "primary",
      onclick: async () => {
        const url = shareUrl(ctx.scenario);
        output.value = url;
        output.hidden = false;
        try {
          await navigator.clipboard.writeText(url);
          message.textContent = "共有リンクをコピーしました。開いた人に同じ予想が表示されます。";
        } catch {
          output.select();
          message.textContent = "下のリンクをコピーしてください。";
        }
      },
    },
    "共有リンクを作る",
  );
  return h("div", { class: "share" }, button, message, output);
}
