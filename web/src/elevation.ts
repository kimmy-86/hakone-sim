/** 標高の計算（画面に依存しない） */
import type { Section } from "./types";

/** 区間の始まりから km の地点の標高（m）。profile がなければ 0 */
export function elevationAt(section: Section, km: number): number {
  const p = section.profile;
  if (!p?.length) return 0;
  const at = Math.min(1, Math.max(0, km / section.km)) * (p.length - 1);
  const i = Math.floor(at);
  return p[i]! + ((p[i + 1] ?? p[i]!) - p[i]!) * (at - i);
}

/** 次の地点名と残り距離 */
export function nextMark(section: Section, km: number): { name: string; left: number } {
  const mark = section.marks?.find(([, at]) => at > km);
  return mark ? { name: mark[0], left: mark[1] - km } : { name: section.to, left: Math.max(0, section.km - km) };
}

/** 横に並んだ点が重ならないように段を決める。先に渡した点ほど下の段 */
export function stackLevels(xs: number[], width: number, max: number): number[] {
  const placed: number[][] = [];
  return xs.map((x) => {
    let level = 0;
    while (level < max - 1 && placed[level]?.some((o) => Math.abs(o - x) < width)) level += 1;
    (placed[level] ??= []).push(x);
    return level;
  });
}
