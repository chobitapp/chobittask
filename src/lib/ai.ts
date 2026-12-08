/**
 * AI からタスクを読み書きするための入口。
 *
 * 初期版はタスクがブラウザの中にしか無いため、AI はこのページを通して操作する。
 * - window.chobittask: ブラウザを操作できる AI（Claude in Chrome など）がページ上の JavaScript から呼ぶ
 * - WebMCP（document.modelContext）: 対応ブラウザでは同じ操作をツールとして公開する。
 *   Chrome DevTools MCP を使えば、Claude Code などの外部の AI も開いているタブのツールを呼べる
 * Google ログインで D1 に保存するようになったら、同じ操作をサーバーの MCP エンドポイントからも公開する。
 */
import { actions, store } from "./app";
import { todayStr } from "./date";
import * as ops from "./ops";
import { parseDateText } from "./parse";
import { formatRecurrence } from "./recurrence";
import { nowIso } from "./store";
import { showToast } from "./toast";
import type { AiStatus, Assignee, Due, Priority, Recurrence, Task } from "./types";

export interface AiTask {
  id: string;
  title: string;
  note: string;
  project: string | null;
  priority: Priority;
  /** "YYYY-MM-DD" または "YYYY-MM-DD HH:mm" */
  due: string | null;
  recurrence: string | null;
  assignee: Assignee;
  aiStatus: AiStatus | null;
  completed: boolean;
  comments: { author: Assignee; text: string; createdAt: string }[];
  createdAt: string;
}

function toAi(t: Task): AiTask {
  const project = t.projectId
    ? store.getData().projects.find((p) => p.id === t.projectId)
    : undefined;
  return {
    id: t.id,
    title: t.title,
    note: t.note,
    project: project?.name ?? null,
    priority: t.priority,
    due: t.due ? (t.due.time ? `${t.due.date} ${t.due.time}` : t.due.date) : null,
    recurrence: t.recurrence ? formatRecurrence(t.recurrence) : null,
    assignee: t.assignee,
    aiStatus: t.aiStatus,
    completed: !!t.completedAt,
    comments: t.comments.map((c) => ({ author: c.author, text: c.text, createdAt: c.createdAt })),
    createdAt: t.createdAt,
  };
}

function mustTask(id: string): Task {
  const t = store.getData().tasks.find((x) => x.id === id);
  if (!t) throw new Error(`タスクが見つかりません: ${id}`);
  return t;
}

/** 期日の指定を解釈する。YYYY-MM-DD [HH:mm] の他、「明日 15時」「毎週月曜」のような自然文も受け付ける */
function parseDue(
  input: string | null | undefined,
): { due: Due | null; recurrence: Recurrence | null } | undefined {
  if (input === undefined) return undefined;
  if (input === null || input === "") return { due: null, recurrence: null };
  const m = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?$/.exec(input.trim());
  if (m?.[1]) return { due: m[2] ? { date: m[1], time: m[2] } : { date: m[1] }, recurrence: null };
  const parsed = parseDateText(input, todayStr());
  if (!parsed) throw new Error(`期日を解釈できません: ${input}`);
  return parsed;
}

function resolveProject(name: string | null | undefined): string | null | undefined {
  if (name === undefined) return undefined;
  if (name === null || name === "" || name === "受信箱" || name.toLowerCase() === "inbox")
    return null;
  const data = store.getData();
  const found = data.projects.find((p) => p.id === name) ?? ops.findProjectByName(data, name);
  return found ? found.id : actions.createProject(name);
}

const say = (msg: string) => showToast(`AI: ${msg}`, { undoId: store.lastUndoId() });
const short = (s: string) => (s.length > 20 ? `${s.slice(0, 20)}…` : s);

export interface TaskFields {
  title?: string;
  note?: string;
  /** プロジェクト名。無ければ作る。null か "受信箱" で受信箱 */
  project?: string | null;
  priority?: Priority;
  /** "2026-12-25"、"2026-12-25 15:00"、「明日 15時」など。null で期日なし */
  due?: string | null;
  assignee?: Assignee;
  aiStatus?: AiStatus;
}

type ListFilter = {
  view?: "inbox" | "today" | "upcoming" | "ai" | "completed" | "all";
  project?: string;
  query?: string;
  includeCompleted?: boolean;
};

