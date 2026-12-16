/**
 * データ操作の純粋関数。UI・AI 向け API・将来のサーバー同期のいずれからも同じ規則で操作するために、
 * 副作用を持たず AppData を受け取って新しい AppData を返す形にしている。
 */
import { addDays, diffDays } from "./date";
import { parseQuickAdd } from "./parse";
import { nextOccurrence } from "./recurrence";
import type {
  AiStatus,
  AppData,
  Assignee,
  Comment,
  Due,
  Priority,
  Project,
  Recurrence,
  Task,
  ViewId,
} from "./types";

export const PROJECT_COLORS = [
  "#e5484d",
  "#f76b15",
  "#ffc53d",
  "#46a758",
  "#12a594",
  "#0090ff",
  "#6e56cf",
  "#d6409f",
  "#8d8d8d",
];

export function emptyData(): AppData {
  return { version: 1, tasks: [], projects: [] };
}

export function newId(existing?: Set<string>): string {
  for (;;) {
    const id = Math.random().toString(36).slice(2, 10).padEnd(8, "0");
    if (!existing?.has(id)) return id;
  }
}

const maxOrder = (items: { order: number }[]) => items.reduce((m, t) => Math.max(m, t.order), 0);

export interface TaskInput {
  title: string;
  note?: string;
  projectId?: string | null;
  priority?: Priority;
  due?: Due | null;
  recurrence?: Recurrence | null;
  assignee?: Assignee;
  aiStatus?: AiStatus | null;
}

export function createTask(
  data: AppData,
  input: TaskInput,
  now: string,
): { data: AppData; task: Task } {
  const assignee = input.assignee ?? "me";
  const task: Task = {
    id: newId(new Set(data.tasks.map((t) => t.id))),
    title: input.title.trim(),
    note: input.note ?? "",
    projectId: input.projectId ?? null,
    priority: input.priority ?? 4,
    due: input.due ?? null,
    recurrence: input.recurrence ?? null,
    assignee,
    aiStatus: assignee === "ai" ? (input.aiStatus ?? "queued") : null,
    comments: [],
    completedAt: null,
    createdAt: now,
    updatedAt: now,
    order: maxOrder(data.tasks) + 1,
  };
  return { data: { ...data, tasks: [...data.tasks, task] }, task };
}

export type TaskPatch = Partial<
  Pick<
    Task,
    "title" | "note" | "projectId" | "priority" | "due" | "recurrence" | "assignee" | "aiStatus"
  >
>;

export function updateTask(data: AppData, id: string, patch: TaskPatch, now: string): AppData {
  return {
    ...data,
    tasks: data.tasks.map((t) => {
      if (t.id !== id) return t;
      const next: Task = { ...t, ...patch, updatedAt: now };
      // 担当を AI に切り替えたら依頼済みにし、自分に戻したら AI の状態を消す
      if (patch.assignee === "ai" && !next.aiStatus) next.aiStatus = "queued";
      if (next.assignee === "me") next.aiStatus = null;
      if (!next.due) next.recurrence = null;
      return next;
    }),
  };
}

export interface CompleteResult {
  data: AppData;
  /** 繰り返しタスクで次回に進んだ時の新しい期日 */
  nextDate: string | null;
}

/** 繰り返しタスクは完了にせず次の期日へ進める */
export function completeTask(
  data: AppData,
  id: string,
  now: string,
  today: string,
): CompleteResult {
  const task = data.tasks.find((t) => t.id === id);
  if (!task || task.completedAt) return { data, nextDate: null };
  if (task.recurrence && task.due) {
    const nextDate = nextOccurrence(task.due.date, task.recurrence, today);
    const due = { ...task.due, date: nextDate };
    return {
      data: {
        ...data,
        tasks: data.tasks.map((t) =>
          t.id === id
            ? { ...t, due, updatedAt: now, aiStatus: t.assignee === "ai" ? "queued" : null }
            : t,
        ),
      },
      nextDate,
    };
  }
  return {
    data: {
      ...data,
      tasks: data.tasks.map((t) => (t.id === id ? { ...t, completedAt: now, updatedAt: now } : t)),
    },
    nextDate: null,
  };
}

export function uncompleteTask(data: AppData, id: string, now: string): AppData {
  return {
    ...data,
    tasks: data.tasks.map((t) => (t.id === id ? { ...t, completedAt: null, updatedAt: now } : t)),
  };
}

export function deleteTask(data: AppData, id: string): AppData {
  return { ...data, tasks: data.tasks.filter((t) => t.id !== id) };
}

