/** 入力内容からレースを作る。未入力があれば null */
import { missingSlots, playerOf } from "../scenario";
import { simulate, type Entry, type Race } from "../race";
import type { Data, Scenario } from "../types";

export function buildRace(data: Data, scenario: Scenario): Race | null {
  if (missingSlots(data, scenario).length) return null;
  const entries: Entry[] = data.teams.map((team) => {
    const slots = scenario.slots[team.id]!;
    return {
      team,
      runners: slots.map((s) => playerOf(data, team.id, s.player)!.name),
      times: slots.map((s) => s.time!),
    };
  });
  return simulate(data.course, entries);
}
