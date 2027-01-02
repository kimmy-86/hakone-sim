import { describe, expect, it } from "vitest";
import { formatGap, formatPb, formatTime, parseDigits } from "./format";
import { elevationAt, nextMark, stackLevels } from "./elevation";
import { predict } from "./predict";
import { listSaves, recentTimes, rememberTime, removeSave, type KeyValue } from "./saves";
import { cumulativeKm, distanceAt, elapsedAt, simulate, standings, type Entry } from "./race";
import { applyOfficial, applyResults, assign, autoAssign, decode, encode, fill, initialScenario, missingSlots, shiftTimes } from "./scenario";
import type { Course, Data, Player, Team } from "./types";

const course: Course = {
  edition: 103,
  sections: [21.3, 23.1, 21.4, 20.9, 20.8, 20.8, 21.3, 21.4, 23.1, 23.0].map((km, i) => ({
    section: i + 1, km, from: "a", to: "b",
    record: { time: 3000, year: 2026, university: "u", runner: "r" },
  })),
  rules: {
    kuriageSec: { "1": 600, "2": 600, "3": 900, "4": 900, "6": 1200, "7": 1200, "8": 1200, "9": 1200 },
    returnStartCapSec: 600,
  },
};

const team = (id: string, open = false): Team => ({ id, name: `大学${id}`, short: id, color: "#000", open });
const entry = (id: string, times: number[], open = false): Entry => ({
  team: team(id, open), runners: times.map((_, i) => `${id}-${i}`), times,
});
const flat = (value: number): number[] => Array<number>(10).fill(value);

describe("時間の整形と入力", () => {
  it("秒を表示する", () => {
    expect(formatTime(3750)).toBe("1:02:30");
    expect(formatTime(3492)).toBe("58:12");
    expect(formatPb(1643.44)).toBe("27:23.44");
    expect(formatGap(12)).toBe("+12秒");
    expect(formatGap(75)).toBe("+1:15");
  });
  it("数字の並びを秒にする", () => {
    expect(parseDigits("10230")).toBe(3750);
    expect(parseDigits("5830")).toBe(3510);
    expect(parseDigits("1:02:30")).toBe(3750);
    expect(parseDigits("10290")).toBeNull();
    expect(parseDigits("12")).toBeNull();
  });
});

describe("レース進行", () => {
  it("中継所で先頭から10分を超えて遅れると繰り上げる", () => {
    const race = simulate(course, [entry("1", flat(3600)), entry("2", [4200, ...flat(3600).slice(1)]),
      entry("3", [4201, ...flat(3600).slice(1)])]);
    expect(race.kuriage.filter((k) => k.section === 1).map((k) => k.teamId)).toEqual(["3"]);
    const third = race.teams[2]!;
    expect(third.legs[1]!.start).toBe(4200);
    // 総合タイムは区間タイムの和（繰り上げで短くならない）
    expect(third.total).toBe(36000 + 601);
  });

  it("往路の平塚は15分、復路は20分で繰り上げる", () => {
    const slow = (section: number, extra: number) => flat(3600).map((t, i) => (i === section - 1 ? t + extra : t));
    const limits = (section: number, extra: number) =>
      simulate(course, [entry("1", flat(3600)), entry("2", slow(section, extra))]).kuriage.length;
    expect(limits(3, 900)).toBe(0);
    expect(limits(3, 901)).toBe(1);
    expect(limits(7, 1200)).toBe(0);
    expect(limits(7, 1201)).toBe(1);
  });

  it("復路は10分以内が時差出発、それ以外は10分後に一斉出発", () => {
    const behind = (extra: number) => flat(3600).map((t, i) => (i === 4 ? t + extra : t));
    const race = simulate(course, [entry("1", flat(3600)), entry("2", behind(600)), entry("3", behind(700))]);
    expect(race.teams.map((t) => t.legs[5]!.start)).toEqual([0, 600, 600]);
    expect(race.teams.map((t) => t.legs[5]!.early)).toEqual([false, false, true]);
  });

  it("オープン参加には順位をつけない", () => {
    const race = simulate(course, [entry("9", flat(3000), true), entry("1", flat(3600))]);
    expect(race.overall.map((r) => [r.teamId, r.rank])).toEqual([["9", null], ["1", 1]]);
    expect(race.sectionRanks[0]!.find((r) => r.teamId === "1")!.rank).toBe(1);
  });

  it("ゴール後の再生画面の順位は、同タイムでも総合順位と一致する", () => {
    const a = [3500, 3700, 3600, 3600, 3600, 3600, 3600, 3600, 3600, 3600];
    const race = simulate(course, [entry("2", a), entry("1", flat(3600)), entry("3", flat(3650))]);
    const order = standings(course, race, 1, race.dayEnd[1]).map((s) => s.team.team.id);
    expect(order).toEqual(race.overall.map((r) => r.teamId));
  });

  it("同タイムは区間順位の良いものが多い大学が上", () => {
    // 大学1と2は総合 36000 で並び、区間1位は9個ずつ。残り1区間は大学1が2位、大学2が3位
    const a = [3500, 3700, 3600, 3600, 3600, 3600, 3600, 3600, 3600, 3600];
    const race = simulate(course, [entry("2", a), entry("1", flat(3600)), entry("3", flat(3650))]);
    expect(race.overall.map((r) => [r.teamId, r.rank])).toEqual([["1", 1], ["2", 2], ["3", 3]]);
  });

  it("距離と時間を行き来できる", () => {
    const km = cumulativeKm(course);
    expect(km[5]).toBe(107.5);
    expect(km[10]).toBe(217.1);
    expect(distanceAt(km, flat(3600), 1800)).toBeCloseTo(10.65);
    expect(elapsedAt(km, flat(3600), 10.65)).toBeCloseTo(1800);
  });

  it("順位と差を出す。復路でも総合の差になる", () => {
    const race = simulate(course, [entry("1", flat(3600)), entry("2", flat(3660))]);
    const out = standings(course, race, 0, 1800);
    expect(out.map((s) => s.team.team.id)).toEqual(["1", "2"]);
    expect(out[1]!.gapTop).toBeCloseTo(1800 - 1800 * (3600 / 3660), 0);
    const restart = standings(course, race, 1, 0);
    expect(restart[1]!.gapTop).toBeCloseTo(300);
    const end = standings(course, race, 1, race.dayEnd[1]);
    expect(end[1]!.gapTop).toBeCloseTo(600);
  });
});

