/** シミュレーション画面で大学をタップしたときのシート。区間の選手と、昨年との比較 */
import { h } from "../dom";
import { formatGap, formatTime } from "../format";
import type { Race } from "../race";
import type { Data, Scenario } from "../types";
import { isFixed } from "../scenario";
import { lastYearLine, playerDetail } from "./playerInfo";
import { sheet } from "./sheets";
import { rankText, table } from "./tables";

export function openTeamSheet(
  data: Data,
  scenario: Scenario,
  race: Race,
  teamId: string,
  first: number,
  editTimes: ((section: number) => void) | null,
): void {
  const run = race.teams.find((t) => t.team.id === teamId)!;
  const team = run.team;
  const lastLegs = data.lastYear[teamId];
  const body = h("div", {});
  let section = first;

  const rankOf = (n: number): number | null => race.sectionRanks[n - 1]!.find((r) => r.teamId === teamId)!.rank;
  const rankLabel = (n: number): string => (rankOf(n) == null ? "参考" : `区間${rankOf(n)}位`);

  function draw(): void {
    const last = lastLegs?.[section - 1];
    const time = run.times[section - 1]!;
    const diff = last?.time == null ? null : time - last.time;

    const rows = data.course.sections.map(({ section: n }) => {
      const leg = lastLegs?.[n - 1];
      return h(
        "tr",
        { class: n === section ? "current" : null, onclick: () => { section = n; draw(); element.scrollTop = 0; } },
        h("td", {}, h("button", { class: "link", "aria-label": `${n}区を表示` }, `${n}区`)),
        h("td", {}, run.runners[n - 1]!, h("small", {}, `${formatTime(run.times[n - 1]!)}・${rankText(rankOf(n))}${rankOf(n) == null ? "" : "位"}`)),
        h(
          "td",
          {},
          leg ? leg.runner : "—",
          leg?.time == null ? null : h("small", {}, `${formatTime(leg.time)}・${leg.rank ? `${leg.rank}位` : "参考"}`),
        ),
      );
    });

    body.replaceChildren(
      h(
        "p",
        { class: "this-time" },
        h("small", {}, `${section}区 この予想のタイム`),
        h("strong", {}, formatTime(time)),
        h("span", {}, rankLabel(section)),
        diff == null ? null : h("small", {}, diff === 0 ? "昨年と同じ" : `昨年より${formatGap(Math.abs(diff)).slice(1)}${diff < 0 ? "速い" : "遅い"}`),
      ),
      playerDetail(data, scenario, team, section),
      lastYearLine(data, team, section),
      editTimes && !isFixed(scenario.slots[teamId]![section - 1]!) ? h("button", { class: "wide", onclick: () => { close(); editTimes(section); } }, `✎ ${section}区のタイムを直す`) : "",
      h("h3", {}, "全区間の比較（行をタップで切り替え）"),
      table(["区", "この予想", "昨年"], rows),
    );
  }

  const { close, element } = sheet(`${team.short}の選手`, body);
  element.classList.add("team-sheet");
  element.style.setProperty("--team", team.color);
  draw();
}