export const api = {
  version: "1",

  help(): string {
    return HELP;
  },

  listTasks(filter: ListFilter = {}): AiTask[] {
    const data = store.getData();
    const today = todayStr();
    let tasks: Task[];
    if (filter.view && filter.view !== "all") {
      tasks = ops.sectionsForView(data, { kind: filter.view }, today).flatMap((s) => s.tasks);
    } else {
      tasks = [...data.tasks].sort((a, b) => a.order - b.order);
      if (!filter.includeCompleted) tasks = tasks.filter((t) => !t.completedAt);
    }
    if (filter.project) {
      const pid = resolveProjectId(filter.project);
      tasks = tasks.filter((t) => t.projectId === pid);
    }
    if (filter.query) {
      const q = filter.query.toLowerCase();
      tasks = tasks.filter((t) => `${t.title}\n${t.note}`.toLowerCase().includes(q));
    }
    return tasks.map(toAi);
  },

  /** AI に依頼されていて、まだ報告していないタスク */
  listAiRequests(): AiTask[] {
    return store
      .getData()
      .tasks.filter((t) => !t.completedAt && t.assignee === "ai" && t.aiStatus !== "review")
      .sort((a, b) => a.priority - b.priority || a.order - b.order)
      .map(toAi);
  },

  getTask(id: string): AiTask {
    return toAi(mustTask(id));
  },

  /** 文字列を渡すとクイック追加と同じく自然文として解釈する（例: "明日 15時 資料作成 #仕事 p1"） */
  addTask(input: string | (TaskFields & { title: string })): AiTask {
    let task: Task | null;
    if (typeof input === "string") {
      task = actions.quickAdd(input);
      if (!task) throw new Error("タイトルが空です");
    } else {
      if (!input.title?.trim()) throw new Error("title は必須です");
      const due = parseDue(input.due);
      task = actions.addTask({
        title: input.title,
        note: input.note,
        projectId: resolveProject(input.project) ?? null,
        priority: input.priority,
        due: due?.due ?? null,
        recurrence: due?.recurrence ?? null,
        assignee: input.assignee,
        aiStatus: input.aiStatus,
      });
    }
    say(`「${short(task.title)}」を追加`);
    return toAi(task);
  },

  updateTask(id: string, fields: TaskFields): AiTask {
    mustTask(id);
    const patch: ops.TaskPatch = {};
    if (fields.title !== undefined) patch.title = fields.title;
    if (fields.note !== undefined) patch.note = fields.note;
    if (fields.priority !== undefined) patch.priority = fields.priority;
    if (fields.assignee !== undefined) patch.assignee = fields.assignee;
    if (fields.aiStatus !== undefined) patch.aiStatus = fields.aiStatus;
    const projectId = resolveProject(fields.project);
    if (projectId !== undefined) patch.projectId = projectId;
    const due = parseDue(fields.due);
    if (due) {
      patch.due = due.due;
      if (due.recurrence || !due.due) patch.recurrence = due.recurrence;
    }
    actions.update(id, patch, "AI による変更");
    const t = mustTask(id);
    say(`「${short(t.title)}」を更新`);
    return toAi(t);
  },

  completeTask(id: string): AiTask {
    mustTask(id);
    actions.complete(id, { silent: true });
    const t = mustTask(id);
    say(t.completedAt ? `「${short(t.title)}」を完了` : `「${short(t.title)}」を次回へ`);
    return toAi(t);
  },

  uncompleteTask(id: string): AiTask {
    mustTask(id);
    actions.uncomplete(id);
    return toAi(mustTask(id));
  },

  deleteTask(id: string): { deleted: string } {
    const t = mustTask(id);
    actions.remove(id, { silent: true });
    say(`「${short(t.title)}」を削除`);
    return { deleted: id };
  },

  addComment(id: string, text: string, opts: { as?: Assignee } = {}): AiTask {
    mustTask(id);
    if (!text?.trim()) throw new Error("text は必須です");
    actions.comment(id, opts.as ?? "ai", text);
    return toAi(mustTask(id));
  },

  /** AI に依頼されたタスクに着手したことを知らせる */
  start(id: string, message?: string): AiTask {
    const t = mustTask(id);
    // 通知の「元に戻す」で一度に戻せるよう、1 回の変更にまとめる
    store.commit((d) => {
      let next = ops.updateTask(d, id, { assignee: "ai", aiStatus: "working" }, nowIso());
      if (message?.trim()) next = ops.addComment(next, id, "ai", message, nowIso()).data;
      return next;
    }, "AI が着手");
    say(`「${short(t.title)}」に着手`);
    return toAi(mustTask(id));
  },

  /** 作業結果を報告し、人の確認待ちにする */
  report(id: string, text: string): AiTask {
    const t = mustTask(id);
    if (!text?.trim()) throw new Error("報告内容は必須です");
    store.commit((d) => {
      let next = ops.addComment(d, id, "ai", text, nowIso()).data;
      next = ops.updateTask(next, id, { assignee: "ai", aiStatus: "review" }, nowIso());
      return next;
    }, "AI の報告");
    say(`「${short(t.title)}」の報告が届きました`);
    return toAi(mustTask(id));
  },

  listProjects(): { id: string; name: string; openTasks: number }[] {
    const data = store.getData();
    return data.projects.map((p) => ({
      id: p.id,
      name: p.name,
      openTasks: data.tasks.filter((t) => t.projectId === p.id && !t.completedAt).length,
    }));
  },

  addProject(name: string): { id: string; name: string } {
    if (!name?.trim()) throw new Error("name は必須です");
    const existing = ops.findProjectByName(store.getData(), name);
    if (existing) return { id: existing.id, name: existing.name };
    const id = actions.createProject(name);
    return { id, name: name.trim() };
  },

  undo(): void {
    actions.undo();
  },
};

