import { todayStr } from "./date";
import type { StorageAdapter } from "./storage";
import type { AppData } from "./types";

export interface UndoEntry {
  id: number;
  label: string;
  before: AppData;
  after: AppData;
}

/**
 * after で変わったタスクとプロジェクトだけを before の状態に戻す。
 * 取り消し対象の操作より後に行った別の編集（タイトルの書き換えなど）を巻き戻さないため、全体を差し替えない。
 */
function revert<T extends { id: string }>(current: T[], before: T[], after: T[]): T[] {
  const beforeMap = new Map(before.map((x) => [x.id, x]));
  const afterMap = new Map(after.map((x) => [x.id, x]));
  const changed = new Set<string>();
  for (const x of after) if (beforeMap.get(x.id) !== x) changed.add(x.id);
  for (const x of before) if (!afterMap.has(x.id)) changed.add(x.id);
  const result = current.filter((x) => !changed.has(x.id));
  for (const id of changed) {
    const b = beforeMap.get(id);
    if (b) result.push(b);
  }
  return result;
}

type Listener = () => void;

const UNDO_LIMIT = 50;

/**
 * アプリのデータを 1 か所で持ち、変更を保存・通知する。
 * データは小さいので、取り消し用に変更前後の AppData をそのまま積んでいる。
 */
export class Store {
  private data: AppData;
  private listeners = new Set<Listener>();
  private undoStack: UndoEntry[] = [];
  private undoSeq = 0;

  constructor(private storage: StorageAdapter) {
    this.data = storage.load();
    storage.subscribe((d) => {
      this.data = d;
      this.emit();
    });
  }

  getData = (): AppData => this.data;

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  /** 変更を適用する。label を渡すと取り消せる操作として記録する */
  commit(fn: (d: AppData) => AppData, label?: string): AppData {
    const before = this.data;
    const after = fn(before);
    if (after === before) return after;
    if (label) {
      this.undoStack.push({ id: ++this.undoSeq, label, before, after });
      if (this.undoStack.length > UNDO_LIMIT) this.undoStack.shift();
    }
    this.data = after;
    this.storage.save(after);
    this.emit();
    return after;
  }

  replaceAll(data: AppData, label: string) {
    this.commit(() => data, label);
  }

  clearUndo() {
    this.undoStack = [];
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  /** 直前に記録した取り消し単位の ID。通知の「元に戻す」をその操作に結び付けるために使う */
  lastUndoId(): number | undefined {
    return this.undoStack.at(-1)?.id;
  }

  /** id を渡すとその操作を、省略すると直前の操作を取り消す */
  undo(id?: number): UndoEntry | null {
    const index =
      id === undefined ? this.undoStack.length - 1 : this.undoStack.findIndex((e) => e.id === id);
    if (index < 0) return null;
    const [entry] = this.undoStack.splice(index, 1);
    if (!entry) return null;
    const { before, after } = entry;
    this.data = {
      ...this.data,
      tasks: revert(this.data.tasks, before.tasks, after.tasks),
      projects: revert(this.data.projects, before.projects, after.projects),
    };
    this.storage.save(this.data);
    this.emit();
    return entry;
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }
}

export const nowIso = () => new Date().toISOString();
export const today = () => todayStr();
