import { useEffect, useRef, useState } from "react";
import { useToday } from "../hooks";
import { getModelContext } from "../lib/ai";
import { buildTaskPrompt } from "../lib/ai-prompt";
import { actions } from "../lib/app";
import { formatDue } from "../lib/date";
import { completeWithMotion, useLeaving } from "../lib/leaving";
import { formatRecurrence } from "../lib/recurrence";
import { showToast } from "../lib/toast";
import type { AiStatus, AppData, Priority, Task } from "../lib/types";
import { DuePicker } from "./DuePicker";
import { Icon } from "./Icon";
import { Collapse, FlipGroup, SlidingThumb, usePresence } from "./Motion";
import { isComposing } from "./QuickAdd";
import { AI_STATUS_LABEL } from "./TaskRow";

interface Props {
  task: Task;
  data: AppData;
  onClose: () => void;
  onStep: (dir: 1 | -1) => void;
}

/** 閉じる動きの長さ。styles.css の detail-close などと合わせる */
const DETAIL_EXIT_MS = 260;
/** スマホのシートをこれ以上下へ引いて離したら閉じる */
const DISMISS_PX = 110;

type Swap = "up" | "down" | "fade" | undefined;

/**
 * 詳細パネルの外枠。開閉の動きと、別のタスクへ切り替えた時の中身の入れ替えを受け持つ。
 * 中身はタスクごとに作り直すが、外枠は残すので、j/k で送るたびにパネルが開き直して見えることはない。
 */
export function DetailPanel({
  task,
  data,
  mobile,
  order,
  onClose,
  onStep,
}: {
  task: Task | undefined;
  data: AppData;
  mobile: boolean;
  /** 一覧に並んでいる順のタスク ID。前後どちらへ送ったかで中身を滑らせる向きを決める */
  order: string[];
  onClose: () => void;
  onStep: (dir: 1 | -1) => void;
}) {
  const { mounted, state } = usePresence(!!task, DETAIL_EXIT_MS);
  // 閉じる動きの間は、閉じる直前のタスクを描き続ける
  const last = useRef(task);
  if (task) last.current = task;
  const shown = task ?? last.current;

  const prev = useRef<string | null>(null);
  const swap = useRef<Swap>(undefined);
  if (!mounted) prev.current = null;
  else if (shown && shown.id !== prev.current) {
    if (prev.current) {
      const a = order.indexOf(prev.current);
      const b = order.indexOf(shown.id);
      swap.current = a < 0 || b < 0 ? "fade" : b > a ? "down" : "up";
    } else swap.current = undefined;
    prev.current = shown.id;
  }

  const asideRef = useRef<HTMLElement>(null);
  const drag = useRef<{ y0: number; t0: number; dy: number } | null>(null);

  if (!mounted || !shown) return null;

  // スマホのシートは見出しをつかんで下へ引くと閉じられる
  const onPointerDown = (e: React.PointerEvent) => {
    if (!mobile || (e.target as Element).closest("button")) return;
    drag.current = { y0: e.clientY, t0: performance.now(), dy: 0 };
    e.currentTarget.setPointerCapture(e.pointerId);
    if (asideRef.current) asideRef.current.style.transition = "none";
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const el = asideRef.current;
    if (!d || !el) return;
    // 上へは引けないが、少しだけ抵抗を付けて動かす
    const raw = e.clientY - d.y0;
    d.dy = raw > 0 ? raw : raw / 6;
    el.style.transform = `translateY(${d.dy}px)`;
  };
  const onPointerUp = () => {
    const d = drag.current;
    const el = asideRef.current;
    drag.current = null;
    if (!d || !el) return;
    const velocity = d.dy / Math.max(1, performance.now() - d.t0);
    el.style.transition = "";
    if (d.dy > DISMISS_PX || (d.dy > 30 && velocity > 0.6)) {
      // 閉じる動きを、指を離した位置から始める
      el.style.setProperty("--drag-y", `${d.dy}px`);
      el.style.transform = "";
      onClose();
    } else {
      el.style.transform = "";
    }
  };

  return (
    <>
      {mobile && (
        <div className="backdrop" data-state={state} onClick={onClose} aria-hidden="true" />
      )}
      <aside
        ref={asideRef}
        className="detail"
        data-state={state}
        aria-label="タスクの詳細"
        onPointerDown={(e) => {
          if ((e.target as Element).closest(".detail-head")) onPointerDown(e);
        }}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <TaskDetail
          key={shown.id}
          task={shown}
          data={data}
          swap={swap.current}
          onClose={onClose}
          onStep={onStep}
        />
      </aside>
    </>
  );
}

