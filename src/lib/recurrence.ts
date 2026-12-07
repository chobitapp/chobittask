import { addDays, addMonths, diffDays, WEEKDAY_JA, weekday } from "./date";
import type { Recurrence } from "./types";

function stepOnce(date: string, r: Recurrence): string {
  const interval = Math.max(1, r.interval);
  switch (r.unit) {
    case "day":
      return addDays(date, interval);
    case "week": {
      const days = r.weekdays?.length ? r.weekdays : [weekday(date)];
      if (days.length === 1 && days[0] === weekday(date)) return addDays(date, 7 * interval);
      // 週の始まり（日曜）を基準に、interval 週ごとの週にだけ現れる曜日を探す
      const anchor = addDays(date, -weekday(date));
      for (let i = 1; i <= 7 * interval + 7; i++) {
        const cand = addDays(date, i);
        const weekIndex = Math.floor(diffDays(cand, anchor) / 7);
        if (weekIndex % interval === 0 && days.includes(weekday(cand))) return cand;
      }
      return addDays(date, 7 * interval);
    }
    case "month":
      return addMonths(date, interval);
    case "year":
      return addMonths(date, 12 * interval);
  }
}

/**
 * 繰り返しタスクを完了した時の次の期日。
 * 期日を過ぎてから完了した場合に過去の日付が残らないよう、今日より後になるまで進める。
 */
export function nextOccurrence(date: string, r: Recurrence, today: string): string {
  let next = stepOnce(date, r);
  let guard = 0;
  while (next <= today && guard++ < 5000) next = stepOnce(next, r);
  return next;
}

const isWeekdaysOnly = (days: number[]) =>
  days.length === 5 && [1, 2, 3, 4, 5].every((d) => days.includes(d));

export function formatRecurrence(r: Recurrence): string {
  const n = Math.max(1, r.interval);
  switch (r.unit) {
    case "day":
      return n === 1 ? "毎日" : `${n}日ごと`;
    case "week": {
      const days = r.weekdays ?? [];
      if (n === 1 && isWeekdaysOnly(days)) return "平日";
      const dayLabel = days.length
        ? ` ${[...days]
            .sort()
            .map((d) => WEEKDAY_JA[d])
            .join("・")}`
        : "";
      return n === 1 ? `毎週${dayLabel}` : `${n}週間ごと${dayLabel}`;
    }
    case "month":
      return n === 1 ? "毎月" : `${n}か月ごと`;
    case "year":
      return n === 1 ? "毎年" : `${n}年ごと`;
  }
}
