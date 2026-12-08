import { addDays, addMonths, fromDateStr, toDateStr, weekday } from "./date";
import type { Assignee, Due, Priority, Recurrence } from "./types";

export type TokenKind = "date" | "time" | "recurrence" | "priority" | "project" | "ai";

export interface Token {
  kind: TokenKind;
  text: string;
  start: number;
  end: number;
}

export interface ParseResult {
  title: string;
  due: Due | null;
  recurrence: Recurrence | null;
  priority: Priority | null;
  projectName: string | null;
  assignee: Assignee | null;
  tokens: Token[];
}

interface Ctx {
  today: string;
  date: string | null;
  time: string | null;
  recurrence: Recurrence | null;
  priority: Priority | null;
  projectName: string | null;
  assignee: Assignee | null;
}

type Group = (string | undefined)[];

interface Rule {
  kind: TokenKind;
  re: RegExp;
  /** 適用できたら true。false なら一致を無視してタイトルに残す */
  apply: (g: Group, ctx: Ctx) => boolean;
}

const WD: Record<string, number> = { 日: 0, 月: 1, 火: 2, 水: 3, 木: 4, 金: 5, 土: 6 };
const EN_WD: [string, number][] = [
  ["sunday", 0],
  ["sun", 0],
  ["monday", 1],
  ["mon", 1],
  ["tuesday", 2],
  ["tues", 2],
  ["tue", 2],
  ["wednesday", 3],
  ["wed", 3],
  ["thursday", 4],
  ["thurs", 4],
  ["thu", 4],
  ["friday", 5],
  ["fri", 5],
  ["saturday", 6],
  ["sat", 6],
];
const EN_WD_RE = EN_WD.map(([w]) => w).join("|");
const enWeekday = (s: string) => EN_WD.find(([w]) => w === s.toLowerCase())?.[1] ?? 1;

// 日本語は単語を空白で区切らないため、「明日の」「明日までに」のような助詞ごと取り込み、
// 助詞が無い時は空白か数字（「明日15時」）が続く場合だけ日付とみなす。「明日香」を誤認しないための制約。
const SP = "[\\s\\u3000]";
const BEFORE = `(?<=^|${SP})`;
const AFTER = `(?:までに|まで|には|に|の|から|(?=$|${SP}|\\d|午|朝|夜|夕))`;
const WORD_END = `(?=$|${SP})`;

const ja = (body: string) => new RegExp(`${BEFORE}(?:${body})${AFTER}`, "gi");
const word = (body: string) => new RegExp(`${BEFORE}(?:${body})${WORD_END}`, "gi");

/** 今日を含まない、次にその曜日になる日 */
function nextWeekday(today: string, wd: number): string {
  const diff = (wd - weekday(today) + 7) % 7 || 7;
  return addDays(today, diff);
}

/** 月曜始まりの週で、offset 週後のその曜日 */
function weekdayInWeek(today: string, wd: number, offsetWeeks: number): string {
  const mondayIndex = (weekday(today) + 6) % 7;
  const monday = addDays(today, -mondayIndex + offsetWeeks * 7);
  return addDays(monday, (wd + 6) % 7);
}

function validDate(y: number, m: number, d: number): string | null {
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return toDateStr(dt);
}

/** 年の省略された月日は、今日より前なら来年とみなす */
function monthDay(today: string, m: number, d: number, y?: number): string | null {
  const t = fromDateStr(today);
  if (y) return validDate(y, m, d);
  const thisYear = validDate(t.getFullYear(), m, d);
  if (thisYear && thisYear >= today) return thisYear;
  return validDate(t.getFullYear() + 1, m, d);
}

function setDate(ctx: Ctx, date: string | null): boolean {
  if (!date || ctx.date) return false;
  ctx.date = date;
  return true;
}

function setRecurrence(ctx: Ctx, r: Recurrence): boolean {
  if (ctx.recurrence) return false;
  ctx.recurrence = r;
  return true;
}

