import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { HelpDialog, Modal, SettingsDialog, Toasts } from "./components/Dialogs";
import { DuePicker } from "./components/DuePicker";
import { Icon } from "./components/Icon";
import { FlipGroup, Presence } from "./components/Motion";
import { QuickAdd } from "./components/QuickAdd";
import { Sidebar } from "./components/Sidebar";
import { DetailPanel } from "./components/TaskDetail";
import { TaskList } from "./components/TaskList";
import { useData, useMediaQuery, useToday, useView } from "./hooks";
import { actions } from "./lib/app";
import { addDays, formatDayHeading } from "./lib/date";
import { completeWithMotion } from "./lib/leaving";
import { PROJECT_COLORS, type QuickAddDefaults, sectionsForView } from "./lib/ops";
import type { Priority, ViewId } from "./lib/types";

const SIDEBAR_KEY = "chobittask:sidebar";

const isTyping = (el: EventTarget | null) => {
  const t = el as HTMLElement | null;
  return (
    !!t &&
    (t.tagName === "INPUT" ||
      t.tagName === "TEXTAREA" ||
      t.tagName === "SELECT" ||
      t.isContentEditable)
  );
};

function viewTitle(view: ViewId, projectName?: string) {
  switch (view.kind) {
    case "all":
      return "全タスク";
    case "inbox":
      return "受信箱";
    case "today":
      return "今日";
    case "upcoming":
      return "近日予定";
    case "ai":
      return "AI に依頼";
    case "completed":
      return "完了済み";
    case "search":
      return "検索";
    case "project":
      return projectName ?? "プロジェクト";
  }
}

const EMPTY: Record<ViewId["kind"], [string, string, string]> = {
  all: ["✓", "未完了のタスクはありません", "新しいタスクは q キーで追加できます"],
  inbox: ["✓", "受信箱は空です", "思いついたことは q キーですぐ追加できます"],
  today: [
    "☀",
    "今日のタスクはすべて片付きました",
    "いい一日を。明日の予定は「近日予定」で確認できます",
  ],
  upcoming: ["", "", ""],
  ai: ["✦", "AI への依頼はありません", "タスクに @ai を付けると AI に任せられます"],
  completed: ["✓", "完了したタスクはまだありません", "完了したタスクはここに残ります"],
  search: ["⌕", "見つかりませんでした", "タイトル・メモ・やりとりから探します"],
  project: ["✓", "タスクはありません", "このプロジェクトにタスクを追加しましょう"],
};

