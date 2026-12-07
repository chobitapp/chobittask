const pad = (n: number) => String(n).padStart(2, "0");

/** Date を端末ローカルの YYYY-MM-DD にする。UTC に変換すると日本時間の朝に日付がずれるため使わない */
export function toDateStr(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function fromDateStr(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
}

export function addDays(s: string, days: number): string {
  const d = fromDateStr(s);
  d.setDate(d.getDate() + days);
  return toDateStr(d);
}

/** 月末を超える日は月末に丸める。1/31 の翌月は 2/28 になる */
export function addMonths(s: string, months: number, preferredDay?: number): string {
  const d = fromDateStr(s);
  const day = preferredDay ?? d.getDate();
  const target = new Date(d.getFullYear(), d.getMonth() + months, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(day, last));
  return toDateStr(target);
}

export function weekday(s: string): number {
  return fromDateStr(s).getDay();
}

export function diffDays(a: string, b: string): number {
  return Math.round((fromDateStr(a).getTime() - fromDateStr(b).getTime()) / 86400000);
}

export const WEEKDAY_JA = ["日", "月", "火", "水", "木", "金", "土"] as const;

/** 一覧に出す短い日付表記。近い日ほど自然な言葉にする */
export function formatDue(date: string, today: string, time?: string): string {
  const diff = diffDays(date, today);
  let label: string;
  if (diff === 0) label = "今日";
  else if (diff === 1) label = "明日";
  else if (diff === -1) label = "昨日";
  else if (diff > 1 && diff < 7) label = `${WEEKDAY_JA[weekday(date)]}曜日`;
  else {
    const d = fromDateStr(date);
    const t = fromDateStr(today);
    const md = `${d.getMonth() + 1}月${d.getDate()}日`;
    label = d.getFullYear() === t.getFullYear() ? md : `${d.getFullYear()}年${md}`;
  }
  return time ? `${label} ${time}` : label;
}

/** 近日予定の見出し用。「12月8日 月曜日・明日」のような形 */
export function formatDayHeading(date: string, today: string): string {
  const d = fromDateStr(date);
  const base = `${d.getMonth() + 1}月${d.getDate()}日 ${WEEKDAY_JA[d.getDay()]}曜日`;
  const diff = diffDays(date, today);
  if (diff === 0) return `${base}・今日`;
  if (diff === 1) return `${base}・明日`;
  return base;
}

export function todayStr(now: Date = new Date()): string {
  return toDateStr(now);
}
