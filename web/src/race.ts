/**
 * レースの進行。画面から独立した計算だけを置く。
 *
 * 時刻は往路・復路それぞれのスタートを0とする秒。
 * ルール（第103回 競技実施要項）:
 *  - 中継所で先頭の通過から決まった秒数を超えて遅れたら、前走者を待たずに次走者が出発する（繰り上げ）
 *  - 復路は往路1位から10分以内の大学が時差出発、それ以外は10分後に一斉出発
 *  - 同タイムは区間1位の数、次に区間2位の数…で順位を決める
 * 〔要確認〕総合タイムは各区間タイムの和とする（繰り上げた場合の計算は要項に明記がない）。
 */
import type { Course, Team } from "./types";

export interface Entry {
  team: Team;
  runners: string[];
  /** 1〜10区のタイム（秒） */
  times: number[];
  /** 往路が確定しているときの公式の順位順。同タイムの順位に使う */
  arrival?: number;
}

export type Day = 0 | 1;

export interface Leg {
  section: number;
  /** その日のスタートからの出発時刻 */
  start: number;
  /** 中継所（またはフィニッシュ）への到着時刻 */
  finish: number;
  /** この区間の出発が繰り上げ（または復路の一斉）スタートだったか */
  early: boolean;
}

export interface TeamRun extends Entry {
  legs: Leg[];
  outward: number;
  inbound: number;
  total: number;
}

export interface Kuriage {
  day: Day;
  /** たすきを渡せなかった区間（この区間の終わりの中継所） */
  section: number;
  time: number;
  teamId: string;
}

export interface Ranked {
  teamId: string;
  value: number;
  /** オープン参加は null */
  rank: number | null;
}

export interface Race {
  teams: TeamRun[];
  kuriage: Kuriage[];
  /** 区間番号（1〜10）→ 区間成績 */
  sectionRanks: Ranked[][];
  outward: Ranked[];
  inbound: Ranked[];
  overall: Ranked[];
  /** 各日の最後のチームがゴールする時刻 */
  dayEnd: [number, number];
}

const sum = (a: number[]): number => a.reduce((x, y) => x + y, 0);
export const dayOf = (section: number): Day => (section <= 5 ? 0 : 1);
export const daySections = (day: Day): number[] => (day === 0 ? [1, 2, 3, 4, 5] : [6, 7, 8, 9, 10]);

/** タイム順に順位をつける。同タイムは tiebreak、それも同じなら同順位。オープン参加には順位をつけない */
export function rankBy<T extends { team: Team }>(
  items: T[],
  value: (item: T) => number,
  tiebreak: (a: T, b: T) => number = () => 0,
): Ranked[] {
  const sorted = [...items].sort((a, b) => value(a) - value(b) || tiebreak(a, b));
  let counted = 0;
  let rank = 0;
  let previous: T | undefined;
  return sorted.map((item) => {
    if (item.team.open) return { teamId: item.team.id, value: value(item), rank: null };
    counted += 1;
    if (!previous || value(previous) !== value(item) || tiebreak(previous, item) !== 0) rank = counted;
    previous = item;
    return { teamId: item.team.id, value: value(item), rank };
  });
}

