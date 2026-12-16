import { useState } from "react";
import { actions } from "../lib/app";
import { countForView } from "../lib/ops";
import type { AppData, ViewId } from "../lib/types";
import { Icon, type IconName } from "./Icon";
import { Count, FlipGroup, SlidingThumb } from "./Motion";
import { isComposing } from "./QuickAdd";

interface Props {
  data: AppData;
  view: ViewId;
  today: string;
  onNavigate: (v: ViewId) => void;
  onClose: () => void;
  onSearch: () => void;
  onSettings: () => void;
  onHelp: () => void;
  collapsed: boolean;
}

const NAV: { view: ViewId; label: string; icon: IconName; cls: string; key: string }[] = [
  { view: { kind: "inbox" }, label: "受信箱", icon: "inbox", cls: "ico-inbox", key: "g i" },
  { view: { kind: "today" }, label: "今日", icon: "today", cls: "ico-today", key: "g t" },
  {
    view: { kind: "upcoming" },
    label: "近日予定",
    icon: "upcoming",
    cls: "ico-upcoming",
    key: "g u",
  },
  { view: { kind: "all" }, label: "全タスク", icon: "all", cls: "ico-all", key: "g l" },
  { view: { kind: "ai" }, label: "AI に依頼", icon: "ai", cls: "ico-ai", key: "g a" },
  { view: { kind: "completed" }, label: "完了済み", icon: "done", cls: "ico-done", key: "g c" },
];

export function Sidebar({
  data,
  view,
  today,
  onNavigate,
  onClose,
  onSearch,
  onSettings,
  onHelp,
  collapsed,
}: Props) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");

  const isActive = (v: ViewId) =>
    v.kind === view.kind &&
    (v.kind !== "project" || (view.kind === "project" && v.projectId === view.projectId));

  const aiReview = data.tasks.filter((t) => !t.completedAt && t.aiStatus === "review").length;

  const submitProject = () => {
    const n = name.trim();
    if (n) {
      const id = actions.createProject(n);
      onNavigate({ kind: "project", projectId: id });
    }
    setName("");
    setAdding(false);
  };

  return (
    <FlipGroup as="nav" className={`sidebar ${collapsed ? "collapsed" : ""}`} aria-label="メニュー">
      {/* 開いている画面の項目の下へ、ハイライトを滑らせて移す */}
      <SlidingThumb selector=".nav-item.active" className="nav-thumb" />
      <div className="brand">
        {/* chobitmail・chobitfile と同じ形のロゴ。製品名の部分だけが製品ごとに変わる */}
        <div className="brand-logo" role="img" aria-label="chobittask">
          <img src="/bit.png" alt="" width={22} height={22} className="brand-logo__icon" />
          <span className="brand-logo__wordmark" aria-hidden="true">
            <span className="brand-logo__chobit">chobit</span>
            <span className="brand-logo__product">task</span>
          </span>
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label="メニューを閉じる"
          title="メニューを閉じる"
          onClick={onClose}
        >
          <Icon name="menu" size={18} />
        </button>
      </div>
      <button type="button" className="nav-item" onClick={onSearch}>
        <Icon name="search" size={18} className="prio-4" />
        <span className="nav-label">検索</span>
        <span className="count">
          <kbd>/</kbd>
        </span>
      </button>
      {NAV.map((n) => {
        const count = countForView(data, n.view, today);
        const alert = n.view.kind === "ai" && aiReview > 0;
        return (
          <button
            type="button"
            key={n.view.kind}
            className={`nav-item ${isActive(n.view) ? "active" : ""}`}
            title={`${n.label}（${n.key}）`}
            onClick={() => onNavigate(n.view)}
          >
            <Icon name={n.icon} size={18} className={n.cls} />
            <span className="nav-label">{n.label}</span>
            {alert ? (
              <span className="count alert" title="確認待ち">
                確認 <Count value={aiReview} />
              </span>
            ) : (
              count > 0 && <Count className="count" value={count} />
            )}
          </button>
        );
      })}

      <div className="side-heading">
        プロジェクト
        <button
          type="button"
          className="icon-btn"
          aria-label="プロジェクトを追加"
          title="プロジェクトを追加"
          onClick={() => setAdding(true)}
        >
          <Icon name="plus" size={16} />
        </button>
      </div>
      {[...data.projects]
        .sort((a, b) => a.order - b.order)
        .map((p) => {
          const v: ViewId = { kind: "project", projectId: p.id };
          const count = countForView(data, v, today);
          return (
            <button
              type="button"
              key={p.id}
              className={`nav-item ${isActive(v) ? "active" : ""}`}
              data-flip={`project:${p.id}`}
              onClick={() => onNavigate(v)}
            >
              <span className="dot" style={{ background: p.color }} />
              <span className="nav-label">{p.name}</span>
              {count > 0 && <Count className="count" value={count} />}
            </button>
          );
        })}
      {adding ? (
        <input
          className="side-input"
          data-flip="new-project"
          autoFocus
          value={name}
          placeholder="プロジェクト名"
          onChange={(e) => setName(e.target.value)}
          onBlur={submitProject}
          onKeyDown={(e) => {
            if (isComposing(e)) return;
            if (e.key === "Enter") submitProject();
            if (e.key === "Escape") {
              e.stopPropagation();
              setName("");
              setAdding(false);
            }
          }}
        />
      ) : (
        data.projects.length === 0 && (
          <button
            type="button"
            className="nav-item"
            style={{ color: "var(--text-3)" }}
            data-flip="add-project"
            onClick={() => setAdding(true)}
          >
            <Icon name="plus" size={16} />
            <span className="nav-label">プロジェクトを追加</span>
          </button>
        )
      )}

      <div className="side-footer" data-flip="footer">
        <button type="button" className="nav-item" onClick={onSettings}>
          <Icon name="settings" size={16} />
          設定・AI 連携
        </button>
        <button
          type="button"
          className="nav-item"
          style={{ width: "auto" }}
          onClick={onHelp}
          title="ショートカット (?)"
        >
          <Icon name="keyboard" size={16} />
        </button>
      </div>
    </FlipGroup>
  );
}
