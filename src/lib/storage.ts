import { emptyData } from "./ops";
import type { AppData } from "./types";

/**
 * 保存先の差し替え口。初期版はブラウザの localStorage のみ。
 * Google ログインを実装する時は、D1 と同期する実装をここに足して store に渡す。
 */
export interface StorageAdapter {
  load(): AppData;
  save(data: AppData): void;
  /** 別のタブなど外部で変更された時に呼ばれる */
  subscribe(onExternalChange: (data: AppData) => void): () => void;
}

const KEY = "chobittask:data";

function migrate(raw: unknown): AppData {
  if (!raw || typeof raw !== "object") return emptyData();
  const d = raw as Partial<AppData>;
  if (d.version !== 1 || !Array.isArray(d.tasks) || !Array.isArray(d.projects)) return emptyData();
  return d as AppData;
}

export function parseData(json: string): AppData {
  return migrate(JSON.parse(json));
}

export const localStorageAdapter: StorageAdapter = {
  load() {
    try {
      const json = localStorage.getItem(KEY);
      return json ? parseData(json) : emptyData();
    } catch {
      return emptyData();
    }
  },
  save(data) {
    localStorage.setItem(KEY, JSON.stringify(data));
  },
  subscribe(onExternalChange) {
    const handler = (e: StorageEvent) => {
      if (e.key === KEY && e.newValue) onExternalChange(parseData(e.newValue));
    };
    window.addEventListener("storage", handler);
    return () => window.removeEventListener("storage", handler);
  },
};

/** テストやサーバー側で使う、メモリ上だけの保存先 */
export function memoryAdapter(initial: AppData = emptyData()): StorageAdapter {
  let data = initial;
  return {
    load: () => data,
    save: (d) => {
      data = d;
    },
    subscribe: () => () => {},
  };
}
