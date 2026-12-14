import type { Model, PbKey, Player, Scenario } from "./types";

export const PB_KEYS: PbKey[] = ["pb5000", "pb10000", "pbHalf"];
export const PB_LABEL: Record<PbKey, string> = { pb5000: "5000m", pb10000: "10000m", pbHalf: "ハーフ" };

/** 上書きを反映した持ちタイム */
export function effectivePb(player: Player, overrides: Scenario["overrides"]): Record<PbKey, number | null> {
  const o = overrides[player.id] ?? {};
  return {
    pb5000: o.pb5000 ?? player.pb5000,
    pb10000: o.pb10000 ?? player.pb10000,
    pbHalf: o.pbHalf ?? player.pbHalf,
  };
}

/** ハーフ換算が一番速い種目と、その換算秒。持ちタイムが無ければ null */
export function bestPb(
  player: Player,
  model: Model,
  overrides: Scenario["overrides"],
): { key: PbKey; x: number } | null {
  const pb = effectivePb(player, overrides);
  let best: { key: PbKey; x: number } | null = null;
  for (const key of PB_KEYS) {
    const value = pb[key];
    if (value == null) continue;
    const x = value * model.conversion.toHalf[key];
    if (!best || x < best.x) best = { key, x };
  }
  return best;
}

export interface Prediction {
  std: number;
  fast: number;
}

/** 標準 = α + β·x + 大学補正、最速 = 標準 + q10 */
export function predict(
  player: Player,
  university: string,
  section: number,
  model: Model,
  overrides: Scenario["overrides"],
): Prediction | null {
  const best = bestPb(player, model, overrides);
  const coef = model.sections[String(section)];
  if (!best || !coef) return null;
  const std = coef.alpha + coef.beta * best.x + (model.university[university] ?? 0);
  return { std: Math.round(std), fast: Math.round(std + coef.q10) };
}
