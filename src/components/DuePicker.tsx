import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useToday } from "../hooks";
import { addDays, formatDue, fromDateStr, toDateStr, WEEKDAY_JA, weekday } from "../lib/date";
import { parseDateText } from "../lib/parse";
import { formatRecurrence } from "../lib/recurrence";
import type { Due, Recurrence } from "../lib/types";
import { Icon } from "./Icon";
import { Collapse, reducedMotion } from "./Motion";
import { isComposing } from "./QuickAdd";

interface Props {
  due: Due | null;
  recurrence: Recurrence | null;
  anchor: HTMLElement | null;
  onChange: (due: Due | null, recurrence: Recurrence | null) => void;
  onClose: () => void;
}

const RECUR_PRESETS: { key: string; label: string; make: (date: string) => Recurrence | null }[] = [
  { key: "none", label: "繰り返さない", make: () => null },
  { key: "day", label: "毎日", make: () => ({ unit: "day", interval: 1 }) },
  {
    key: "weekdays",
    label: "平日",
    make: () => ({ unit: "week", interval: 1, weekdays: [1, 2, 3, 4, 5] }),
  },
  {
    key: "week",
    label: "毎週",
    make: (d) => ({ unit: "week", interval: 1, weekdays: [weekday(d)] }),
  },
  { key: "month", label: "毎月", make: () => ({ unit: "month", interval: 1 }) },
  { key: "year", label: "毎年", make: () => ({ unit: "year", interval: 1 }) },
];

function recurKey(r: Recurrence | null): string {
  if (!r) return "none";
  if (r.interval !== 1) return "custom";
  if (r.unit === "week") {
    const w = r.weekdays ?? [];
    if (w.length === 5 && [1, 2, 3, 4, 5].every((d) => w.includes(d))) return "weekdays";
    return w.length <= 1 ? "week" : "custom";
  }
  return r.unit;
}

/** 閉じる動きの長さ。styles.css の popover-out と合わせる */
const EXIT_MS = 140;