function setTime(ctx: Ctx, h: number, min: number): boolean {
  if (ctx.time || h > 23 || min > 59) return false;
  ctx.time = `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
  return true;
}

const num = (s: string | undefined, fallback = 0) => (s ? Number(s) : fallback);

const RULES: Rule[] = [
  // ---- 繰り返し（「毎週月曜」を日付の「月曜」より先に取るため最初に評価する）
  {
    kind: "recurrence",
    re: ja("毎週((?:[月火水木金土日](?:曜日|曜)?[・、,と]?)+)"),
    apply: (g, ctx) => {
      const days = [
        ...new Set([...(g[1] ?? "")].filter((c) => c in WD).map((c) => WD[c] as number)),
      ];
      return setRecurrence(ctx, { unit: "week", interval: 1, weekdays: days });
    },
  },
  {
    kind: "recurrence",
    re: ja("毎([月火水木金土日])曜日?"),
    apply: (g, ctx) =>
      setRecurrence(ctx, { unit: "week", interval: 1, weekdays: [WD[g[1] ?? "月"] ?? 1] }),
  },
  {
    kind: "recurrence",
    re: ja(`every\\s+(${EN_WD_RE})`),
    apply: (g, ctx) =>
      setRecurrence(ctx, { unit: "week", interval: 1, weekdays: [enWeekday(g[1] ?? "")] }),
  },
  {
    kind: "recurrence",
    re: ja("毎?平日|every\\s+weekday|weekdays"),
    apply: (_g, ctx) =>
      setRecurrence(ctx, { unit: "week", interval: 1, weekdays: [1, 2, 3, 4, 5] }),
  },
  {
    kind: "recurrence",
    re: ja("毎週末|every\\s+weekend"),
    apply: (_g, ctx) => setRecurrence(ctx, { unit: "week", interval: 1, weekdays: [6] }),
  },
  {
    kind: "recurrence",
    re: ja("毎月(\\d{1,2})日"),
    apply: (g, ctx) => {
      const d = num(g[1]);
      if (d < 1 || d > 31) return false;
      if (!ctx.recurrence && !ctx.date) {
        const t = fromDateStr(ctx.today);
        const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
        let date = validDate(t.getFullYear(), t.getMonth() + 1, Math.min(d, last)) ?? ctx.today;
        if (date < ctx.today) date = addMonths(date, 1, d);
        ctx.date = date;
      }
      return setRecurrence(ctx, { unit: "month", interval: 1 });
    },
  },
  {
    kind: "recurrence",
    re: ja("毎日|every\\s*day|daily"),
    apply: (_g, ctx) => setRecurrence(ctx, { unit: "day", interval: 1 }),
  },
  {
    kind: "recurrence",
    re: ja("毎週|every\\s+week|weekly"),
    apply: (_g, ctx) => setRecurrence(ctx, { unit: "week", interval: 1 }),
  },
  {
    kind: "recurrence",
    re: ja("毎月|every\\s+month|monthly"),
    apply: (_g, ctx) => setRecurrence(ctx, { unit: "month", interval: 1 }),
  },
  {
    kind: "recurrence",
    re: ja("毎年|every\\s+year|yearly"),
    apply: (_g, ctx) => setRecurrence(ctx, { unit: "year", interval: 1 }),
  },
  {
    kind: "recurrence",
    re: ja("隔日"),
    apply: (_g, ctx) => setRecurrence(ctx, { unit: "day", interval: 2 }),
  },
  {
    kind: "recurrence",
    re: ja("隔週"),
    apply: (_g, ctx) => setRecurrence(ctx, { unit: "week", interval: 2 }),
  },
  {
    kind: "recurrence",
    re: ja("(\\d{1,3})日(ごと|毎|おき)|every\\s+(\\d{1,3})\\s+days"),
    apply: (g, ctx) => {
      const n = num(g[1] ?? g[3], 1);
      // 「1日おき」は1日空けるので2日ごと
      return setRecurrence(ctx, { unit: "day", interval: g[2] === "おき" ? n + 1 : n });
    },
  },
  {
    kind: "recurrence",
    re: ja("(\\d{1,2})週間?(ごと|毎|おき)|every\\s+(\\d{1,2})\\s+weeks"),
    apply: (g, ctx) => {
      const n = num(g[1] ?? g[3], 1);
      return setRecurrence(ctx, { unit: "week", interval: g[2] === "おき" ? n + 1 : n });
    },
  },
  {
    kind: "recurrence",
    re: ja("(\\d{1,2})[かヶカケ]月(ごと|毎|おき)|every\\s+(\\d{1,2})\\s+months"),
    apply: (g, ctx) => {
      const n = num(g[1] ?? g[3], 1);
      return setRecurrence(ctx, { unit: "month", interval: g[2] === "おき" ? n + 1 : n });
    },
  },

  // ---- 相対日付
  { kind: "date", re: ja("今日|きょう|today|tod"), apply: (_g, ctx) => setDate(ctx, ctx.today) },
  {
    kind: "date",
    re: ja("明々後日|しあさって"),
    apply: (_g, ctx) => setDate(ctx, addDays(ctx.today, 3)),
  },
  {
    kind: "date",
    re: ja("明後日|あさって"),
    apply: (_g, ctx) => setDate(ctx, addDays(ctx.today, 2)),
  },
  {
    kind: "date",
    re: ja("明日|あした|あす|tomorrow|tmr|tom"),
    apply: (_g, ctx) => setDate(ctx, addDays(ctx.today, 1)),
  },
  {
    kind: "date",
    re: ja("(\\d{1,3})日後|in\\s+(\\d{1,3})\\s+days?"),
    apply: (g, ctx) => setDate(ctx, addDays(ctx.today, num(g[1] ?? g[2]))),
  },
  {
    kind: "date",
    re: ja("(\\d{1,2})週間後|in\\s+(\\d{1,2})\\s+weeks?"),
    apply: (g, ctx) => setDate(ctx, addDays(ctx.today, 7 * num(g[1] ?? g[2]))),
  },
  {
    kind: "date",
    re: ja("(\\d{1,2})[かヶカケ]月後|in\\s+(\\d{1,2})\\s+months?"),
    apply: (g, ctx) => setDate(ctx, addMonths(ctx.today, num(g[1] ?? g[2]))),
  },
  {
    kind: "date",
    re: ja("来週末|next\\s+weekend"),
    apply: (_g, ctx) => setDate(ctx, weekdayInWeek(ctx.today, 6, 1)),
  },
  {
    kind: "date",
    re: ja("今週末|週末|this\\s+weekend|weekend"),
    apply: (_g, ctx) =>
      setDate(ctx, weekday(ctx.today) === 6 ? ctx.today : weekdayInWeek(ctx.today, 6, 0)),
  },
  {
    kind: "date",
    re: ja("(?:(今週|来週|再来週)の?)?([月火水木金土日])曜日?"),
    apply: (g, ctx) => {
      const wd = WD[g[2] ?? "月"] ?? 1;
      if (!g[1]) return setDate(ctx, nextWeekday(ctx.today, wd));
      const offset = g[1] === "今週" ? 0 : g[1] === "来週" ? 1 : 2;
      return setDate(ctx, weekdayInWeek(ctx.today, wd, offset));
    },
  },
  {
    kind: "date",
    re: ja(`(next\\s+)?(${EN_WD_RE})`),
    apply: (g, ctx) => {
      const wd = enWeekday(g[2] ?? "");
      return setDate(ctx, g[1] ? weekdayInWeek(ctx.today, wd, 1) : nextWeekday(ctx.today, wd));
    },
  },
  {
    kind: "date",
    re: ja("再来週"),
    apply: (_g, ctx) => setDate(ctx, weekdayInWeek(ctx.today, 1, 2)),
  },
  {
    kind: "date",
    re: ja("来週|next\\s+week"),
    apply: (_g, ctx) => setDate(ctx, weekdayInWeek(ctx.today, 1, 1)),
  },
  {
    kind: "date",
    re: ja("来月|next\\s+month"),
    apply: (_g, ctx) => {
      const t = fromDateStr(ctx.today);
      return setDate(ctx, toDateStr(new Date(t.getFullYear(), t.getMonth() + 1, 1)));
    },
  },
  {
    kind: "date",
    re: ja("月末|end\\s+of\\s+month"),
    apply: (_g, ctx) => {
      const t = fromDateStr(ctx.today);
      return setDate(ctx, toDateStr(new Date(t.getFullYear(), t.getMonth() + 1, 0)));
    },
  },

  // ---- 絶対日付
  {
    kind: "date",
    re: ja("(\\d{4})-(\\d{1,2})-(\\d{1,2})"),
    apply: (g, ctx) => setDate(ctx, validDate(num(g[1]), num(g[2]), num(g[3]))),
  },
  {
    kind: "date",
    re: ja("(?:(\\d{4})年)?(\\d{1,2})月(\\d{1,2})日"),
    apply: (g, ctx) =>
      setDate(ctx, monthDay(ctx.today, num(g[2]), num(g[3]), num(g[1]) || undefined)),
  },
  {
    kind: "date",
    re: ja("(?:(\\d{4})/)?(\\d{1,2})/(\\d{1,2})"),
    apply: (g, ctx) =>
      setDate(ctx, monthDay(ctx.today, num(g[2]), num(g[3]), num(g[1]) || undefined)),
  },
  {
    kind: "date",
    re: ja("(\\d{1,2})日"),
    apply: (g, ctx) => {
      const d = num(g[1]);
      const t = fromDateStr(ctx.today);
      let date = validDate(t.getFullYear(), t.getMonth() + 1, d);
      if (!date || date < ctx.today) {
        const n = new Date(t.getFullYear(), t.getMonth() + 1, 1);
        date = validDate(n.getFullYear(), n.getMonth() + 1, d);
      }
      return setDate(ctx, date);
    },
  },

  // ---- 時刻（「明日15時」のように日付の直後に続くため、前の境界は数字以外なら可とする）
  {
    kind: "time",
    re: /(?<![\d:/])(午前|午後|朝|夜|夕方)?(\d{1,2})時(?:(\d{1,2})分|(半))?(?:に|から|まで)?(?!\d)/gi,
    apply: (g, ctx) => {
      let h = num(g[2]);
      const m = g[4] ? 30 : num(g[3]);
      if ((g[1] === "午後" || g[1] === "夜" || g[1] === "夕方") && h < 12) h += 12;
      if (g[1] === "午前" && h === 12) h = 0;
      return setTime(ctx, h, m);
    },
  },
  {
    kind: "time",
    re: /(?<![\d:/])(\d{1,2})(?::(\d{2}))?\s?(am|pm)(?![a-z])/gi,
    apply: (g, ctx) => {
      let h = num(g[1]);
      if (h > 12) return false;
      const pm = g[3]?.toLowerCase() === "pm";
      if (pm && h < 12) h += 12;
      if (!pm && h === 12) h = 0;
      return setTime(ctx, h, num(g[2]));
    },
  },
  {
    kind: "time",
    re: /(?<![\d:/])(\d{1,2}):(\d{2})(?:に|から|まで)?(?![\d:])/gi,
    apply: (g, ctx) => setTime(ctx, num(g[1]), num(g[2])),
  },
  {
    kind: "time",
    re: ja("正午|noon"),
    apply: (_g, ctx) => setTime(ctx, 12, 0),
  },

  // ---- 優先度・プロジェクト・AI 依頼
  {
    kind: "priority",
    re: word("[pP]([1-4])|!([1-4])"),
    apply: (g, ctx) => {
      if (ctx.priority) return false;
      ctx.priority = num(g[1] ?? g[2]) as Priority;
      return true;
    },
  },
  {
    kind: "project",
    re: new RegExp(`${BEFORE}#([^\\s\\u3000#@]+)${WORD_END}`, "g"),
    apply: (g, ctx) => {
      if (ctx.projectName) return false;
      ctx.projectName = g[1] ?? null;
      return true;
    },
  },
  {
    kind: "ai",
    re: word("@ai"),
    apply: (_g, ctx) => {
      ctx.assignee = "ai";
      return true;
    },
  },
];

