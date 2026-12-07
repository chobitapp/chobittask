/**
 * UI と AI 向け API が共通で使う操作。保存・取り消し記録・通知をまとめて行う。
 */
import { formatDue, todayStr } from "./date";
import * as ops from "./ops";
import { localStorageAdapter } from "./storage";
import { nowIso, Store } from "./store";
import { showToast } from "./toast";
import type { AppData, Assignee, Task } from "./types";

export const store = new Store(localStorageAdapter);

const truncate = (s: string, n = 24) => (s.length > n ? `${s.slice(0, n)}…` : s);

export const actions = {
  quickAdd(text: string, defaults?: ops.QuickAddDefaults): Task | null {
    let task: Task | null = null;
    store.commit((d) => {
      const r = ops.quickAdd(d, text, nowIso(), todayStr(), defaults);
      task = r.task;
      return r.data;
    }, "追加");
    return task;
  },

  addTask(input: ops.TaskInput): Task {
    let task: Task | undefined;
    store.commit((d) => {
      const r = ops.createTask(d, input, nowIso());
      task = r.task;
      return r.data;
    }, "追加");
    return task as unknown as Task;
  },

  update(id: string, patch: ops.TaskPatch, label = "変更") {
    store.commit((d) => ops.updateTask(d, id, patch, nowIso()), label);
  },

  complete(id: string, opts: { silent?: boolean } = {}) {
    const task = store.getData().tasks.find((t) => t.id === id);
    if (!task) return;
    let nextDate: string | null = null;
    store.commit((d) => {
      const r = ops.completeTask(d, id, nowIso(), todayStr());
      nextDate = r.nextDate;
      return r.data;
    }, "完了");
    if (opts.silent) return;
    if (nextDate) {
      showToast(`次回は${formatDue(nextDate, todayStr())}`, { undoId: store.lastUndoId() });
    } else {
      showToast(`「${truncate(task.title)}」を完了`, { undoId: store.lastUndoId() });
    }
    navigator.vibrate?.(10);
  },

  uncomplete(id: string) {
    store.commit((d) => ops.uncompleteTask(d, id, nowIso()), "未完了に戻す");
  },

  remove(id: string, opts: { silent?: boolean } = {}) {
    const task = store.getData().tasks.find((t) => t.id === id);
    if (!task) return;
    store.commit((d) => ops.deleteTask(d, id), "削除");
    if (!opts.silent)
      showToast(`「${truncate(task.title)}」を削除`, { undoId: store.lastUndoId() });
  },

  comment(id: string, author: Assignee, text: string) {
    let comment = null as ReturnType<typeof ops.addComment>["comment"];
    store.commit((d) => {
      const r = ops.addComment(d, id, author, text, nowIso());
      comment = r.comment;
      return r.data;
    }, "コメント");
    return comment;
  },

  deleteComment(taskId: string, commentId: string) {
    store.commit((d) => ops.deleteComment(d, taskId, commentId), "コメント削除");
  },

  /** 別の見出しへドラッグした時。属性の変更と並べ替えを 1 回の取り消し単位にまとめる */
  moveTo(id: string, patch: ops.TaskPatch, orderedIds: string[]) {
    store.commit(
      (d) => ops.reorderTasks(ops.updateTask(d, id, patch, nowIso()), orderedIds),
      "移動",
    );
  },

  /** 期限切れをまとめて別の日に移す。時刻は元のまま残す */
  reschedule(ids: string[], date: string) {
    store.commit((d) => {
      let next = d;
      for (const id of ids) {
        const t = next.tasks.find((x) => x.id === id);
        next = ops.updateTask(next, id, { due: { ...t?.due, date } }, nowIso());
      }
      return next;
    }, "日付の変更");
    showToast(`${ids.length}件を移動しました`, { undoId: store.lastUndoId() });
  },

  reorder(ids: string[]) {
    store.commit((d) => ops.reorderTasks(d, ids), "並べ替え");
  },

  createProject(name: string) {
    let id = "";
    store.commit((d) => {
      const r = ops.createProject(d, name, nowIso());
      id = r.project.id;
      return r.data;
    }, "プロジェクト追加");
    return id;
  },

  renameProject(id: string, name: string) {
    store.commit((d) => ops.updateProject(d, id, { name }), "プロジェクト名変更");
  },

  setProjectColor(id: string, color: string) {
    store.commit((d) => ops.updateProject(d, id, { color }), "色の変更");
  },

  deleteProject(id: string) {
    const p = store.getData().projects.find((x) => x.id === id);
    store.commit((d) => ops.deleteProject(d, id), "プロジェクト削除");
    if (p) showToast(`プロジェクト「${truncate(p.name)}」を削除`, { undoId: store.lastUndoId() });
  },

  importData(data: AppData) {
    store.replaceAll(data, "読み込み");
    showToast("データを読み込みました", { undoId: store.lastUndoId() });
  },

  undo(id?: number) {
    const entry = store.undo(id);
    if (entry) showToast(`「${entry.label}」を取り消しました`);
  },
};