const player = (n: number, pbHalf: number): Player => ({
  id: `1-${n}`, name: `選手${n}`, kana: "", grade: 3, pb5000: null, pb10000: null, pbHalf,
});
const data: Data = {
  teams: [team("1")],
  players: { "1": Array.from({ length: 12 }, (_, i) => player(i + 1, 3700 + i * 10)) },
  model: {
    conversion: { method: "riegel", exponent: 1.06, toHalf: { pb5000: 4.6, pb10000: 2.2, pbHalf: 1 } },
    sections: Object.fromEntries(Array.from({ length: 10 }, (_, i) => [String(i + 1), { alpha: 2000, beta: 0.5, q10: -60 }])),
    university: { 大学1: -10 },
    xRange: [3600, 4200],
  },
  course,
  lineup: {},
  history: {},
  lastYear: {},
};

describe("予想とシナリオ", () => {
  it("標準 = α + β·x + 大学補正、最速 = 標準 + q10", () => {
    expect(predict(data.players["1"]![0]!, "大学1", 1, data.model, {})).toEqual({ std: 3840, fast: 3780 });
  });

  it("同じ選手は2区間に入らず、選び直すと2つの区間が入れ替わる", () => {
    const s = initialScenario(data);
    const t = data.teams[0]!;
    assign(data, s, t, 1, "1-1");
    assign(data, s, t, 2, "1-2");
    assign(data, s, t, 2, "1-1");
    expect([s.slots["1"]![0]!.player, s.slots["1"]![1]!.player]).toEqual(["1-2", "1-1"]);
    assign(data, s, t, 3, "1-1");
    expect([s.slots["1"]![1]!.player, s.slots["1"]![2]!.player]).toEqual([null, "1-1"]);
  });

  it("持ちタイムを上書きすると再計算する", () => {
    const s = initialScenario(data);
    assign(data, s, data.teams[0]!, 1, "1-1");
    expect(s.slots["1"]![0]!.time).toBe(3840);
    s.overrides["1-1"] = { pbHalf: 3600 };
    fill(data, s, data.teams[0]!, "std");
    expect(s.slots["1"]![0]!.time).toBe(3790);
  });

  describe("区間エントリーの反映", () => {
    const withOfficial: Data = {
      ...data,
      official: { "1": Array.from({ length: 10 }, (_, i) => `1-${i + 1}`) },
    };
    const start = () => {
      const s = initialScenario(withOfficial);
      const t = withOfficial.teams[0]!;
      assign(withOfficial, s, t, 1, "1-1");
      assign(withOfficial, s, t, 2, "1-3");
      assign(withOfficial, s, t, 3, "1-11");
      s.slots["1"]![0]!.time = 3700;
      s.slots["1"]![0]!.source = "manual";
      s.slots["1"]![1]!.source = "fast";
      s.slots["1"]![2]!.time = 3900;
      s.slots["1"]![2]!.source = "manual";
      s.overrides["1-5"] = { pbHalf: 3600 };
      return s;
    };

    it("元の予想は変えない", () => {
      const s = start();
      const before = encode(s);
      applyOfficial(withOfficial, s);
      expect(encode(s)).toBe(before);
    });

    it("タイムと持ちタイムの上書きを引き継ぐ", () => {
      const out = applyOfficial(withOfficial, start());
      const slots = out.scenario.slots["1"]!;
      expect(slots.map((v) => v.player)).toEqual(withOfficial.official!["1"]);
      expect(slots[0]).toEqual({ player: "1-1", time: 3700, source: "manual" });
      expect(slots[2]!.source).toBe("fast");
      expect(out.scenario.overrides["1-5"]).toEqual({ pbHalf: 3600 });
      expect([out.changed, out.lost]).toEqual([9, 1]);
      expect(applyOfficial(withOfficial, out.scenario).changed).toBe(0);
    });
  });

  describe("往路の結果の反映", () => {
    const withResults: Data = {
      ...data,
      official: { "1": Array.from({ length: 10 }, (_, i) => `1-${i + 1}`) },
      // 5区は当日変更で 1-5 → 1-11
      results: {
        legs: { "1": [["1-1", 3800], ["1-2", 3810], ["1-3", 3820], ["1-4", 3830], ["1-11", 3840]] },
        order: ["1"],
      },
    };
    const team1 = withResults.teams[0]!;
    const start = () => {
      const s = initialScenario(withResults);
      for (let i = 1; i <= 10; i++) assign(withResults, s, team1, i, `1-${i}`);
      // 往路で走る 1-11 と、外れる 1-5 を復路に置いた予想
      assign(withResults, s, team1, 6, "1-11");
      assign(withResults, s, team1, 7, "1-5");
      return s;
    };

    it("元の予想は変えず、1〜5区を結果にし、走れない選手を復路から外す", () => {
      const s = start();
      const before = encode(s);
      const slots = applyResults(withResults, s).scenario.slots["1"]!;
      expect(encode(s)).toBe(before);
      expect(slots[4]).toEqual({ player: "1-11", time: 3840, source: "result" });
      expect(slots[5]!.player).toBe("1-6");
      expect(slots[6]!.player).toBe("1-7");
      expect(new Set(slots.map((v) => v.player)).size).toBe(10);
    });

    it("確定した区間はどの操作でも変わらない", () => {
      const s = applyResults(withResults, start()).scenario;
      const fixed = structuredClone(s.slots["1"]!.slice(0, 5));
      assign(withResults, s, team1, 1, "1-12");
      assign(withResults, s, team1, 8, "1-1");
      assign(withResults, s, team1, 8, "1-5");
      fill(withResults, s, team1, "fast");
      expect(shiftTimes(s, ["1"], 1, -30)).toBe(0);
      expect(applyOfficial(withResults, s).scenario.slots["1"]!.slice(0, 5)).toEqual(fixed);
      expect(s.slots["1"]!.slice(0, 5)).toEqual(fixed);
      expect(s.slots["1"]![7]!.player).toBe("1-8");
    });

    it("保存の中のタイムを書き換えても、結果に戻る", () => {
      const s = applyResults(withResults, start()).scenario;
      s.slots["1"]![0]!.time = 3000;
      expect(decode(withResults, encode(s))!.slots["1"]![0]!.time).toBe(3800);
    });
  });

  describe("昨年の記録", () => {
    // 選手1は前回(102回)の2区を走った。選手2の2区は2年前なので使わない
    const past: Data = {
      ...data,
      lineup: { "1": [null, "1-1", "1-2"] },
      history: {
        "1-1": [{ edition: 102, section: 2, time: 4001, rank: 5 }],
        "1-2": [{ edition: 101, section: 3, time: 3700, rank: 1 }],
      },
    };

    it("同じ区間を走った選手には最優先で入る。ほかは標準", () => {
      const s = initialScenario(past);
      expect(s.slots["1"]![1]).toEqual({ player: "1-1", time: 4001, source: "last" });
      expect(s.slots["1"]![2]!.source).toBe("std");
    });

    it("区間を移すと標準になり、戻すと昨年の記録になる", () => {
      const s = initialScenario(past);
      assign(past, s, past.teams[0]!, 4, "1-1");
      expect(s.slots["1"]![3]!.source).toBe("std");
      assign(past, s, past.teams[0]!, 2, "1-1");
      expect(s.slots["1"]![1]!.time).toBe(4001);
    });

    it("標準にまとめたあと「昨年優先」で戻せて、共有先でも同じになる。空の大学は空のまま", () => {
      const s = initialScenario(past);
      fill(past, s, past.teams[0]!, "std");
      expect(s.slots["1"]![1]!.source).toBe("std");
      fill(past, s, past.teams[0]!, "last");
      expect(decode(past, encode(s))!.slots["1"]![1]).toEqual({ player: "1-1", time: 4001, source: "last" });
      for (const slot of s.slots["1"]!) Object.assign(slot, { player: null, time: null, source: null });
      expect(decode(past, encode(s))!.slots["1"]!.every((x) => !x.player)).toBe(true);
    });
  });

  it("自動割り当てで10区間が埋まり、共有用の文字列から復元できる", () => {
    const s = initialScenario(data);
    expect(missingSlots(data, s)[0]!.sections).toHaveLength(10);
    autoAssign(data, s, data.teams[0]!);
    fill(data, s, data.teams[0]!, "fast");
    s.slots["1"]![3]!.time = 3999;
    s.slots["1"]![3]!.source = "manual";
    s.overrides["1-2"] = { pbHalf: 3650 };
    expect(missingSlots(data, s)).toHaveLength(0);
    const restored = decode(data, encode(s))!;
    expect(restored.overrides).toEqual(s.overrides);
    expect(restored.slots["1"]![3]).toEqual(s.slots["1"]![3]);
    expect(restored.slots["1"]!.map((x) => x.player)).toEqual(s.slots["1"]!.map((x) => x.player));
  });

  it("秒数の一括調整は対象の大学だけを手入力にする。範囲外になる場合は変えない", () => {
    const s = initialScenario(data);
    assign(data, s, data.teams[0]!, 1, "1-1");
    expect(shiftTimes(s, ["1"], 1, -30)).toBe(1);
    expect(s.slots["1"]![0]).toEqual({ player: "1-1", time: 3810, source: "manual" });
    expect(shiftTimes(s, ["1"], 1, -3000)).toBe(0);
    expect(shiftTimes(s, ["1"], 2, 30)).toBe(0);
    expect(shiftTimes(s, [], 1, 30)).toBe(0);
  });

  it("壊れた共有文字列は読まない", () => {
    expect(decode(data, "abc")).toBeNull();
    expect(decode(data, "")).toBeNull();
  });
});