/** 全角英数記号を半角にする。文字数が変わらないので、トークンの位置は元の文字列とそのまま対応する */
function toHalfWidth(s: string): string {
  return s
    .replace(/[\uff01-\uff5e]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, " ");
}

/** 繰り返しだけ指定された時の初回の期日 */
function firstOccurrence(r: Recurrence, today: string): string {
  if (r.unit === "week" && r.weekdays?.length) {
    for (let i = 0; i < 7; i++) {
      const d = addDays(today, i);
      if (r.weekdays.includes(weekday(d))) return d;
    }
  }
  return today;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * 既存のプロジェクト名をそのまま読み取る規則。汎用の「#xxx」は空白で切れるため、
 * 「#Side Project」のように空白を含む名前はこちらで拾う。
 * 名前の後半が「daily」のように他の規則に先取りされないよう、全規則より先に評価する。
 */
function projectNameRule(projectNames: readonly string[]): Rule | null {
  const byKey = new Map<string, string>();
  for (const name of projectNames) {
    const key = toHalfWidth(name).trim().replace(/\s+/g, " ").toLowerCase();
    if (key && !byKey.has(key)) byKey.set(key, name);
  }
  if (byKey.size === 0) return null;
  // 「#仕事」と「#仕事 A」のように前方が重なる名前は、長い方を優先する
  const alts = [...byKey.keys()]
    .sort((a, b) => b.length - a.length)
    .map((k) => escapeRe(k).replace(/ /g, `${SP}+`));
  return {
    kind: "project",
    re: new RegExp(`${BEFORE}#(${alts.join("|")})${WORD_END}`, "gi"),
    apply: (g, ctx) => {
      if (ctx.projectName) return false;
      const key = (g[1] ?? "").replace(/\s+/g, " ").toLowerCase();
      ctx.projectName = byKey.get(key) ?? g[1] ?? null;
      return true;
    },
  };
}

function run(
  text: string,
  today: string,
  projectNames: readonly string[] = [],
): { ctx: Ctx; tokens: Token[]; rest: string } {
  const src = toHalfWidth(text);
  const used = new Array<boolean>(src.length).fill(false);
  const ctx: Ctx = {
    today,
    date: null,
    time: null,
    recurrence: null,
    priority: null,
    projectName: null,
    assignee: null,
  };
  const tokens: Token[] = [];

  const known = projectNameRule(projectNames);
  for (const rule of known ? [known, ...RULES] : RULES) {
    rule.re.lastIndex = 0;
    for (let m = rule.re.exec(src); m; m = rule.re.exec(src)) {
      if (m[0].length === 0) {
        rule.re.lastIndex++;
        continue;
      }
      const start = m.index;
      const end = start + m[0].length;
      if (used.slice(start, end).some(Boolean)) continue;
      if (!rule.apply([...m].slice(0), ctx)) continue;
      used.fill(true, start, end);
      tokens.push({ kind: rule.kind, text: text.slice(start, end), start, end });
    }
  }

  const rest = [...text]
    .map((c, i) => (used[i] ? " " : c))
    .join("")
    .replace(/[\s\u3000]+/g, " ")
    .trim();
  tokens.sort((a, b) => a.start - b.start);
  return { ctx, tokens, rest };
}

function resolveDue(ctx: Ctx): Due | null {
  let date = ctx.date;
  if (!date && ctx.recurrence) date = firstOccurrence(ctx.recurrence, ctx.today);
  if (!date && ctx.time) date = ctx.today;
  if (!date) return null;
  return ctx.time ? { date, time: ctx.time } : { date };
}

/**
 * クイック追加の入力を解析し、タイトルと属性に分ける。
 * projectNames に既存のプロジェクト名を渡すと、空白を含む名前も「#名前」で読み取る
 */
export function parseQuickAdd(
  text: string,
  today: string,
  projectNames: readonly string[] = [],
): ParseResult {
  const { ctx, tokens, rest } = run(text, today, projectNames);
  return {
    title: rest,
    due: resolveDue(ctx),
    recurrence: ctx.recurrence,
    priority: ctx.priority,
    projectName: ctx.projectName,
    assignee: ctx.assignee,
    tokens,
  };
}

/** 期日欄に自然文で入力された日付を解析する。日付として読めなければ null */
export function parseDateText(
  text: string,
  today: string,
): { due: Due; recurrence: Recurrence | null } | null {
  const { ctx } = run(text, today);
  const due = resolveDue(ctx);
  return due ? { due, recurrence: ctx.recurrence } : null;
}