export function addComment(
  data: AppData,
  id: string,
  author: Assignee,
  text: string,
  now: string,
): { data: AppData; comment: Comment | null } {
  const task = data.tasks.find((t) => t.id === id);
  if (!task || !text.trim()) return { data, comment: null };
  const comment: Comment = {
    id: newId(new Set(task.comments.map((c) => c.id))),
    author,
    text: text.trim(),
    createdAt: now,
  };
  return {
    data: {
      ...data,
      tasks: data.tasks.map((t) =>
        t.id === id ? { ...t, comments: [...t.comments, comment], updatedAt: now } : t,
      ),
    },
    comment,
  };
}

export function deleteComment(data: AppData, taskId: string, commentId: string): AppData {
  return {
    ...data,
    tasks: data.tasks.map((t) =>
      t.id === taskId ? { ...t, comments: t.comments.filter((c) => c.id !== commentId) } : t,
    ),
  };
}

/**
 * 表示中の一覧を並べ替えた結果を保存する。
 * 一覧に出ていないタスクとの前後関係を崩さないよう、表示中のタスクが元々持っていた order の値を並べ直して割り当てる。
 */
export function reorderTasks(data: AppData, orderedIds: string[]): AppData {
  const ids = new Set(orderedIds);
  const slots = data.tasks
    .filter((t) => ids.has(t.id))
    .map((t) => t.order)
    .sort((a, b) => a - b);
  const orderOf = new Map(orderedIds.map((id, i) => [id, slots[i] ?? 0]));
  return {
    ...data,
    tasks: data.tasks.map((t) =>
      orderOf.has(t.id) ? { ...t, order: orderOf.get(t.id) ?? t.order } : t,
    ),
  };
}

export function createProject(
  data: AppData,
  name: string,
  now: string,
  color?: string,
): { data: AppData; project: Project } {
  const project: Project = {
    id: newId(new Set(data.projects.map((p) => p.id))),
    name: name.trim(),
    color: color ?? PROJECT_COLORS[data.projects.length % PROJECT_COLORS.length] ?? "#8d8d8d",
    order: maxOrder(data.projects) + 1,
    createdAt: now,
  };
  return { data: { ...data, projects: [...data.projects, project] }, project };
}

export function updateProject(
  data: AppData,
  id: string,
  patch: Partial<Pick<Project, "name" | "color">>,
): AppData {
  return { ...data, projects: data.projects.map((p) => (p.id === id ? { ...p, ...patch } : p)) };
}

/** プロジェクトを消すと中のタスクも消す。Todoist と同じ挙動 */
export function deleteProject(data: AppData, id: string): AppData {
  return {
    ...data,
    projects: data.projects.filter((p) => p.id !== id),
    tasks: data.tasks.filter((t) => t.projectId !== id),
  };
}

export function findProjectByName(data: AppData, name: string): Project | undefined {
  const n = name.trim().toLowerCase();
  return data.projects.find((p) => p.name.toLowerCase() === n);
}

export interface QuickAddDefaults {
  projectId?: string | null;
  due?: Due | null;
  assignee?: Assignee;
}

/** クイック追加の文字列からタスクを作る。存在しない #プロジェクト は新しく作る */
export function quickAdd(
  data: AppData,
  text: string,
  now: string,
  today: string,
  defaults: QuickAddDefaults = {},
): { data: AppData; task: Task | null } {
  const parsed = parseQuickAdd(
    text,
    today,
    data.projects.map((p) => p.name),
  );
  if (!parsed.title) return { data, task: null };
  let next = data;
  let projectId = defaults.projectId ?? null;
  if (parsed.projectName) {
    const found = findProjectByName(next, parsed.projectName);
    if (found) projectId = found.id;
    else {
      const created = createProject(next, parsed.projectName, now);
      next = created.data;
      projectId = created.project.id;
    }
  }
  return createTask(
    next,
    {
      title: parsed.title,
      projectId,
      priority: parsed.priority ?? 4,
      due: parsed.due ?? defaults.due ?? null,
      recurrence: parsed.recurrence,
      assignee: parsed.assignee ?? defaults.assignee ?? "me",
    },
    now,
  );
}

// ---------------------------------------------------------------- 表示用の抽出

export interface Section {
  key: string;
  title: string;
  tasks: Task[];
  /** この見出しの下で追加した時に付ける期日 */
  addDue?: Due | null;
  /** 別の見出しからこの見出しへドラッグした時に適用する変更。無ければこの見出しへは移せない */
  dropPatch?: TaskPatch;
  tone?: "overdue" | "normal";
}

