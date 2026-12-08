/**
 * 端末ごとの表示設定。タスクのデータとは別に localStorage に置く。
 * 書き出す JSON や AI 向け API に混ぜないため、AppData には入れない。
 */
import { useSyncExternalStore } from "react";

export type FontSize = "small" | "medium" | "large";

export const FONT_SIZES: { value: FontSize; label: string }[] = [
  { value: "small", label: "小" },
  { value: "medium", label: "中" },
  { value: "large", label: "大" },
];

const FONT_SIZE_KEY = "chobittask:fontSize";
const DEFAULT_FONT_SIZE: FontSize = "medium";

function isFontSize(v: unknown): v is FontSize {
  return v === "small" || v === "medium" || v === "large";
}

export function getFontSize(): FontSize {
  try {
    const v = localStorage.getItem(FONT_SIZE_KEY);
    return isFontSize(v) ? v : DEFAULT_FONT_SIZE;
  } catch {
    return DEFAULT_FONT_SIZE;
  }
}

const listeners = new Set<() => void>();

/** 文字の大きさは styles.css が html の data-font-size を見て切り替える */
function apply(size: FontSize) {
  document.documentElement.dataset.fontSize = size;
  for (const l of listeners) l();
}

export function setFontSize(size: FontSize) {
  localStorage.setItem(FONT_SIZE_KEY, size);
  apply(size);
}

/** 描画前に呼ぶ。保存済みの大きさで最初から描き、切り替わって見えるのを防ぐため */
export function installPrefs() {
  apply(getFontSize());
  // 別のタブで変えた時も揃える
  window.addEventListener("storage", (e) => {
    if (e.key === FONT_SIZE_KEY) apply(getFontSize());
  });
}

export function useFontSize(): FontSize {
  return useSyncExternalStore((cb) => {
    listeners.add(cb);
    return () => listeners.delete(cb);
  }, getFontSize);
}
