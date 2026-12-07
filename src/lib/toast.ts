export interface Toast {
  id: number;
  message: string;
  /** 取り消しボタンを出す時の、取り消す操作の ID */
  undoId?: number;
}

type Listener = (toasts: Toast[]) => void;

let toasts: Toast[] = [];
let seq = 0;
const listeners = new Set<Listener>();
const timers = new Map<number, ReturnType<typeof setTimeout>>();

const emit = () => {
  for (const fn of listeners) fn(toasts);
};

export function showToast(message: string, opts: { undoId?: number; duration?: number } = {}) {
  const id = ++seq;
  // 連続で完了した時に通知が積み上がらないよう、同時に出すのは最新の 3 件まで
  toasts = [...toasts.slice(-2), { id, message, undoId: opts.undoId }];
  emit();
  timers.set(
    id,
    setTimeout(() => dismissToast(id), opts.duration ?? 5000),
  );
}

export function dismissToast(id: number) {
  clearTimeout(timers.get(id));
  timers.delete(id);
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

export function subscribeToasts(fn: Listener): () => void {
  listeners.add(fn);
  fn(toasts);
  return () => listeners.delete(fn);
}