export function App() {
  const data = useData();
  const today = useToday();
  const [view, setView] = useView();
  const mobile = useMediaQuery("(max-width: 760px)");
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(SIDEBAR_KEY) === "1");
  const [mobileNav, setMobileNav] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [quickOpen, setQuickOpen] = useState(false);
  const [addingKey, setAddingKey] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"help" | "settings" | null>(null);
  const [pickerFor, setPickerFor] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const gPending = useRef(0);

  const sidebarCollapsed = mobile ? !mobileNav : collapsed;
  const project =
    view.kind === "project" ? data.projects.find((p) => p.id === view.projectId) : undefined;

  // 削除されたプロジェクトを開いていたら今日に戻す
  useEffect(() => {
    if (view.kind === "project" && !project) setView({ kind: "today" }, { replace: true });
  }, [view, project, setView]);

  // 画面を切り替えたら一覧の先頭から見せる。検索語の入力では変えない
  const viewKey = view.kind === "project" ? `project:${view.projectId}` : view.kind;
  // biome-ignore lint/correctness/useExhaustiveDependencies: 画面が切り替わった時だけ戻すため viewKey の変化を見る
  useLayoutEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [viewKey]);

  const sections = useMemo(() => sectionsForView(data, view, today), [data, view, today]);
  const visible = useMemo(() => sections.flatMap((s) => s.tasks), [sections]);
  const visibleIds = useMemo(() => visible.map((t) => t.id), [visible]);
  const openTask = openId ? data.tasks.find((t) => t.id === openId) : undefined;

  const defaults: QuickAddDefaults = useMemo(() => {
    switch (view.kind) {
      case "today":
      case "upcoming":
        return { due: { date: today } };
      case "project":
        return { projectId: view.projectId };
      case "ai":
        return { assignee: "ai" };
      default:
        return {};
    }
  }, [view, today]);

  const navigate = useCallback(
    (v: ViewId) => {
      setView(v);
      setSelectedId(null);
      setAddingKey(null);
      setMobileNav(false);
    },
    [setView],
  );

  const toggleSidebar = () => {
    if (mobile) return setMobileNav((x) => !x);
    setCollapsed((c) => {
      localStorage.setItem(SIDEBAR_KEY, c ? "0" : "1");
      return !c;
    });
  };

  const step = useCallback(
    (dir: 1 | -1, fromId?: string | null) => {
      if (!visible.length) return null;
      const cur = visible.findIndex((t) => t.id === (fromId ?? selectedId));
      const next =
        cur < 0
          ? dir === 1
            ? 0
            : visible.length - 1
          : Math.min(Math.max(cur + dir, 0), visible.length - 1);
      return visible[next]?.id ?? null;
    },
    [visible, selectedId],
  );

  // 完了・削除で選択中のタスクが一覧から消えたら、同じ位置のタスクを選び直す
  const lastIndex = useRef(0);
  useEffect(() => {
    const idx = visible.findIndex((t) => t.id === selectedId);
    if (idx >= 0) lastIndex.current = idx;
    else if (selectedId)
      setSelectedId(visible[Math.min(lastIndex.current, visible.length - 1)]?.id ?? null);
  }, [visible, selectedId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z" && !e.shiftKey && !isTyping(e.target)) {
        e.preventDefault();
        actions.undo();
        return;
      }
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        navigate({ kind: "search", query: view.kind === "search" ? view.query : "" });
        requestAnimationFrame(() => searchRef.current?.focus());
        return;
      }
      if (e.key === "Escape") {
        if (pickerFor || quickOpen || dialog) return;
        if (isTyping(e.target)) {
          (e.target as HTMLElement).blur();
          return;
        }
        if (openId) setOpenId(null);
        else if (selectedId) setSelectedId(null);
        else if (mobileNav) setMobileNav(false);
        return;
      }
      if (isTyping(e.target) || mod || quickOpen || dialog || pickerFor) return;

      const sel = selectedId ? data.tasks.find((t) => t.id === selectedId) : undefined;

      if (gPending.current && Date.now() - gPending.current < 1200) {
        gPending.current = 0;
        const map: Record<string, ViewId> = {
          i: { kind: "inbox" },
          t: { kind: "today" },
          u: { kind: "upcoming" },
          l: { kind: "all" },
          a: { kind: "ai" },
          c: { kind: "completed" },
        };
        const v = map[e.key];
        if (v) {
          e.preventDefault();
          navigate(v);
        }
        return;
      }

      if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown") && sel && !sel.completedAt) {
        e.preventDefault();
        const section = sections.find((s) => s.tasks.some((t) => t.id === sel.id));
        if (!section) return;
        const ids = section.tasks.map((t) => t.id);
        const i = ids.indexOf(sel.id);
        const j = i + (e.key === "ArrowUp" ? -1 : 1);
        if (j < 0 || j >= ids.length) return;
        [ids[i], ids[j]] = [ids[j] as string, ids[i] as string];
        actions.reorder(ids);
        return;
      }

      switch (e.key) {
        case "q":
        case "a":
          e.preventDefault();
          setQuickOpen(true);
          return;
        case "/":
          e.preventDefault();
          navigate({ kind: "search", query: "" });
          requestAnimationFrame(() => searchRef.current?.focus());
          return;
        case "?":
          setDialog("help");
          return;
        case "[":
          toggleSidebar();
          return;
        case "g":
          gPending.current = Date.now();
          return;
        case "j":
        case "ArrowDown": {
          e.preventDefault();
          const id = step(1);
          setSelectedId(id);
          if (openId && id) setOpenId(id);
          return;
        }
        case "k":
        case "ArrowUp": {
          e.preventDefault();
          const id = step(-1);
          setSelectedId(id);
          if (openId && id) setOpenId(id);
          return;
        }
        case "z":
          actions.undo();
          return;
      }

      if (!sel) return;
      switch (e.key) {
        case "Enter":
        case "o":
          e.preventDefault();
          setOpenId(sel.id);
          return;
        case "e": {
          if (sel.completedAt) return actions.uncomplete(sel.id);
          completeWithMotion(sel.id);
          return;
        }
        case "1":
        case "2":
        case "3":
        case "4":
          actions.update(sel.id, { priority: Number(e.key) as Priority }, "優先度の変更");
          return;
        case "t":
          actions.update(sel.id, { due: { ...sel.due, date: today } }, "期日の変更");
          return;
        case "m":
          actions.update(sel.id, { due: { ...sel.due, date: addDays(today, 1) } }, "期日の変更");
          return;
        case "s":
          e.preventDefault();
          setPickerFor(sel.id);
          return;
        case "i":
          actions.update(sel.id, { assignee: sel.assignee === "ai" ? "me" : "ai" }, "担当の変更");
          return;
        case "Delete":
        case "Backspace":
          actions.remove(sel.id);
          if (openId === sel.id) setOpenId(null);
          return;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const pickerTask = pickerFor ? data.tasks.find((t) => t.id === pickerFor) : undefined;
  const empty = sections.every((s) => s.tasks.length === 0) && view.kind !== "upcoming";
  const [art, emptyTitle, emptyText] = EMPTY[view.kind];

  const subtitle =
    view.kind === "today"
      ? formatDayHeading(today, today).replace("・今日", "")
      : view.kind === "ai"
        ? "AI に任せたタスクの進み具合"
        : view.kind === "completed"
          ? `${sections[0]?.tasks.length ?? 0} 件`
          : "";

  return (
    <div className="app">
      <Sidebar
        data={data}
        view={view}
        today={today}
        collapsed={sidebarCollapsed}
        onNavigate={navigate}
        onClose={toggleSidebar}
        onSearch={() => {
          navigate({ kind: "search", query: "" });
          requestAnimationFrame(() => searchRef.current?.focus());
        }}
        onSettings={() => setDialog("settings")}
        onHelp={() => setDialog("help")}
      />
      <Presence show={mobile && mobileNav} ms={200}>
        <div className="backdrop" onClick={() => setMobileNav(false)} aria-hidden="true" />
      </Presence>

      <main className="main">
        <div className="topbar">
          <Presence show={sidebarCollapsed}>
            <button
              type="button"
              className="icon-btn menu-btn"
              aria-label="メニューを開く"
              title="メニュー ([)"
              onClick={toggleSidebar}
            >
              <Icon name="menu" />
            </button>
          </Presence>
          <span className="topbar-spacer" />
          <button
            type="button"
            className="icon-btn add-btn"
            aria-label="タスクを追加"
            title="タスクを追加 (q)"
            onClick={() => setQuickOpen(true)}
          >
            <Icon name="plus" />
          </button>
        </div>
        <div
          ref={scrollRef}
          className="main-scroll"
          onClick={(e) => {
            if (
              e.target !== e.currentTarget &&
              !(e.target as HTMLElement).classList.contains("content")
            )
              return;
            setSelectedId(null);
            setOpenId(null);
          }}
        >
          {/* 画面の切り替えでは上から順に出し、同じ画面の中の変化では各行を新しい位置へ滑らせる */}
          <FlipGroup
            className="content"
            flipKey={viewKey}
            staggerOnMount
            flashSelector={view.kind === "search" ? undefined : ".task"}
          >
            <header className="view-header" data-flip="header">
              {view.kind === "project" && project ? (
                <>
                  <button
                    type="button"
                    className="icon-btn"
                    title="色を変える"
                    aria-label="プロジェクトの色を変える"
                    onClick={() => {
                      const i = PROJECT_COLORS.indexOf(project.color);
                      actions.setProjectColor(
                        project.id,
                        PROJECT_COLORS[(i + 1) % PROJECT_COLORS.length] ?? "#8d8d8d",
                      );
                    }}
                  >
                    <span
                      className="dot"
                      style={{ background: project.color, width: 14, height: 14 }}
                    />
                  </button>
                  <h1
                    key={project.id}
                    className="view-title"
                    contentEditable
                    suppressContentEditableWarning
                    spellCheck={false}
                    onBlur={(e) => {
                      const name = e.currentTarget.textContent?.trim();
                      if (name && name !== project.name) actions.renameProject(project.id, name);
                      else e.currentTarget.textContent = project.name;
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        e.currentTarget.blur();
                      }
                    }}
                  >
                    {project.name}
                  </h1>
                  <span className="topbar-spacer" />
                  <button
                    type="button"
                    className="icon-btn"
                    title="プロジェクトを削除"
                    aria-label="プロジェクトを削除"
                    onClick={() => {
                      const n = data.tasks.filter((t) => t.projectId === project.id).length;
                      if (
                        n === 0 ||
                        confirm(`「${project.name}」と中のタスク ${n} 件を削除しますか？`)
                      ) {
                        actions.deleteProject(project.id);
                      }
                    }}
                  >
                    <Icon name="trash" />
                  </button>
                </>
              ) : (
                <>
                  <h1 className="view-title">{viewTitle(view)}</h1>
                  {view.kind === "all" && (
                    <label className="view-sub completed-toggle">
                      <input
                        type="checkbox"
                        checked={!!view.includeCompleted}
                        onChange={(e) =>
                          setView(
                            { kind: "all", includeCompleted: e.target.checked },
                            { replace: true },
                          )
                        }
                      />
                      完了済みも表示
                    </label>
                  )}
                  {subtitle && <span className="view-sub">{subtitle}</span>}
                </>
              )}
            </header>
            {view.kind === "search" && (
              <div
                className="qa"
                data-flip="search"
                style={{ display: "flex", alignItems: "center", padding: "4px 12px", gap: 8 }}
              >
                <Icon name="search" className="prio-4" />
                <input
                  ref={searchRef}
                  className="qa-input"
                  placeholder="タスクを検索"
                  value={view.query}
                  onChange={(e) =>
                    setView({ kind: "search", query: e.target.value }, { replace: true })
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === "ArrowDown") {
                      e.preventDefault();
                      e.currentTarget.blur();
                      setSelectedId(visible[0]?.id ?? null);
                    }
                  }}
                />
              </div>
            )}

            <TaskList
              data={data}
              view={view}
              sections={sections}
              today={today}
              selectedId={selectedId}
              openId={openId}
              onSelect={setSelectedId}
              onOpen={setOpenId}
              defaults={defaults}
              addingKey={addingKey}
              setAddingKey={setAddingKey}
            />

            {empty && !(view.kind === "search" && !view.query) && (
              <div className="empty" data-flip="empty">
                <div className="empty-art">{art}</div>
                <h3>{emptyTitle}</h3>
                <p>{emptyText}</p>
              </div>
            )}
          </FlipGroup>
        </div>
      </main>

      <DetailPanel
        task={openTask}
        data={data}
        mobile={mobile}
        order={visibleIds}
        onClose={() => setOpenId(null)}
        onStep={(dir) => {
          const id = step(dir, openId);
          if (id) {
            setOpenId(id);
            setSelectedId(id);
          }
        }}
      />

      <button
        type="button"
        className="fab"
        aria-label="タスクを追加"
        onClick={() => setQuickOpen(true)}
      >
        <Icon name="plus" size={26} />
      </button>

      <Modal open={quickOpen} onClose={() => setQuickOpen(false)} label="タスクを追加">
        <QuickAdd defaults={defaults} onClose={() => setQuickOpen(false)} announce />
      </Modal>
      <HelpDialog open={dialog === "help"} onClose={() => setDialog(null)} />
      <SettingsDialog open={dialog === "settings"} onClose={() => setDialog(null)} />
      {pickerTask && (
        <DuePicker
          due={pickerTask.due}
          recurrence={pickerTask.recurrence}
          anchor={document.querySelector(`[data-task-id="${pickerTask.id}"]`)}
          onChange={(due, recurrence) =>
            actions.update(pickerTask.id, { due, recurrence }, "期日の変更")
          }
          onClose={() => setPickerFor(null)}
        />
      )}
      <Toasts />
    </div>
  );
}