export function simulate(course: Course, entries: Entry[]): Race {
  const teams: TeamRun[] = entries.map((e) => ({
    ...e,
    legs: [],
    outward: sum(e.times.slice(0, 5)),
    inbound: sum(e.times.slice(5, 10)),
    total: sum(e.times),
  }));
  const kuriage: Kuriage[] = [];
  const winner = Math.min(...teams.filter((t) => !t.team.open).map((t) => t.outward));
  const cap = course.rules.returnStartCapSec;

  for (const day of [0, 1] as Day[]) {
    const sections = daySections(day);
    for (const section of sections) {
      for (const t of teams) {
        let start = 0;
        let early = false;
        if (section === 6) {
          const behind = t.outward - winner;
          early = behind > cap;
          start = early ? cap : Math.max(0, behind);
        } else if (section !== 1) {
          const previous = t.legs[section - 2]!;
          const limit = course.rules.kuriageSec[String(section - 1)];
          const leader = Math.min(...teams.map((u) => u.legs[section - 2]!.finish));
          const deadline = limit == null ? Infinity : leader + limit;
          early = previous.finish > deadline;
          start = early ? deadline : previous.finish;
          if (early) kuriage.push({ day, section: section - 1, time: deadline, teamId: t.team.id });
        }
        t.legs.push({ section, start, finish: start + t.times[section - 1]!, early });
      }
    }
  }

  const sectionRanks = Array.from({ length: 10 }, (_, i) => rankBy(teams, (t) => t.times[i]!));
  // 同タイムの総合順位は、区間順位の良いものが多い方を上にする
  const counts = new Map(
    teams.map((t) => {
      const c = Array<number>(teams.length).fill(0);
      for (const list of sectionRanks) {
        const rank = list.find((r) => r.teamId === t.team.id)?.rank;
        if (rank) c[rank - 1]! += 1;
      }
      return [t.team.id, c];
    }),
  );
  const tiebreak = (a: TeamRun, b: TeamRun): number => {
    const x = counts.get(a.team.id)!;
    const y = counts.get(b.team.id)!;
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i]! - x[i]!;
    return 0;
  };

  const dayEnd = [0, 1].map((day) => Math.max(...teams.map((t) => t.legs[day * 5 + 4]!.finish))) as [number, number];

  return {
    teams,
    kuriage,
    sectionRanks,
    outward: rankBy(teams, (t) => t.outward, (a, b) => (a.arrival ?? 0) - (b.arrival ?? 0)),
    inbound: rankBy(teams, (t) => t.inbound),
    overall: rankBy(teams, (t) => t.total, tiebreak),
    dayEnd,
  };
}

// --- ある時刻の様子 ---

/** スタート地点からの通算距離（往路→復路で続けて数える）。区間の終わりの km */
export function cumulativeKm(course: Course): number[] {
  const out = [0];
  for (const s of course.sections) out.push(Math.round((out[out.length - 1]! + s.km) * 10) / 10);
  return out;
}

/** 走行タイム（区間タイムの和）が elapsed のときの通算距離 */
export function distanceAt(km: number[], times: number[], elapsed: number): number {
  let used = 0;
  for (let i = 0; i < times.length; i++) {
    const time = times[i]!;
    if (elapsed <= used + time) return km[i]! + ((km[i + 1]! - km[i]!) * Math.max(0, elapsed - used)) / time;
    used += time;
  }
  return km[times.length]!;
}

/** 通算距離 d に達するまでの走行タイム */
export function elapsedAt(km: number[], times: number[], d: number): number {
  let used = 0;
  for (let i = 0; i < times.length; i++) {
    const time = times[i]!;
    if (d <= km[i + 1]!) return used + (time * Math.max(0, d - km[i]!)) / (km[i + 1]! - km[i]!);
    used += time;
  }
  return used;
}

export interface OnRoad {
  /** いま走っている区間（到着後はその日の最後の区間） */
  section: number;
  /** 路上の位置（通算 km） */
  km: number;
  finished: boolean;
}

/** 実際に路上にいる位置。繰り上げ後は次走者の位置を返す */
export function onRoad(km: number[], team: TeamRun, day: Day, clock: number): OnRoad {
  const sections = daySections(day);
  let section = sections[0]!;
  for (const s of sections) if (team.legs[s - 1]!.start <= clock) section = s;
  const leg = team.legs[section - 1]!;
  const ratio = Math.min(1, Math.max(0, (clock - leg.start) / (leg.finish - leg.start)));
  return {
    section,
    km: km[section - 1]! + (km[section]! - km[section - 1]!) * ratio,
    finished: section === sections[4] && ratio >= 1,
  };
}

export interface Standing {
  team: TeamRun;
  rank: number | null;
  /** 順位の基準にした通算距離 */
  km: number;
  gapTop: number;
  gapPrev: number;
  road: OnRoad;
}

/**
 * 時刻 clock の順位。出発時刻の違い（繰り上げ・復路の時差）を除き、
 * 同じ走行タイムでどこまで進むかで比べる（中継の「実質順位」にあたる）。
 */
