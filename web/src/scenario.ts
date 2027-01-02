import LZString from "lz-string";
import { isSectionTime, PB_RANGE } from "./format";
import { bestPb, PB_KEYS, predict } from "./predict";
import type { Data, PastRun, Player, Scenario, Slot, Team, TimeSource } from "./types";

export const STORAGE_KEY = "hakone103:scenario:2";
export const BACKUP_KEY = "hakone103:backup";
export const HASH_PREFIX = "#s=";

/** 空き区間を仮に埋める順。主要区間から速い選手を置く */
const AUTO_ORDER = [2, 3, 4, 1, 9, 5, 6, 7, 8, 10];
// 保存・共有の番号になるので、並びは変えずに後ろへ足す
const SOURCES: TimeSource[] = ["std", "fast", "manual", "last", "result"];

export const emptySlot = (): Slot => ({ player: null, time: null, source: null });

export function playerOf(data: Data, teamId: string, playerId: string | null): Player | undefined {
  return data.players[teamId]?.find((p) => p.id === playerId);
}

/** 前回大会の記録 */
export function lastRun(data: Data, playerId: string): PastRun | undefined {
  return data.history[playerId]?.find((r) => r.edition === data.course.edition - 1);
}

/** 前回大会で同じ区間を走っていれば、そのタイム */
export function lastTime(data: Data, playerId: string, section: number): number | null {
  const run = lastRun(data, playerId);
  return run?.section === section ? run.time : null;
}

/** 選手を置いたときのタイムの出どころ。前回の記録があれば最優先 */
const defaultSource = (data: Data, playerId: string, section: number): TimeSource =>
  lastTime(data, playerId, section) != null ? "last" : "std";

function setPlayer(data: Data, slot: Slot, section: number, playerId: string | null): void {
  slot.player = playerId;
  slot.time = null;
  slot.source = playerId ? defaultSource(data, playerId, section) : null;
}

export function initialScenario(data: Data): Scenario {
  const slots: Scenario["slots"] = {};
  for (const team of data.teams) {
    slots[team.id] = Array.from({ length: 10 }, (_, i) => {
      const slot = emptySlot();
      setPlayer(data, slot, i + 1, playerOf(data, team.id, data.lineup[team.id]?.[i] ?? null)?.id ?? null);
      return slot;
    });
  }
  const scenario: Scenario = { slots, overrides: {} };
  recalculate(data, scenario);
  return scenario;
}

/** last / std / fast のタイムを、今の選手の記録と持ちタイムで入れ直す */
export function recalculate(data: Data, scenario: Scenario): void {
  for (const team of data.teams) {
    scenario.slots[team.id]?.forEach((slot, i) => {
      if (slot.source === "last") {
        const time = slot.player ? lastTime(data, slot.player, i + 1) : null;
        if (time != null) {
          slot.time = time;
          return;
        }
        slot.source = "std";
      }
      if (slot.source !== "std" && slot.source !== "fast") return;
      const player = playerOf(data, team.id, slot.player);
      const p = player && predict(player, team.name, i + 1, data.model, scenario.overrides);
      if (p) slot.time = p[slot.source];
      else {
        slot.time = null;
        slot.source = null;
      }
    });
  }
}

/** 結果で確定した区間。選手もタイムも変えられない */
export const isFixed = (slot: Slot): boolean => slot.source === "result";

/** 結果を反映した予想で、残りの区間を走れない選手（往路で出走した選手と、当日変更で外れた選手） */
export function ineligible(data: Data, scenario: Scenario, teamId: string): Set<string> {
  const fixed = (scenario.slots[teamId] ?? []).filter(isFixed);
  if (!fixed.length) return new Set();
  const entered = data.official?.[teamId]?.slice(0, 5) ?? [];
  return new Set([...entered, ...fixed.map((s) => s.player!)]);
}

