export type PbKey = "pb5000" | "pb10000" | "pbHalf";

export interface Team {
  id: string;
  name: string;
  short: string;
  color: string;
  /** オープン参加（順位をつけない） */
  open: boolean;
}

export interface Player {
  id: string;
  name: string;
  kana: string;
  grade: number | null;
  pb5000: number | null;
  pb10000: number | null;
  pbHalf: number | null;
  captain?: boolean;
  /** 関東学生連合の選手の所属大学 */
  school?: string;
}

export interface PastRun {
  edition: number;
  section: number;
  time: number;
  rank: number | null;
}

export interface Model {
  conversion: { method: string; exponent: number; toHalf: Record<PbKey, number> };
  sections: Record<string, { alpha: number; beta: number; q10: number }>;
  university: Record<string, number>;
  xRange: [number, number];
}

export interface Section {
  section: number;
  km: number;
  from: string;
  to: string;
  record: { time: number; year: number; university: string; runner: string };
  /** 区間の始まりから終わりまで等間隔に並んだ標高（m） */
  profile?: number[];
  /** 地点名と区間の始まりからの距離（km） */
  marks?: [string, number][];
}

export interface Course {
  edition: number;
  sections: Section[];
  rules: { kuriageSec: Record<string, number>; returnStartCapSec: number };
}

/** 前回大会でその区間を走った選手 */
export interface LastLeg {
  runner: string;
  time: number | null;
  rank: number | null;
}

export interface Data {
  teams: Team[];
  players: Record<string, Player[]>;
  model: Model;
  course: Course;
  /** 区間エントリーがある場合の初期配置（大学ID → 1〜10区の選手ID） */
  lineup: Record<string, (string | null)[]>;
  /** 公式の区間エントリー（大学ID → 1〜10区の選手ID）。「反映」ボタンで使う */
  official?: Record<string, string[]>;
  /** 往路の結果。legs は大学ID → 1〜5区の [選手ID, 秒]、order は往路の順位順の大学ID */
  results?: { legs: Record<string, [string, number][]>; order: string[] };
  /** 選手ID → 過去の箱根の出走記録 */
  history: Record<string, PastRun[]>;
  /** 大学ID → 前回大会の1〜10区。出場していない大学は含まない */
  lastYear: Record<string, (LastLeg | null)[]>;
}

/** 区間タイムの出どころ。last は前回大会の同じ区間の記録。std / fast は持ちタイムや選手が変わると再計算する */
export type TimeSource = "std" | "fast" | "manual" | "last" | "result";

export interface Slot {
  player: string | null;
  time: number | null;
  source: TimeSource | null;
}

export interface Scenario {
  /** 大学ID → 1〜10区 */
  slots: Record<string, Slot[]>;
  /** 選手ID → 手で上書きした持ちタイム */
  overrides: Record<string, Partial<Record<PbKey, number>>>;
}
