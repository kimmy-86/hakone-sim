/** 選手の持ちタイム・過去の成績と、前回大会の同じ大学の記録の表示 */
import { h } from "../dom";
import { formatPb, formatTime } from "../format";
import { bestPb, effectivePb, PB_KEYS, PB_LABEL, predict } from "../predict";
import { playerOf } from "../scenario";
import type { Data, LastLeg, Player, Scenario, Team } from "../types";

export const lastRank = (leg: LastLeg): string => (leg.rank ? `（区間${leg.rank}位）` : "（参考）");

/** 「昨年の早大 名前 1:02:30（区間3位）」の1行 */
export function lastYearLine(data: Data, team: Team, section: number): HTMLElement {
  const legs = data.lastYear[team.id];
  const leg = legs?.[section - 1];
  return h(
    "p",
    { class: "last-year" },
    h("small", {}, `昨年の${team.short} ${section}区`),
    leg
      ? h("span", {}, h("b", {}, leg.runner), ` ${leg.time == null ? "記録なし" : formatTime(leg.time) + lastRank(leg)}`)
      : h("span", { class: "muted" }, legs ? "記録なし" : "出場なし"),
  );
}

/** 持ちタイムの一覧。★は予想に使っている記録 */
export function pbList(data: Data, scenario: Scenario, player: Player): HTMLElement {
  const pb = effectivePb(player, scenario.overrides);
  const best = bestPb(player, data.model, scenario.overrides);
  return h(
    "dl",
    { class: "pbs" },
    ...PB_KEYS.map((key) =>
      h(
        "div",
        { class: best?.key === key ? "best" : null },
        h("dt", {}, PB_LABEL[key], best?.key === key ? " ★" : "", scenario.overrides[player.id]?.[key] != null ? "（上書き）" : ""),
        h("dd", {}, pb[key] == null ? "—" : formatPb(pb[key]!)),
      ),
    ),
  );
}

/** 第98回以降の箱根の出走記録 */
export function pastRuns(data: Data, player: Player, section: number): HTMLElement {
  const past = data.history[player.id];
  if (!past?.length) return h("p", { class: "muted" }, "箱根の出走記録なし（第98回以降）");
  return h(
    "ul",
    { class: "runs" },
    ...past.map((r) =>
      h(
        "li",
        { class: r.section === section ? "same" : null },
        `第${r.edition}回 ${r.section}区 ${formatTime(r.time)}${r.rank ? `（区間${r.rank}位）` : "（参考）"}`,
      ),
    ),
  );
}

/** ある区間に起用している選手の持ちタイム・予想・過去の成績 */
export function playerDetail(data: Data, scenario: Scenario, team: Team, section: number): HTMLElement {
  const player = playerOf(data, team.id, scenario.slots[team.id]![section - 1]!.player);
  if (!player) return h("p", { class: "muted" }, "選手が選ばれていません。");
  const p = predict(player, team.name, section, data.model, scenario.overrides);
  return h(
    "div",
    { class: "player-detail" },
    h(
      "p",
      { class: "player-name" },
      h("b", {}, player.name),
      h("small", {}, `${player.grade ?? "-"}年${player.captain ? " 主将" : ""}${player.school ? ` ${player.school}` : ""}`),
    ),
    pbList(data, scenario, player),
    h("p", { class: "muted" }, p ? `${section}区の予想 標準 ${formatTime(p.std)}・最速 ${formatTime(p.fast)}` : "予想なし"),
    pastRuns(data, player, section),
  );
}