const fmtDateTime = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

function TaskDetail({ task, data, swap, onClose, onStep }: Props & { swap: Swap }) {
  const today = useToday();
  const [title, setTitle] = useState(task.title);
  const [note, setNote] = useState(task.note);
  const [picker, setPicker] = useState(false);
  const [comment, setComment] = useState("");
  const [asAi, setAsAi] = useState(false);
  const leaving = useLeaving(task.id);
  const dueBtn = useRef<HTMLButtonElement>(null);
  const commentRef = useRef<HTMLTextAreaElement>(null);
  const noteTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // 別のタスクを開いた時や、AI など外部から書き換えられた時に入力欄を合わせる
  useEffect(() => {
    setTitle(task.title);
  }, [task.title]);
  useEffect(() => {
    setNote(task.note);
  }, [task.note]);

  const project = data.projects.find((p) => p.id === task.projectId);
  const done = !!task.completedAt;

  const saveTitle = () => {
    const t = title.replace(/\s+/g, " ").trim();
    if (!t) setTitle(task.title);
    else if (t !== task.title) actions.update(task.id, { title: t }, "タイトルの変更");
  };

  const saveNote = (value: string) => {
    clearTimeout(noteTimer.current);
    if (value !== task.note) actions.update(task.id, { note: value });
  };

  const complete = () => {
    if (done) return actions.uncomplete(task.id);
    completeWithMotion(task.id);
  };

  const postComment = () => {
    if (!comment.trim()) return;
    actions.comment(task.id, asAi ? "ai" : "me", comment);
    // AI の返答を貼り付けたら、確認待ちに進める
    if (asAi && task.assignee === "ai") actions.update(task.id, { aiStatus: "review" });
    setComment("");
    setAsAi(false);
  };

  const copyPrompt = async () => {
    await navigator.clipboard.writeText(
      buildTaskPrompt(task, project, location.origin, !!getModelContext()),
    );
    showToast("AI への依頼文をコピーしました");
  };

  const setAiStatus = (s: AiStatus) => actions.update(task.id, { aiStatus: s }, "AI の状態の変更");

  return (
    <div className="detail-inner" data-swap={swap}>
      <div className="detail-head">
        <span className="sheet-handle" aria-hidden="true" />
        <span className="crumb">
          {project ? (
            <>
              <span className="dot" style={{ background: project.color, width: 8, height: 8 }} />
              {project.name}
            </>
          ) : (
            <>
              <Icon name="inbox" size={14} />
              受信箱
            </>
          )}
        </span>
        <button
          type="button"
          className="icon-btn"
          aria-label="前のタスク"
          title="前のタスク (k)"
          onClick={() => onStep(-1)}
        >
          <Icon name="chevronDown" size={16} className="flip" />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="次のタスク"
          title="次のタスク (j)"
          onClick={() => onStep(1)}
        >
          <Icon name="chevronDown" size={16} />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="閉じる"
          title="閉じる (Esc)"
          onClick={onClose}
        >
          <Icon name="close" size={18} />
        </button>
      </div>
      <div className="detail-body">
        <div className="detail-title-row">
          <button
            type="button"
            className={`check p${task.priority} ${done || leaving ? "checked" : ""} ${leaving ? "burst" : ""}`}
            aria-label={done ? "未完了に戻す" : "完了にする"}
            onClick={complete}
          >
            <Icon name="check" size={12} />
          </button>
          <textarea
            className="autogrow detail-title"
            value={title}
            rows={1}
            aria-label="タイトル"
            onChange={(e) => setTitle(e.target.value.replace(/\n/g, ""))}
            onBlur={saveTitle}
            onKeyDown={(e) => {
              if (isComposing(e)) return;
              if (e.key === "Enter") {
                e.preventDefault();
                e.currentTarget.blur();
              }
              if (e.key === "Escape") {
                e.stopPropagation();
                setTitle(task.title);
                e.currentTarget.blur();
              }
            }}
          />
        </div>
        <textarea
          className="autogrow detail-note"
          value={note}
          placeholder="メモを追加"
          aria-label="メモ"
          onChange={(e) => {
            const v = e.target.value;
            setNote(v);
            clearTimeout(noteTimer.current);
            noteTimer.current = setTimeout(() => saveNote(v), 600);
          }}
          onBlur={(e) => saveNote(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              e.currentTarget.blur();
            }
          }}
        />

        <div className="props">
          <span className="prop-label">プロジェクト</span>
          <select
            className="select"
            value={task.projectId ?? ""}
            onChange={(e) =>
              actions.update(task.id, { projectId: e.target.value || null }, "プロジェクトの変更")
            }
          >
            <option value="">受信箱</option>
            {data.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <span className="prop-label">期日</span>
          <span>
            <button
              ref={dueBtn}
              type="button"
              className={`prop-btn ${task.due ? "" : "placeholder"}`}
              onClick={() => setPicker(true)}
            >
              <Icon name="today" size={16} />
              {task.due ? formatDue(task.due.date, today, task.due.time) : "日付なし"}
              {task.recurrence && (
                <>
                  <Icon name="repeat" size={14} />
                  {formatRecurrence(task.recurrence)}
                </>
              )}
            </button>
          </span>

          <span className="prop-label">優先度</span>
          <span className="prio-btns">
            <SlidingThumb selector=".on" className="prio-thumb" />
            {([1, 2, 3, 4] as Priority[]).map((p) => (
              <button
                type="button"
                key={p}
                className={`prio-${p} ${task.priority === p ? "on" : ""}`}
                title={`優先度 ${p}`}
                aria-label={`優先度 ${p}`}
                aria-pressed={task.priority === p}
                onClick={() => actions.update(task.id, { priority: p }, "優先度の変更")}
              >
                <Icon name="flag" size={16} />
              </button>
            ))}
          </span>

          <span className="prop-label">担当</span>
          <span>
            <span className="seg">
              <SlidingThumb selector=".on" className="seg-thumb" />
              <button
                type="button"
                className={task.assignee === "me" ? "on" : ""}
                onClick={() => actions.update(task.id, { assignee: "me" }, "担当の変更")}
              >
                <Icon name="user" size={14} />
                自分
              </button>
              <button
                type="button"
                className={`ai ${task.assignee === "ai" ? "on" : ""}`}
                onClick={() => actions.update(task.id, { assignee: "ai" }, "担当の変更")}
              >
                <Icon name="ai" size={14} />
                AI
              </button>
            </span>
          </span>
        </div>

        <Collapse show={task.assignee === "ai" && !!task.aiStatus}>
          <div className="ai-box">
            <div>
              <strong>AI に依頼中</strong>・{task.aiStatus && AI_STATUS_LABEL[task.aiStatus]}
            </div>
            <div style={{ marginTop: 4, color: "var(--text-2)" }}>
              {task.aiStatus === "review"
                ? "AI から報告が届いています。内容を確認して完了にするか、やり直しを依頼してください。"
                : "chobittask を操作できる AI はこのタスクを読み取り、報告を書き戻します。チャットの AI には依頼文をコピーして渡せます。"}
            </div>
            <div className="row">
              {task.aiStatus === "review" ? (
                <>
                  <button type="button" className="btn primary" onClick={complete}>
                    <Icon name="check" size={14} />
                    確認して完了
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      setAiStatus("queued");
                      commentRef.current?.focus();
                    }}
                  >
                    やり直しを依頼
                  </button>
                </>
              ) : (
                <span className="seg">
                  <SlidingThumb selector=".on" className="seg-thumb" />
                  {(["queued", "working", "review"] as AiStatus[]).map((s) => (
                    <button
                      type="button"
                      key={s}
                      className={task.aiStatus === s ? "on ai" : ""}
                      onClick={() => setAiStatus(s)}
                    >
                      {AI_STATUS_LABEL[s]}
                    </button>
                  ))}
                </span>
              )}
              <button type="button" className="btn ghost" onClick={copyPrompt}>
                <Icon name="copy" size={14} />
                依頼文をコピー
              </button>
            </div>
          </div>
        </Collapse>

        {/* コメントの追加・削除で、増えた分を出し、後ろを滑らせる */}
        <FlipGroup className="comments">
          <h4>
            <Icon name="comment" size={15} />
            やりとり
            {task.comments.length > 0 && <span className="view-sub">{task.comments.length}</span>}
          </h4>
          {task.comments.map((c) => (
            <div className="comment" key={c.id} data-flip={c.id}>
              <span className={`avatar ${c.author === "ai" ? "ai" : ""}`}>
                <Icon name={c.author === "ai" ? "ai" : "user"} size={14} />
              </span>
              <div className="comment-body">
                <div className="comment-meta">
                  <strong>{c.author === "ai" ? "AI" : "あなた"}</strong>
                  {fmtDateTime(c.createdAt)}
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="コメントを削除"
                    onClick={() => actions.deleteComment(task.id, c.id)}
                  >
                    <Icon name="trash" size={13} />
                  </button>
                </div>
                <div className="comment-text">{c.text}</div>
              </div>
            </div>
          ))}
          <div className="comment-form" data-flip="form">
            <textarea
              ref={commentRef}
              value={comment}
              placeholder={asAi ? "AI の返答を貼り付け" : "コメントや AI への追加の指示"}
              onChange={(e) => setComment(e.target.value)}
              onKeyDown={(e) => {
                if (isComposing(e)) return;
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  postComment();
                }
                if (e.key === "Escape") {
                  e.stopPropagation();
                  e.currentTarget.blur();
                }
              }}
            />
            <div className="row">
              <label
                className="qa-hint"
                style={{
                  display: "inline-flex",
                  gap: 4,
                  alignItems: "center",
                  marginRight: "auto",
                }}
              >
                <input type="checkbox" checked={asAi} onChange={(e) => setAsAi(e.target.checked)} />
                AI の返答として記録
              </label>
              <button
                type="button"
                className="btn primary"
                disabled={!comment.trim()}
                onClick={postComment}
              >
                送信
              </button>
            </div>
          </div>
        </FlipGroup>

        <div className="detail-foot">
          <span>作成 {fmtDateTime(task.createdAt)}</span>
          {task.completedAt && <span>・完了 {fmtDateTime(task.completedAt)}</span>}
          <span style={{ flex: 1 }} />
          <button
            type="button"
            className="btn ghost danger"
            onClick={() => {
              actions.remove(task.id);
              onClose();
            }}
          >
            <Icon name="trash" size={14} />
            削除
          </button>
        </div>
      </div>
      {picker && (
        <DuePicker
          due={task.due}
          recurrence={task.recurrence}
          anchor={dueBtn.current}
          onChange={(due, recurrence) => actions.update(task.id, { due, recurrence }, "期日の変更")}
          onClose={() => setPicker(false)}
        />
      )}
    </div>
  );
}
