import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { memo, useEffect, useRef, useState } from "react";
import { actions } from "../lib/app";
import { diffDays, formatDue } from "../lib/date";
import { completeWithMotion, useLeaving } from "../lib/leaving";
import { formatRecurrence } from "../lib/recurrence";
import type { Project, Task } from "../lib/types";
import { DuePicker } from "./DuePicker";
import { Icon } from "./Icon";

export const AI_STATUS_LABEL = {
  queued: "依頼済み",
  working: "作業中",
  review: "確認待ち",
} as const;

function dueClass(date: string, today: string): string {
  const d = diffDays(date, today);
  if (d < 0) return "due-overdue";
  if (d === 0) return "due-today";
  if (d === 1) return "due-tomorrow";
  if (d < 7) return "due-week";
  return "";
}

interface RowProps {
  task: Task;
  project?: Project;
  today: string;
  selected: boolean;
  open: boolean;
  showProject: boolean;
  /** 見出しで日付が分かる時は、日付を省いて時刻だけ出す */
  hideDate: boolean;
  sectionKey: string;
  sortable: boolean;
  onSelect: (id: string) => void;
  onOpen: (id: string) => void;
  overlay?: boolean;
}

export const TaskRow = memo(function TaskRow({
  task,
  project,
  today,
  selected,
  open,
  showProject,
  hideDate,
  sectionKey,
  sortable,
  onSelect,
  onOpen,
  overlay,
}: RowProps) {
  const leaving = useLeaving(task.id);
  const [picker, setPicker] = useState(false);
  const dateBtn = useRef<HTMLButtonElement>(null);
  const rowRef = useRef<HTMLLIElement | null>(null);
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({
    id: task.id,
    data: { sectionKey },
    disabled: !sortable || overlay,
  });

  useEffect(() => {
    if (selected) rowRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selected]);

  const done = !!task.completedAt;

  const toggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (done) {
      actions.uncomplete(task.id);
      return;
    }
    // 完了の手応えを見せてから一覧から消す
    completeWithMotion(task.id);
  };

  const cls = [
    "task",
    selected && "selected",
    open && "open",
    isDragging && "dragging",
    overlay && "overlay",
    leaving && "leaving",
    done && "done",
  ]
    .filter(Boolean)
    .join(" ");

  const notePreview = task.note.split("\n").find((l) => l.trim());

  return (
    <li
      ref={(el) => {
        setNodeRef(el);
        rowRef.current = el;
      }}
      className={cls}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      data-task-id={task.id}
      data-flip={overlay ? undefined : task.id}
      onClick={() => {
        onSelect(task.id);
        onOpen(task.id);
      }}
      {...listeners}
    >
      {sortable && !overlay && (
        <span className="grip" aria-hidden="true">
          <Icon name="grip" size={16} />
        </span>
      )}
      <button
        type="button"
        className={`check p${task.priority} ${done ? "checked" : ""}`}
        aria-label={done ? "未完了に戻す" : "完了にする"}
        onClick={toggle}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <Icon name="check" size={12} />
      </button>
      <div className="task-body">
        <div className="task-title">
          <span className="task-title-text">{task.title}</span>
        </div>
        {notePreview && <div className="task-note-preview">{notePreview}</div>}
        <div className="meta">
          {task.due && (!hideDate || task.due.time) && (
            <span className={`meta-item ${dueClass(task.due.date, today)}`}>
              <Icon name={task.due.time ? "clock" : "today"} size={13} />
              {hideDate ? task.due.time : formatDue(task.due.date, today, task.due.time)}
            </span>
          )}
          {task.recurrence && (
            <span className="meta-item" title={formatRecurrence(task.recurrence)}>
              <Icon name="repeat" size={13} />
              {formatRecurrence(task.recurrence)}
            </span>
          )}
          {task.assignee === "ai" && task.aiStatus && (
            <span className={`ai-badge ${task.aiStatus}`}>
              <Icon name="ai" size={12} />
              AI・{AI_STATUS_LABEL[task.aiStatus]}
            </span>
          )}
          {task.comments.length > 0 && (
            <span className="meta-item">
              <Icon name="comment" size={13} />
              {task.comments.length}
            </span>
          )}
          {showProject && (
            <span className="meta-item meta-project">
              {project ? (
                <>
                  {project.name}
                  <span
                    className="dot"
                    style={{ background: project.color, width: 8, height: 8 }}
                  />
                </>
              ) : (
                <>
                  受信箱
                  <Icon name="inbox" size={13} />
                </>
              )}
            </span>
          )}
        </div>
      </div>
      {!overlay && !done && (
        <div className="task-actions">
          <button
            ref={dateBtn}
            type="button"
            className="icon-btn"
            title="期日"
            aria-label="期日を設定"
            onClick={(e) => {
              e.stopPropagation();
              setPicker(true);
            }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <Icon name="today" size={16} />
          </button>
          <button
            type="button"
            className="icon-btn"
            title="削除"
            aria-label="削除"
            onClick={(e) => {
              e.stopPropagation();
              actions.remove(task.id);
            }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <Icon name="trash" size={16} />
          </button>
        </div>
      )}
      {picker && (
        <span onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
          <DuePicker
            due={task.due}
            recurrence={task.recurrence}
            anchor={dateBtn.current}
            onChange={(due, recurrence) =>
              actions.update(task.id, { due, recurrence }, "期日の変更")
            }
            onClose={() => setPicker(false)}
          />
        </span>
      )}
    </li>
  );
});