function resolveProjectId(nameOrId: string): string | null {
  if (nameOrId === "受信箱" || nameOrId.toLowerCase() === "inbox") return null;
  const data = store.getData();
  return (
    (data.projects.find((p) => p.id === nameOrId) ?? ops.findProjectByName(data, nameOrId))?.id ??
    "__none__"
  );
}

const HELP = `chobittask AI API（window.chobittask）

個人のタスク管理アプリです。ユーザーは AI に任せたいタスクに担当「ai」を付けます。
AI に依頼されたタスクは aiStatus が queued（依頼済み）→ working（作業中）→ review（報告済み・ユーザーの確認待ち）と進みます。
完了にするのは基本的にユーザーです。AI は report で報告まで行ってください。

## AI 依頼をこなす流れ
  const tasks = await chobittask.listAiRequests()   // 未報告の AI 依頼（優先度順）
  await chobittask.start(id)                        // 着手を知らせる
  // …タスクの title・note・comments（ユーザーの追加指示）を読んで作業する…
  await chobittask.report(id, "やったことと結果")      // 報告する（確認待ちになる）

## 読む
  listTasks({ view?, project?, query?, includeCompleted? })
      view: "inbox" | "today" | "upcoming" | "ai" | "completed" | "all"（既定は未完了すべて）
  listAiRequests()
  getTask(id)
  listProjects()

## 書く
  addTask("明日 15時 資料を送る #仕事 p1 @ai")   // 文字列はクイック追加と同じ自然文
  addTask({ title, note?, project?, priority?, due?, assignee? })
  updateTask(id, { title?, note?, project?, priority?, due?, assignee?, aiStatus? })
  completeTask(id) / uncompleteTask(id) / deleteTask(id)
  addComment(id, text, { as?: "ai" | "me" })   // 既定は AI の発言として記録
  start(id, message?) / report(id, text)
  addProject(name)
  undo()                                        // 直前の操作を取り消す

## 値の形
  priority: 1（最優先）〜 4（なし）
  due: "2026-12-25" / "2026-12-25 15:00" / "明日 15時" / "毎週月曜" / null（期日なし）
  project: プロジェクト名（無ければ作成）/ null（受信箱）
  タスクはこのブラウザの localStorage に保存され、操作は画面に即座に反映されます。ユーザーは通知から取り消せます。
`;

// ---------------------------------------------------------------- WebMCP

interface ToolAnnotations {
  /** 読み取りだけで、データを変えない */
  readOnlyHint?: boolean;
  /** 取り消しにくい、影響の大きい操作。エージェントやブラウザがユーザーに確認を求める目安になる */
  consequentialHint?: boolean;
}

interface ModelContextTool {
  name: string;
  title?: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** 戻り値はブラウザが JSON 文字列にしてエージェントへ渡す */
  execute: (input: Record<string, unknown>, options?: { signal?: AbortSignal }) => Promise<unknown>;
  annotations?: ToolAnnotations;
}

interface ModelContext {
  /** Chrome 151 より前は Promise を返さない */
  registerTool: (tool: ModelContextTool) => Promise<void> | undefined;
}

const str = (description: string) => ({ type: "string", description });
const taskFieldsSchema = {
  title: str("タスク名"),
  note: str("メモ（説明・詳細な指示）"),
  project: str("プロジェクト名。無ければ作成。空文字で受信箱"),
  priority: { type: "integer", minimum: 1, maximum: 4, description: "1 が最優先、4 は優先度なし" },
  due: str(
    '期日。"2026-12-25"、"2026-12-25 15:00"、「明日 15時」「毎週月曜」など。空文字で期日なし',
  ),
  assignee: { type: "string", enum: ["me", "ai"], description: "担当。ai で AI への依頼" },
};

function tool(
  name: string,
  title: string,
  description: string,
  properties: Record<string, unknown>,
  required: string[],
  run: (a: Record<string, unknown>) => unknown,
  annotations: ToolAnnotations = {},
): ModelContextTool {
  return {
    name,
    title,
    description,
    inputSchema: { type: "object", properties, required },
    annotations,
    // 失敗は例外として投げ、ブラウザにツールの失敗として扱わせる
    execute: async (input) => run(input ?? {}) ?? { ok: true },
  };
}

const READ_ONLY: ToolAnnotations = { readOnlyHint: true };
const CONSEQUENTIAL: ToolAnnotations = { consequentialHint: true };