export function standings(course: Course, race: Race, day: Day, clock: number): Standing[] {
  const km = cumulativeKm(course);
  const elapsed = day === 0 ? clock : Math.min(...race.teams.map((t) => t.outward)) + clock;
  const dayFrom = km[day * 5]!;
  const dayTo = km[day * 5 + 5]!;

  const items = race.teams.map((team) => {
    const virtual = Math.min(dayTo, Math.max(dayFrom, distanceAt(km, team.times, elapsed)));
    // その地点までの走行タイム。到着済みや復路の出発前は、その地点のタイムで比べる
    const at = elapsedAt(km, team.times, virtual);
    return { team, km: virtual, at };
  });
  // 並んだときは公式の順位（往路・総合）の順にする。小数の誤差は並びとみなす
  const official = new Map((day === 0 ? race.outward : race.overall).map((r, i) => [r.teamId, i]));
  const differ = (x: number): number => (Math.abs(x) < 1e-6 ? 0 : x);
  items.sort((a, b) =>
    differ(b.km - a.km) || differ(a.at - b.at) || official.get(a.team.team.id)! - official.get(b.team.team.id)!);

  const gapTo = (leader: (typeof items)[number], item: (typeof items)[number]): number =>
    Math.max(0, item.at - elapsedAt(km, leader.team.times, item.km));

  let counted = 0;
  return items.map((item, i) => ({
    team: item.team,
    rank: item.team.team.open ? null : ++counted,
    km: item.km,
    gapTop: gapTo(items[0]!, item),
    gapPrev: i === 0 ? 0 : gapTo(items[i - 1]!, item),
    road: onRoad(km, item.team, day, clock),
  }));
}

// --- テロップ ---

export interface RaceEvent {
  day: Day;
  time: number;
  kind: "start" | "relay" | "pass" | "pace" | "kuriage" | "goal";
  text: string;
}

const SAMPLE_SEC = 30;

export function buildEvents(course: Course, race: Race): RaceEvent[] {
  const events: RaceEvent[] = [];
  const km = cumulativeKm(course);
  const name = (t: TeamRun): string => t.team.short;
  const byId = new Map(race.teams.map((t) => [t.team.id, t]));
  const place = (section: number): string => course.sections[section - 1]!.to;

  events.push({ day: 0, time: 0, kind: "start", text: "大手町で往路スタート" });
  events.push({ day: 1, time: 0, kind: "start", text: "芦ノ湖で復路スタート" });

  for (const k of race.kuriage) {
    const next = byId.get(k.teamId)!;
    events.push({
      day: k.day, time: k.time, kind: "kuriage",
      text: `${place(k.section)}中継所で繰り上げスタート ${name(next)}`,
    });
  }

  for (let section = 1; section <= 10; section++) {
    const day = dayOf(section);
    const last = section === 5 || section === 10;
    const order = [...race.teams].sort((a, b) => a.legs[section - 1]!.finish - b.legs[section - 1]!.finish);
    const info = course.sections[section - 1]!;
    order.forEach((t, i) => {
      const time = t.legs[section - 1]!.finish;
      const where = last ? (section === 5 ? "往路フィニッシュ" : "大手町フィニッシュ") : `${info.to}中継所`;
      events.push({
        day, time, kind: last ? "goal" : "relay",
        text: `${where} ${i + 1}番目 ${name(t)}`,
      });
    });

    const best = Math.min(...race.teams.filter((t) => !t.team.open).map((t) => t.times[section - 1]!));
    for (const t of race.teams) {
      if (t.team.open) continue;
      const leg = t.legs[section - 1]!;
      const time = t.times[section - 1]!;
      const runner = `${t.runners[section - 1]}（${name(t)}）`;
      const mid = leg.start + time / 2;
      if (time < info.record.time) {
        events.push({ day, time: mid, kind: "pace", text: `${section}区 ${runner}が区間新ペース` });
      } else if (time === best) {
        events.push({ day, time: mid, kind: "pace", text: `${section}区 ${runner}が区間賞ペース` });
      }
    }
  }

  for (const day of [0, 1] as Day[]) {
    let previous = standings(course, race, day, 0);
    for (let clock = SAMPLE_SEC; clock <= race.dayEnd[day]; clock += SAMPLE_SEC) {
      const current = standings(course, race, day, clock);
      const before = new Map(previous.map((s, i) => [s.team.team.id, i]));
      current.forEach((s, i) => {
        const old = before.get(s.team.team.id)!;
        const passed = current[i + 1];
        // 10位以内への浮上だけを伝える。抜いた相手は、直前まで前にいて今すぐ後ろにいる大学
        if (s.rank == null || s.rank > 10 || i >= old || !passed || before.get(passed.team.team.id)! >= old) return;
        const at = s.km - km[day * 5]!;
        events.push({
          day, time: clock, kind: "pass",
          text: `${at.toFixed(1)}km付近 ${name(s.team)}が${name(passed.team)}をかわして${s.rank}位浮上`,
        });
      });
      previous = current;
    }
  }

  return events.sort((a, b) => a.day - b.day || a.time - b.time);
}