describe("保存と入力の履歴", () => {
  const memory = (): KeyValue => {
    const m = new Map<string, string>();
    return { get: (k) => m.get(k) ?? null, set: (k, v) => void m.set(k, v) };
  };

  it("選手と区間ごとに、新しい順で5件まで残す", () => {
    const store = memory();
    for (const t of [3600, 3601, 3602, 3603, 3604, 3605, 3601]) rememberTime(store, "1-1", 2, t);
    expect(recentTimes(store, "1-1", 2)).toEqual([3601, 3605, 3604, 3603, 3602]);
    expect(recentTimes(store, "1-1", 3)).toEqual([]);
  });

  it("以前の端末内保存を読んで消せる。壊れた内容は無視する", () => {
    const store = memory();
    store.set("hakone103:saves", JSON.stringify([{ name: "a", savedAt: "1", data: "x" }, { name: "b", savedAt: "2", data: "y" }]));
    removeSave(store, "a");
    expect(listSaves(store).map((s) => s.name)).toEqual(["b"]);
    store.set("hakone103:saves", "{broken");
    expect(listSaves(store)).toEqual([]);
  });
});

describe("標高", () => {
  const section = { section: 1, km: 10, from: "a", to: "b", record: { time: 1, year: 1, university: "", runner: "" },
    profile: [0, 100, 50], marks: [["坂", 4]] as [string, number][] };

  it("間の地点は直線で補う", () => {
    expect([elevationAt(section, 0), elevationAt(section, 2.5), elevationAt(section, 10), elevationAt(section, 99)]).toEqual([0, 50, 50, 50]);
  });

  it("次の地点。過ぎたら中継所", () => {
    expect(nextMark(section, 1)).toEqual({ name: "坂", left: 3 });
    expect(nextMark(section, 9)).toEqual({ name: "b", left: 1 });
  });

  it("近い点は段をずらす", () => {
    expect(stackLevels([100, 95, 90, 300], 14, 5)).toEqual([0, 1, 2, 0]);
  });
});
