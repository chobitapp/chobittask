import { useEffect, useState, useSyncExternalStore } from "react";
import { store } from "./lib/app";
import { todayStr } from "./lib/date";
import type { AppData, ViewId } from "./lib/types";

export function useData(): AppData {
  return useSyncExternalStore(store.subscribe, store.getData);
}

/** 日付が変わったら再描画する。タブを開きっぱなしにして翌朝戻ってきた時に「今日」がずれないため */
export function useToday(): string {
  const [today, setToday] = useState(todayStr);
  useEffect(() => {
    const check = () => setToday(todayStr());
    const id = setInterval(check, 60_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
  return today;
}

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = matchMedia(query);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => matchMedia(query).matches,
  );
}

export function viewToHash(v: ViewId): string {
  switch (v.kind) {
    case "all":
      return v.includeCompleted ? "#/all/completed" : "#/all";
    case "project":
      return `#/project/${v.projectId}`;
    case "search":
      return `#/search/${encodeURIComponent(v.query)}`;
    default:
      return `#/${v.kind}`;
  }
}

export function hashToView(hash: string): ViewId {
  const [, kind, arg] = hash.replace(/^#/, "").split("/");
  switch (kind) {
    case "all":
      return arg === "completed" ? { kind, includeCompleted: true } : { kind };
    case "inbox":
    case "today":
    case "upcoming":
    case "ai":
    case "completed":
      return { kind };
    case "project":
      return arg ? { kind: "project", projectId: arg } : { kind: "today" };
    case "search":
      return { kind: "search", query: decodeURIComponent(arg ?? "") };
    default:
      return { kind: "today" };
  }
}

/** 表示中の画面を URL の hash と同期する。ブラウザの戻る操作で前の画面に戻れるようにするため */
export function useView(): [ViewId, (v: ViewId, opts?: { replace?: boolean }) => void] {
  const [view, setViewState] = useState<ViewId>(() => hashToView(location.hash));
  useEffect(() => {
    const onHash = () => setViewState(hashToView(location.hash));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const setView = (v: ViewId, opts?: { replace?: boolean }) => {
    const hash = viewToHash(v);
    if (opts?.replace) history.replaceState(null, "", hash);
    else if (location.hash !== hash) history.pushState(null, "", hash);
    setViewState(v);
  };
  return [view, setView];
}
