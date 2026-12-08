/**
 * 完了の動きを見せている途中のタスク。
 * 一覧の行・キーボード・詳細のどこから完了にしても、行が同じ動きで消えるよう 1 か所で持つ。
 * 行の class を DOM で直接書き換えると、再描画で React に戻されて動きが途切れるため、状態として持つ。
 */
import { useSyncExternalStore } from "react";
import { actions } from "./app";

/** チェックが付き、取り消し線が引かれ、行が消えるまでの長さ。styles.css の leave と合わせる */
export const LEAVE_MS = 520;

let leaving = new Set<string>();
const listeners = new Set<() => void>();

const emit = () => {
  for (const l of listeners) l();
};

export function completeWithMotion(id: string) {
  if (leaving.has(id)) return;
  const row = document.querySelector(`[data-task-id="${CSS.escape(id)}"]`);
  leaving = new Set(leaving).add(id);
  emit();
  setTimeout(
    () => {
      actions.complete(id);
      leaving = new Set(leaving);
      leaving.delete(id);
      emit();
    },
    row ? LEAVE_MS : 0,
  );
}

export function useLeaving(id: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => leaving.has(id),
  );
}