const byOrder = (a: Task, b: Task) => a.order - b.order;
const byDueThenOrder = (a: Task, b: Task) =>
  (a.due?.date ?? "").localeCompare(b.due?.date ?? "") || byOrder(a, b);
const open = (t: Task) => !t.completedAt;

const completedTasks = (tasks: Task[]) =>
  tasks
    .filter((t) => t.completedAt)
    .sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? ""));

export const UPCOMING_DAYS = 14;

export function sectionsForView(data: AppData, view: ViewId, today: string): Section[] {
  const tasks = data.tasks;
  switch (view.kind) {
    case "all": {
      const active = { key: "all", title: "", tasks: tasks.filter(open).sort(byOrder) };
      if (!view.includeCompleted) return [active];
      return [active, { key: "all-done", title: "完了済み", tasks: completedTasks(tasks) }];
    }
    case "inbox":
      return [
        {
          key: "inbox",
          title: "",
          tasks: tasks.filter((t) => open(t) && t.projectId === null).sort(byOrder),
        },
      ];
    case "project":
      return [
        {
          key: view.projectId,
          title: "",
          tasks: tasks.filter((t) => open(t) && t.projectId === view.projectId).sort(byOrder),
        },
      ];
    case "today": {
      const overdue = tasks
        .filter((t) => open(t) && t.due && t.due.date < today)
        .sort(byDueThenOrder);
      const todays = tasks.filter((t) => open(t) && t.due?.date === today).sort(byOrder);
      const sections: Section[] = [];
      if (overdue.length)
        sections.push({ key: "overdue", title: "期限切れ", tasks: overdue, tone: "overdue" });
      sections.push({
        key: "today",
        title: overdue.length ? "今日" : "",
        tasks: todays,
        addDue: { date: today },
        dropPatch: { due: { date: today } },
      });
      return sections;
    }
    case "upcoming": {
      const sections: Section[] = [];
      const overdue = tasks
        .filter((t) => open(t) && t.due && t.due.date < today)
        .sort(byDueThenOrder);
      if (overdue.length)
        sections.push({ key: "overdue", title: "期限切れ", tasks: overdue, tone: "overdue" });
      for (let i = 0; i < UPCOMING_DAYS; i++) {
        const date = addDays(today, i);
        sections.push({
          key: date,
          title: date,
          tasks: tasks.filter((t) => open(t) && t.due?.date === date).sort(byOrder),
          addDue: { date },
          dropPatch: { due: { date } },
        });
      }
      const later = tasks
        .filter((t) => open(t) && t.due && diffDays(t.due.date, today) >= UPCOMING_DAYS)
        .sort(byDueThenOrder);
      if (later.length) sections.push({ key: "later", title: "それ以降", tasks: later });
      return sections;
    }
    case "ai": {
      const ai = tasks.filter((t) => open(t) && t.assignee === "ai");
      const of = (s: AiStatus) => ai.filter((t) => t.aiStatus === s).sort(byOrder);
      return [
        {
          key: "review",
          title: "確認待ち",
          tasks: of("review"),
          dropPatch: { aiStatus: "review" },
        },
        {
          key: "working",
          title: "AI が作業中",
          tasks: of("working"),
          dropPatch: { aiStatus: "working" },
        },
        {
          key: "queued",
          title: "依頼済み",
          tasks: of("queued"),
          dropPatch: { aiStatus: "queued" },
        },
      ];
    }
    case "completed": {
      return [{ key: "completed", title: "", tasks: completedTasks(tasks) }];
    }
    case "search": {
      const q = view.query.trim().toLowerCase();
      if (!q) return [{ key: "search", title: "", tasks: [] }];
      const hit = (t: Task) =>
        t.title.toLowerCase().includes(q) ||
        t.note.toLowerCase().includes(q) ||
        t.comments.some((c) => c.text.toLowerCase().includes(q));
      return [
        { key: "search", title: "", tasks: tasks.filter((t) => open(t) && hit(t)).sort(byOrder) },
        {
          key: "search-done",
          title: "完了済み",
          tasks: tasks.filter((t) => !open(t) && hit(t)).sort(byOrder),
        },
      ];
    }
  }
}

export function countForView(data: AppData, view: ViewId, today: string): number {
  if (view.kind === "upcoming" || view.kind === "completed" || view.kind === "search") return 0;
  return sectionsForView(data, view, today).reduce((n, s) => n + s.tasks.length, 0);
}