/** 1〜5区を結果にし、6〜10区に走れない選手がいれば区間エントリーの選手に替える */
function fixResults(data: Data, scenario: Scenario, team: Team): void {
  const legs = data.results?.legs[team.id];
  const slots = scenario.slots[team.id]!;
  if (!legs) return;
  legs.forEach(([player, time], i) => (slots[i] = { player, time, source: "result" }));
  const out = ineligible(data, scenario, team.id);
  for (let i = legs.length; i < slots.length; i++) {
    const slot = slots[i]!;
    if (!slot.player || !out.has(slot.player)) continue;
    setPlayer(data, slot, i + 1, null);
    const used = new Set(slots.map((s) => s.player));
    const entered = data.official?.[team.id]?.[i];
    const free = (id: string): boolean => !used.has(id) && !out.has(id);
    const next = entered && free(entered)
      ? entered
      : (data.players[team.id] ?? [])
          .filter((p) => free(p.id))
          .sort((a, b) => (bestPb(a, data.model, scenario.overrides)?.x ?? Infinity)
            - (bestPb(b, data.model, scenario.overrides)?.x ?? Infinity))[0]?.id;
    setPlayer(data, slot, i + 1, next ?? null);
  }
}

/** 往路の結果を反映した写しを作る。元の scenario は変えない */
export function applyResults(data: Data, scenario: Scenario): Applied {
  const next = structuredClone(scenario);
  let changed = 0;
  let lost = 0;
  for (const team of data.teams) {
    const before = scenario.slots[team.id]!;
    fixResults(data, next, team);
    next.slots[team.id]!.forEach((slot, i) => {
      const old = before[i]!;
      const replaced = old.player !== slot.player;
      const fixedNow = isFixed(slot) && !isFixed(old);
      if (replaced || fixedNow) changed += 1;
      if (old.source === "manual" && (replaced || fixedNow)) lost += 1;
    });
  }
  recalculate(data, next);
  return { scenario: next, changed, lost };
}

/** 区間の選手を決める。ほかの区間にいる選手を選んだら、2つの区間で入れ替える */
export function assign(data: Data, scenario: Scenario, team: Team, section: number, playerId: string | null): void {
  const slots = scenario.slots[team.id]!;
  const slot = slots[section - 1]!;
  if (isFixed(slot) || slot.player === playerId) return;
  if (playerId && ineligible(data, scenario, team.id).has(playerId)) return;
  const other = playerId ? slots.findIndex((s) => s.player === playerId) : -1;
  if (other >= 0) setPlayer(data, slots[other]!, other + 1, slot.player);
  setPlayer(data, slot, section, playerId);
  recalculate(data, scenario);
}

/** 選手が決まっている区間をまとめて埋める。last は前回の記録を優先し、なければ標準 */
export function fill(data: Data, scenario: Scenario, team: Team, source: "last" | "std" | "fast"): void {
  scenario.slots[team.id]!.forEach((slot, i) => {
    if (slot.player && !isFixed(slot)) slot.source = source === "last" ? defaultSource(data, slot.player, i + 1) : source;
  });
  recalculate(data, scenario);
}

/** 空いている区間に、持ちタイムの良い順で選手を仮に割り当てる */
export function autoAssign(data: Data, scenario: Scenario, team: Team): void {
  const slots = scenario.slots[team.id]!;
  const used = new Set([...slots.map((s) => s.player), ...ineligible(data, scenario, team.id)]);
  const rest = (data.players[team.id] ?? [])
    .filter((p) => !used.has(p.id))
    .map((p) => ({ id: p.id, x: bestPb(p, data.model, scenario.overrides)?.x ?? Infinity }))
    .sort((a, b) => a.x - b.x);
  let next = 0;
  for (const section of AUTO_ORDER) {
    const slot = slots[section - 1]!;
    if (!slot.player && rest[next]) setPlayer(data, slot, section, rest[next++]!.id);
  }
  recalculate(data, scenario);
}

export interface Applied {
  scenario: Scenario;
  /** 内容が変わる区間の数 */
  changed: number;
  /** 引き継がれない手入力タイムの数 */
  lost: number;
}

/**
 * 公式の区間エントリーを反映した写しを作る。元の scenario は変えない。
 * 同じ区間の同じ選手はそのまま。区間が変わる選手は再計算し、最速を選んでいれば最速のままにする。
 */
export function applyOfficial(data: Data, scenario: Scenario): Applied {
  const next = structuredClone(scenario);
  let changed = 0;
  let lost = 0;
  for (const team of data.teams) {
    const before = scenario.slots[team.id]!;
    data.official?.[team.id]?.forEach((playerId, i) => {
      const old = before[i]!;
      if (isFixed(old) || old.player === playerId || !playerOf(data, team.id, playerId)) return;
      if (ineligible(data, scenario, team.id).has(playerId)) return;
      const slot = next.slots[team.id]![i]!;
      setPlayer(data, slot, i + 1, playerId);
      if (before.find((s) => s.player === playerId)?.source === "fast") slot.source = "fast";
      changed += 1;
      if (old.source === "manual") lost += 1;
    });
  }
  recalculate(data, next);
  return { scenario: next, changed, lost };
}

