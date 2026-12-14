/** 名前付きの保存と、入力タイムの履歴。保存先は localStorage のような文字列の入れ物 */

export interface KeyValue {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

export interface Saved {
  name: string;
  savedAt: string;
  /** scenario.encode の結果 */
  data: string;
}

export const SAVES_KEY = "hakone103:saves";
export const TIMES_KEY = "hakone103:times";
export const NAME_MAX = 30;
const HISTORY_MAX = 5;

function parse<T>(text: string | null, fallback: T, valid: (v: unknown) => boolean): T {
  try {
    const value: unknown = JSON.parse(text ?? "");
    return valid(value) ? (value as T) : fallback;
  } catch {
    return fallback;
  }
}

export const isSaved = (v: unknown): v is Saved =>
  !!v && typeof v === "object" && ["name", "savedAt", "data"].every((k) => typeof (v as never)[k] === "string");

export const cleanName = (name: string): string => name.trim().slice(0, NAME_MAX);

export function listSaves(store: KeyValue): Saved[] {
  return parse<unknown[]>(store.get(SAVES_KEY), [], Array.isArray).filter(isSaved);
}

/** 同じ名前があれば上書きする。新しいものが上 */
export function putSave(store: KeyValue, saved: Saved): void {
  const others = listSaves(store).filter((s) => s.name !== saved.name);
  store.set(SAVES_KEY, JSON.stringify([saved, ...others]));
}

export function removeSave(store: KeyValue, name: string): void {
  store.set(SAVES_KEY, JSON.stringify(listSaves(store).filter((s) => s.name !== name)));
}

const times = (store: KeyValue): Record<string, number[]> =>
  parse<Record<string, number[]>>(store.get(TIMES_KEY), {}, (v) => !!v && typeof v === "object" && !Array.isArray(v));

/** その選手がその区間で手入力したタイム（新しい順） */
export function recentTimes(store: KeyValue, playerId: string, section: number): number[] {
  const list: unknown = times(store)[`${playerId}:${section}`];
  return Array.isArray(list) ? list.filter((v): v is number => Number.isFinite(v)) : [];
}

export function rememberTime(store: KeyValue, playerId: string, section: number, seconds: number): void {
  const all = times(store);
  const list = [seconds, ...recentTimes(store, playerId, section).filter((v) => v !== seconds)];
  all[`${playerId}:${section}`] = list.slice(0, HISTORY_MAX);
  store.set(TIMES_KEY, JSON.stringify(all));
}
