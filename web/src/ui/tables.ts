/** シミュレーションと結果の両方で使う表 */
import { h } from "../dom";
import { formatGap, formatTime } from "../format";
import { rankBy, type Race, type Ranked, type TeamRun } from "../race";
import type { Data } from "../types";

export const teamCell = (t: TeamRun): HTMLElement => h("td", { class: "team", color: t.team.color }, t.team.short);
export const rankText = (rank: number | null): string => (rank == null ? "参考" : String(rank));

export function table(head: string[], rows: HTMLElement[]): HTMLElement {
  return h(
    "table",
    { class: "list" },
    h("thead", {}, h("tr", {}, ...head.map((v) => h("th", {}, v)))),
    h("tbody", {}, ...rows),
  );
}

/** タイムと1位との差の一覧 */
export function timeTable(race: Race, ranked: Ranked[], seedLine = false): HTMLElement {
  const byId = new Map(race.teams.map((t) => [t.team.id, t]));
  const top = ranked.find((r) => r.rank != null)?.value ?? 0;
  return table(
    ["順", "大学", "タイム", "差"],
    ranked.map((r) => {
      const gap = r.value - top;
      return h(
        "tr",
        { class: seedLine && r.rank === 10 ? "seed" : null },
        h("td", {}, rankText(r.rank)),
        teamCell(byId.get(r.teamId)!),
        h("td", {}, formatTime(r.value)),
        h("td", {}, r.rank === 1 ? "" : gap < 0 ? `-${formatTime(-gap)}` : formatGap(gap)),
      );
    }),
  );
}

/** 区間順位表。順位変動はその区間の前後の総合順位の差 */
export function sectionTable(data: Data, race: Race, section: number): HTMLElement {
  const byId = new Map(race.teams.map((t) => [t.team.id, t]));
  const overallAfter = (n: number): Map<string, number> =>
    new Map(rankBy(race.teams, (t) => t.times.slice(0, n).reduce((a, b) => a + b, 0)).map((r) => [r.teamId, r.rank ?? 0]));
  const before = section > 1 ? overallAfter(section - 1) : null;
  const after = overallAfter(section);
  const record = data.course.sections[section - 1]!.record.time;

  return table(
    ["区順", "大学・走者", "タイム", "総合"],
    race.sectionRanks[section - 1]!.map((r) => {
      const t = byId.get(r.teamId)!;
      const now = after.get(r.teamId)!;
      const change = before && now ? before.get(r.teamId)! - now : 0;
      return h(
        "tr",
        {},
        h("td", {}, rankText(r.rank)),
        h("td", { class: "team", color: t.team.color }, t.team.short, h("small", {}, t.runners[section - 1]!)),
        h("td", {}, formatTime(r.value), r.value < record && !t.team.open ? h("small", { class: "record" }, "区間新") : null),
        h(
          "td",
          {},
          now ? `${now}位` : "—",
          change ? h("small", { class: change > 0 ? "up" : "down" }, `${change > 0 ? "▲" : "▼"}${Math.abs(change)}`) : null,
        ),
      );
    }),
  );
}