/** 指定した大学の区間タイムを delta 秒ずらす（手入力の扱いになる）。変えた大学の数を返す */
export function shiftTimes(scenario: Scenario, teamIds: string[], section: number, delta: number): number {
  let count = 0;
  for (const id of teamIds) {
    const slot = scenario.slots[id]?.[section - 1];
    if (!slot || isFixed(slot) || slot.time == null || !isSectionTime(slot.time + delta)) continue;
    slot.time += delta;
    slot.source = "manual";
    count += 1;
  }
  return count;
}

export interface Missing {
  team: Team;
  sections: number[];
}

export function missingSlots(data: Data, scenario: Scenario): Missing[] {
  return data.teams
    .map((team) => ({
      team,
      sections: scenario.slots[team.id]!.flatMap((s, i) => (s.player && s.time != null ? [] : [i + 1])),
    }))
    .filter((m) => m.sections.length > 0);
}

/** 保存・共有用の小さい形。[大学ごとの [選手番号, 秒, 出どころ]×10, 上書き] */
type Packed = [1, Record<string, [number, number, number][]>, Record<string, (number | 0)[]>];

export function encode(scenario: Scenario): string {
  const slots: Packed[1] = {};
  for (const [teamId, list] of Object.entries(scenario.slots)) {
    if (list.every((s) => !s.player && s.time == null)) continue;
    slots[teamId] = list.map((s) => [
      s.player ? Number(s.player.split("-")[1]) : 0,
      s.time ?? 0,
      s.source ? SOURCES.indexOf(s.source) + 1 : 0,
    ]);
  }
  const overrides: Packed[2] = {};
  for (const [playerId, o] of Object.entries(scenario.overrides)) {
    if (PB_KEYS.some((k) => o[k] != null)) overrides[playerId] = PB_KEYS.map((k) => o[k] ?? 0);
  }
  const packed: Packed = [1, slots, overrides];
  return LZString.compressToEncodedURIComponent(JSON.stringify(packed));
}

/** 共有リンクは他人が作れるので、知っている選手と範囲内の値だけを受け付ける。読めなければ null */
export function decode(data: Data, text: string): Scenario | null {
  let packed: unknown;
  try {
    packed = JSON.parse(LZString.decompressFromEncodedURIComponent(text) || "null");
  } catch {
    return null;
  }
  if (!Array.isArray(packed) || packed[0] !== 1) return null;
  const [, rawSlots, rawOverrides] = packed as Packed;
  const scenario = initialScenario(data);
  for (const team of data.teams) {
    const list = rawSlots?.[team.id];
    // 中身のない大学は保存されないので、初期配置ではなく空にする
    if (!Array.isArray(list)) {
      scenario.slots[team.id] = Array.from({ length: 10 }, emptySlot);
      continue;
    }
    const used = new Set<string>();
    scenario.slots[team.id] = Array.from({ length: 10 }, (_, i) => {
      const [n, time, source] = Array.isArray(list[i]) ? list[i]! : [0, 0, 0];
      const player = playerOf(data, team.id, `${team.id}-${n}`)?.id ?? null;
      if (!player || used.has(player)) return emptySlot();
      used.add(player);
      const valid = typeof time === "number" && isSectionTime(time);
      return {
        player,
        time: valid ? time : null,
        source: valid ? (SOURCES[source - 1] ?? "manual") : null,
      };
    });
    // 結果の区間は、リンクや保存の値ではなく公開している結果を使う
    if (scenario.slots[team.id]!.some(isFixed)) fixResults(data, scenario, team);
  }
  const known = new Set(Object.values(data.players).flatMap((list) => list.map((p) => p.id)));
  for (const [playerId, values] of Object.entries(rawOverrides ?? {})) {
    if (!known.has(playerId) || !Array.isArray(values)) continue;
    PB_KEYS.forEach((key, i) => {
      const v = values[i];
      if (typeof v === "number" && v >= PB_RANGE[key][0] && v <= PB_RANGE[key][1]) {
        (scenario.overrides[playerId] ??= {})[key] = v;
      }
    });
  }
  recalculate(data, scenario);
  return scenario;
}
