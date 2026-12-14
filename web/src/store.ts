/** アプリ全体で共有する状態。変更したら save() を呼ぶ */
import { BACKUP_KEY, decode, encode, HASH_PREFIX, initialScenario, STORAGE_KEY } from "./scenario";
import type { KeyValue } from "./saves";
import type { Data, Scenario } from "./types";

async function json<T>(name: string, fallback?: T): Promise<T> {
  const response = await fetch(`./data/${name}`);
  // 開発サーバーは無いファイルに index.html を返すので、型も確かめる
  const ok = response.ok && (response.headers.get("content-type") ?? "").includes("json");
  if (ok) return (await response.json()) as T;
  if (fallback !== undefined) return fallback;
  throw new Error(`${name} を読み込めません`);
}

export async function loadData(): Promise<Data> {
  const [teams, players, model, course, lineup, history] = await Promise.all([
    json<Data["teams"]>("teams.json"),
    json<Data["players"]>("entries.json"),
    json<Data["model"]>("model.json"),
    json<Data["course"]>("course.json"),
    json<Data["lineup"]>("lineup.json", {}),
    json<Data["history"]>("history.json", {}),
  ]);
  return { teams, players, model, course, lineup, history };
}

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string): void => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // プライベートブラウズなどで保存できなくても、操作は続けられる
  }
};

export const storage: KeyValue = { get: read, set: write };

export interface Opened {
  scenario: Scenario;
  notice: string | null;
  canRestore: boolean;
}

/** 共有リンクがあればそれを、なければ前回の保存を開く */
export function openScenario(data: Data): Opened {
  const saved = read(STORAGE_KEY);
  const local = saved ? decode(data, saved) : null;
  if (location.hash.startsWith(HASH_PREFIX)) {
    const shared = decode(data, location.hash.slice(HASH_PREFIX.length));
    // 再読み込みで手元の変更が戻らないように、読んだらリンクの中身は消す
    window.history.replaceState(null, "", location.pathname + location.search);
    if (shared) {
      const differs = !!saved && saved !== encode(shared);
      if (differs) write(BACKUP_KEY, saved);
      write(STORAGE_KEY, encode(shared));
      return { scenario: shared, notice: "共有されたシナリオを開きました", canRestore: differs };
    }
    return { scenario: local ?? initialScenario(data), notice: "共有リンクを読み取れませんでした", canRestore: false };
  }
  return { scenario: local ?? initialScenario(data), notice: null, canRestore: false };
}

export const save = (scenario: Scenario): void => write(STORAGE_KEY, encode(scenario));

/** 別のシナリオに切り替える前に、いまの入力を退避する */
export function replaceScenario(next: Scenario): boolean {
  const saved = read(STORAGE_KEY);
  const differs = !!saved && saved !== encode(next);
  if (differs) write(BACKUP_KEY, saved);
  save(next);
  return differs;
}

export function restoreBackup(data: Data): Scenario | null {
  const text = read(BACKUP_KEY);
  const scenario = text ? decode(data, text) : null;
  if (scenario) save(scenario);
  return scenario;
}

export const shareUrl = (scenario: Scenario): string =>
  `${location.origin}${location.pathname}${HASH_PREFIX}${encode(scenario)}`;