export function DuePicker({ due, recurrence, anchor, onChange, onClose: close }: Props) {
  const today = useToday();
  const [text, setText] = useState("");
  const [month, setMonth] = useState(() => {
    const d = fromDateStr(due?.date ?? today);
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  /** 月を送った向き。カレンダーを送った向きへ滑らせる */
  const [monthDir, setMonthDir] = useState<0 | 1 | -1>(0);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; origin: string } | null>(null);
  const [closing, setClosing] = useState(false);

  // 閉じる動きを見せてから親に閉じてもらう
  const onClose = () => {
    if (closing) return;
    setClosing(true);
    setTimeout(close, reducedMotion() ? 0 : EXIT_MS);
  };

  const shiftMonth = (dir: 1 | -1) => {
    setMonthDir(dir);
    setMonth(new Date(month.getFullYear(), month.getMonth() + dir, 1));
  };

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const r = anchor?.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (!r || vw < 520) {
      setPos({ top: Math.max(12, (vh - h) / 2), left: (vw - w) / 2, origin: "center" });
      return;
    }
    let top = r.bottom + 6;
    const above = top + h > vh - 12;
    if (above) top = Math.max(12, r.top - h - 6);
    const left = Math.min(Math.max(12, r.left), vw - w - 12);
    // 押したボタンの側から広がって見えるようにする
    const ox = Math.min(Math.max(r.left + r.width / 2 - left, 0), w);
    setPos({ top, left, origin: `${ox}px ${above ? "100%" : "0"}` });
  }, [anchor]);

  const parsed = text ? parseDateText(text, today) : null;

  const pick = (date: string | null) => {
    if (!date) onChange(null, null);
    else onChange({ date, ...(due?.time ? { time: due.time } : {}) }, recurrence);
    onClose();
  };

  const quick = [
    { label: "今日", date: today, icon: "today" as const },
    { label: "明日", date: addDays(today, 1), icon: "upcoming" as const },
    {
      label: "今週末",
      date: weekday(today) === 6 ? today : addDays(today, (6 - weekday(today) + 7) % 7 || 7),
      icon: "upcoming" as const,
    },
    {
      label: "来週",
      date: addDays(today, (8 - weekday(today)) % 7 || 7),
      icon: "upcoming" as const,
    },
  ];

  // 日曜始まりの月カレンダー
  const first = toDateStr(month);
  const start = addDays(first, -weekday(first));
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const trimmed =
    days[35] && fromDateStr(days[35]).getMonth() !== month.getMonth() ? days.slice(0, 35) : days;

  const key = recurKey(recurrence);

  // 行の transform の影響で position: fixed がずれないよう body 直下に描画する
  return createPortal(
    <>
      <div
        className="popover-backdrop"
        data-state={closing ? "closing" : "open"}
        onMouseDown={onClose}
      />
      <div
        ref={ref}
        className="popover"
        role="dialog"
        aria-label="期日を選ぶ"
        data-state={closing ? "closing" : "open"}
        style={
          pos
            ? { top: pos.top, left: pos.left, transformOrigin: pos.origin }
            : { opacity: 0, animation: "none" }
        }
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        <input
          className="dp-input"
          autoFocus={window.innerWidth > 760}
          placeholder="例: 来週金曜 10時、毎週月曜"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (isComposing(e)) return;
            if (e.key === "Enter" && parsed) {
              onChange(parsed.due, parsed.recurrence ?? recurrence);
              onClose();
            }
          }}
        />
        <Collapse show={!!text}>
          <div className="dp-preview">
            {parsed
              ? `${formatDue(parsed.due.date, today, parsed.due.time)}${
                  parsed.recurrence ? `・${formatRecurrence(parsed.recurrence)}` : ""
                }（Enter で決定）`
              : "日付として読み取れません"}
          </div>
        </Collapse>
        <div className="dp-quick">
          {quick.map((q) => (
            <button type="button" key={q.label} onClick={() => pick(q.date)}>
              <Icon name={q.icon} size={16} />
              {q.label}
              <span className="sub">
                {fromDateStr(q.date).getMonth() + 1}/{fromDateStr(q.date).getDate()}（
                {WEEKDAY_JA[weekday(q.date)]}）
              </span>
            </button>
          ))}
          {due && (
            <button type="button" onClick={() => pick(null)}>
              <Icon name="close" size={16} />
              日付なし
            </button>
          )}
        </div>
        <div className="cal">
          <div className="cal-head">
            <span key={first} className="cal-month" data-dir={monthDir}>
              {month.getFullYear()}年{month.getMonth() + 1}月
            </span>
            <button
              type="button"
              className="icon-btn"
              aria-label="前の月"
              onClick={() => shiftMonth(-1)}
            >
              <Icon name="chevronLeft" size={16} />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label="次の月"
              onClick={() => shiftMonth(1)}
            >
              <Icon name="chevron" size={16} />
            </button>
          </div>
          <div className="cal-grid">
            {WEEKDAY_JA.map((w) => (
              <div key={w} className="wd">
                {w}
              </div>
            ))}
          </div>
          {/* 月ごとに作り直し、送った向きから滑り込ませる */}
          <div key={first} className="cal-grid cal-days" data-dir={monthDir}>
            {trimmed.map((d) => {
              const dt = fromDateStr(d);
              const inMonth = dt.getMonth() === month.getMonth();
              const cls = [
                d < today ? "past" : "",
                d === today ? "today" : "",
                d === due?.date ? "sel" : "",
              ].join(" ");
              return (
                <button
                  type="button"
                  key={d}
                  className={cls}
                  style={inMonth ? undefined : { opacity: 0.4 }}
                  aria-label={formatDue(d, today)}
                  onClick={() => pick(d)}
                >
                  {dt.getDate()}
                </button>
              );
            })}
          </div>
        </div>
        <div className="dp-foot">
          <Icon name="clock" size={16} className="prio-4" />
          <input
            type="time"
            aria-label="時刻"
            value={due?.time ?? ""}
            onChange={(e) => {
              const date = due?.date ?? today;
              onChange(e.target.value ? { date, time: e.target.value } : { date }, recurrence);
            }}
          />
          <Icon name="repeat" size={16} className="prio-4" />
          <select
            aria-label="繰り返し"
            value={key}
            onChange={(e) => {
              const preset = RECUR_PRESETS.find((p) => p.key === e.target.value);
              if (!preset) return;
              const date = due?.date ?? today;
              onChange(due ?? { date }, preset.make(date));
            }}
          >
            {key === "custom" && recurrence && (
              <option value="custom">{formatRecurrence(recurrence)}</option>
            )}
            {RECUR_PRESETS.map((p) => (
              <option key={p.key} value={p.key}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
      </div>
    </>,
    document.body,
  );
}
