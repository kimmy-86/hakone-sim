const pad = (n: number): string => String(n).padStart(2, "0");

/** 秒 → h:mm:ss（1時間未満は m:ss） */
export function formatTime(seconds: number): string {
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** 持ちタイム用。5000m・10000m は1/100秒まで出す */
export function formatPb(seconds: number): string {
  const whole = Math.floor(seconds);
  const hundredths = Math.round((seconds - whole) * 100);
  return hundredths ? `${formatTime(whole)}.${pad(hundredths)}` : formatTime(whole);
}

/** 差の表示。+1:05、+12秒 */
export function formatGap(seconds: number): string {
  const total = Math.round(seconds);
  return total < 60 ? `+${total}秒` : `+${formatTime(total)}`;
}

/**
 * 数字キーパッドの入力を秒にする。下2桁が秒、その前の2桁が分、残りが時間。
 * "10230" → 1:02:30、"5830" → 58:30。"1:02:30" の形もそのまま読む。
 */
export function parseDigits(input: string): number | null {
  const digits = input.replace(/[^0-9]/g, "");
  if (digits.length < 3 || digits.length > 6) return null;
  const s = Number(digits.slice(-2));
  const m = Number(digits.slice(-4, -2));
  const h = Number(digits.slice(0, -4) || "0");
  if (s >= 60 || m >= 60) return null;
  return h * 3600 + m * 60 + s;
}

/** 区間タイムとして受け付ける範囲 */
export const isSectionTime = (seconds: number): boolean => seconds >= 40 * 60 && seconds <= 2 * 3600;

/** 持ちタイムとして受け付ける範囲（秒） */
export const PB_RANGE = {
  pb5000: [12 * 60, 17 * 60],
  pb10000: [26 * 60, 35 * 60],
  pbHalf: [58 * 60, 80 * 60],
} as const;