const s = (v: unknown) => (typeof v === "string" ? v : undefined);

function webMcpTools(): ModelContextTool[] {
  const id = { id: str("タスク ID") };
  return [
    tool(
      "chobittask_list_ai_requests",
      "AI への依頼を取得",
      "ユーザーが AI に依頼した、まだ報告していないタスクを優先度順に返す。AI 依頼をこなす時は最初にこれを呼ぶ。",
      {},
      [],
      () => api.listAiRequests(),
      READ_ONLY,
    ),
    tool(
      "chobittask_list_tasks",
      "タスクの一覧",
      "タスクの一覧を返す。view で受信箱・今日・近日予定などに絞り込める。",
      {
        view: { type: "string", enum: ["inbox", "today", "upcoming", "ai", "completed", "all"] },
        project: str("プロジェクト名"),
        query: str("タイトルとメモの検索語"),
      },
      [],
      (a) =>
        api.listTasks({
          view: s(a.view) as ListFilter["view"],
          project: s(a.project),
          query: s(a.query),
        }),
      READ_ONLY,
    ),
    tool(
      "chobittask_get_task",
      "タスクの詳細",
      "タスク 1 件の詳細とやりとりを返す。",
      id,
      ["id"],
      (a) => api.getTask(String(a.id)),
      READ_ONLY,
    ),
    tool(
      "chobittask_add_task",
      "タスクを追加",
      "タスクを追加する。text を渡すとクイック追加と同じ自然文（例: 明日 15時 資料作成 #仕事 p1 @ai）として解釈する。",
      { text: str("自然文でのタスク。title の代わりに使える"), ...taskFieldsSchema },
      [],
      (a) => {
        if (s(a.text)) return api.addTask(String(a.text));
        return api.addTask(a as unknown as TaskFields & { title: string });
      },
    ),
    tool(
      "chobittask_update_task",
      "タスクを変更",
      "タスクの属性を変更する。渡した項目だけ変わる。",
      { ...id, ...taskFieldsSchema },
      ["id"],
      (a) => {
        const { id: taskId, ...rest } = a;
        const fields = rest as TaskFields;
        if (fields.due === "") fields.due = null;
        return api.updateTask(String(taskId), fields);
      },
    ),
    tool(
      "chobittask_start_ai_task",
      "AI 依頼に着手",
      "AI に依頼されたタスクに着手したことを知らせる（作業中にする）。",
      { ...id, message: str("任意のひとこと") },
      ["id"],
      (a) => api.start(String(a.id), s(a.message)),
    ),
    tool(
      "chobittask_report_ai_task",
      "AI 依頼を報告",
      "AI に依頼されたタスクの作業結果を報告し、ユーザーの確認待ちにする。",
      { ...id, text: str("やったことと結果") },
      ["id", "text"],
      (a) => api.report(String(a.id), String(a.text)),
    ),
    tool(
      "chobittask_add_comment",
      "コメントを残す",
      "タスクにコメントを残す（AI の発言として記録）。",
      { ...id, text: str("コメント") },
      ["id", "text"],
      (a) => api.addComment(String(a.id), String(a.text)),
    ),
    tool(
      "chobittask_complete_task",
      "タスクを完了",
      "タスクを完了にする。繰り返しタスクは次回の期日へ進む。",
      id,
      ["id"],
      (a) => api.completeTask(String(a.id)),
      CONSEQUENTIAL,
    ),
    tool(
      "chobittask_delete_task",
      "タスクを削除",
      "タスクを削除する。ユーザーは取り消せる。",
      id,
      ["id"],
      (a) => api.deleteTask(String(a.id)),
      CONSEQUENTIAL,
    ),
    tool(
      "chobittask_list_projects",
      "プロジェクトの一覧",
      "プロジェクトの一覧を返す。",
      {},
      [],
      () => api.listProjects(),
      READ_ONLY,
    ),
  ];
}

/** WebMCP の入口。Chrome 150 より前の試験実装は navigator に置いていた */
export function getModelContext(): ModelContext | undefined {
  type WithMc = { modelContext?: ModelContext };
  return (
    (document as Document & WithMc).modelContext ?? (navigator as Navigator & WithMc).modelContext
  );
}

export function installAiBridge() {
  (window as unknown as { chobittask: typeof api }).chobittask = api;
  const mc = getModelContext();
  if (!mc?.registerTool) return;
  // 1 つの登録に失敗しても、残りのツールは使えるようにする
  for (const t of webMcpTools()) {
    try {
      Promise.resolve(mc.registerTool(t)).catch((e) =>
        console.warn(`WebMCP へのツール登録に失敗しました: ${t.name}`, e),
      );
    } catch (e) {
      console.warn(`WebMCP へのツール登録に失敗しました: ${t.name}`, e);
    }
  }
}
