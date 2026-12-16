/** 1 が最も高い。Todoist の p1〜p4 に合わせている */
export type Priority = 1 | 2 | 3 | 4;

/** 日付は端末のローカル日付で YYYY-MM-DD、時刻は HH:mm */
export interface Due {
  date: string;
  time?: string;
}

export type RecurrenceUnit = "day" | "week" | "month" | "year";

export interface Recurrence {
  unit: RecurrenceUnit;
  /** 何単位ごとに繰り返すか。1 なら毎日・毎週など */
  interval: number;
  /** unit が week の時の曜日。0 が日曜。空なら期日の曜日 */
  weekdays?: number[];
}

export type Assignee = "me" | "ai";

/**
 * AI に依頼したタスクの進み具合。
 * queued: 依頼済みで未着手 / working: AI が作業中 / review: AI が報告済みで人の確認待ち
 */
export type AiStatus = "queued" | "working" | "review";

export interface Comment {
  id: string;
  author: Assignee;
  text: string;
  createdAt: string;
}

export interface Task {
  id: string;
  title: string;
  note: string;
  /** null は Inbox */
  projectId: string | null;
  priority: Priority;
  due: Due | null;
  recurrence: Recurrence | null;
  assignee: Assignee;
  aiStatus: AiStatus | null;
  comments: Comment[];
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** 同じ一覧内の並び順。小さいほど上 */
  order: number;
}

export interface Project {
  id: string;
  name: string;
  color: string;
  order: number;
  createdAt: string;
}

export interface AppData {
  version: 1;
  tasks: Task[];
  projects: Project[];
}

export type ViewId =
  | { kind: "all"; includeCompleted?: boolean }
  | { kind: "inbox" }
  | { kind: "today" }
  | { kind: "upcoming" }
  | { kind: "ai" }
  | { kind: "completed" }
  | { kind: "search"; query: string }
  | { kind: "project"; projectId: string };
