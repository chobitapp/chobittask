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
      showToast(`次回は${formatDue(nextDate, todayStr())}`, { undo: true });
    } else {
      showToast(`「${truncate(task.title)}」を完了`, { undo: true });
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
    if (!opts.silent) showToast(`「${truncate(task.title)}」を削除`, { undo: true });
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
    if (p) showToast(`プロジェクト「${truncate(p.name)}」を削除`, { undo: true });
  },

  importData(data: AppData) {
    store.replaceAll(data, "読み込み");
    showToast("データを読み込みました", { undo: true });
  },

  undo() {
    const entry = store.undo();
    if (entry) showToast(`「${entry.label}」を取り消しました`);
  },
};
