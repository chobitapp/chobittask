import { type KeyboardEvent, useMemo, useRef, useState } from "react";
import { useData, useToday } from "../hooks";
import { actions } from "../lib/app";
import { formatDue } from "../lib/date";
import type { QuickAddDefaults } from "../lib/ops";
import { findProjectByName } from "../lib/ops";
import { parseQuickAdd } from "../lib/parse";
import { formatRecurrence } from "../lib/recurrence";
import { showToast } from "../lib/toast";
import { Icon } from "./Icon";
import { FlipGroup, Presence } from "./Motion";

interface Props {
  defaults: QuickAddDefaults;
  onClose?: () => void;
  /** モーダルから追加した時は、追加先が今の画面に見えないことがあるので通知を出す */
  announce?: boolean;
}

/** キャレットより前で最後に書かれた「#」と、その後ろの入力 */
function findHashQuery(beforeCaret: string): { start: number; query: string } | null {
  const m = /(?:^|[\s　])([#＃])([^#＃]*)$/.exec(beforeCaret);
  if (!m?.[1]) return null;
  return { start: beforeCaret.length - m[0].length + m[0].indexOf(m[1]), query: m[2] ?? "" };
}

const normalizeName = (s: string) => s.replace(/[\s　]+/g, " ").toLowerCase();

function matchesHashQuery(name: string, query: string): boolean {
  const q = normalizeName(query);
  // 空白を含まない間は従来どおり部分一致で絞り込む
  if (!/\s/.test(q)) return normalizeName(name).includes(q);
  // 空白を含む入力は名前の先頭からの一致に限る。末尾が空白なら名前を書き終えたとみなす
  if (q.endsWith(" ")) return false;
  return normalizeName(name).startsWith(q);
}

const CHIP_ENTER: Keyframe[] = [
  { opacity: 0, transform: "scale(0.8)" },
  { opacity: 1, transform: "none" },
];
const CHIP_EXIT: Keyframe[] = [
  { opacity: 1, transform: "none" },
  { opacity: 0, transform: "scale(0.8)" },
];

/** IME で変換中の Enter を確定操作として扱わないための判定 */
export const isComposing = (e: KeyboardEvent) => e.nativeEvent.isComposing || e.keyCode === 229;

export function QuickAdd({ defaults, onClose, announce }: Props) {
  const data = useData();
  const today = useToday();
  const [text, setText] = useState("");
  const [caret, setCaret] = useState(0);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);

  const projectNames = useMemo(() => data.projects.map((p) => p.name), [data.projects]);
  const parsed = useMemo(
    () => parseQuickAdd(text, today, projectNames),
    [text, today, projectNames],
  );

  // 入力中の「#xxx」に合うプロジェクトを候補に出す。
  // 名前に空白を含むプロジェクトもあるため、空白より後ろも候補に合う間は入力の続きとみなす
  const hash = findHashQuery(text.slice(0, caret));
  const suggestions = hash
    ? data.projects.filter((p) => matchesHashQuery(p.name, hash.query)).slice(0, 6)
    : [];

  const pickProject = (name: string) => {
    const before = `${text.slice(0, hash?.start ?? caret)}#${name} `;
    const next = before + text.slice(caret).replace(/^\S*/, "").trimStart();
    setText(next);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(before.length, before.length);
      setCaret(before.length);
    });
  };

  const submit = () => {
    if (!parsed.title) return;
    const task = actions.quickAdd(text, defaults);
    setText("");
    setCaret(0);
    if (announce && task) {
      const project = data.projects.find((p) => p.id === task.projectId);
      const where = project
        ? project.name
        : findProjectByName(data, parsed.projectName ?? "")?.name;
      const due = task.due ? `・${formatDue(task.due.date, today, task.due.time)}` : "";
      showToast(`「${task.title}」を${where ?? parsed.projectName ?? "受信箱"}に追加${due}`);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (isComposing(e)) return;
    if (suggestions.length) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const d = e.key === "ArrowDown" ? 1 : -1;
        setActive((a) => (a + d + suggestions.length) % suggestions.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        const p = suggestions[Math.min(active, suggestions.length - 1)];
        if (p) pickProject(p.name);
        return;
      }
    }
    if (e.key === "Enter") {
      e.preventDefault();
      submit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (text) setText("");
      else onClose?.();
    }
  };

  const syncScroll = () => {
    if (backdropRef.current && inputRef.current)
      backdropRef.current.scrollLeft = inputRef.current.scrollLeft;
  };

  const toggleAi = () => {
    const tok = parsed.tokens.find((t) => t.kind === "ai");
    const next = tok
      ? (text.slice(0, tok.start) + text.slice(tok.end)).replace(/\s{2,}/g, " ")
      : `${text.replace(/\s+$/, "")} @ai `;
    setText(next.trimStart());
    inputRef.current?.focus();
  };

  // 入力欄の後ろに同じ文字列を重ね、解釈された語句に色を付ける
  const highlighted: React.ReactNode[] = [];
  let pos = 0;
  for (const t of parsed.tokens) {
    if (t.start > pos) highlighted.push(text.slice(pos, t.start));
    highlighted.push(
      <mark key={t.start} className={`k-${t.kind}`}>
        {text.slice(t.start, t.end)}
      </mark>,
    );
    pos = t.end;
  }
  highlighted.push(`${text.slice(pos)} `);

  const projectName = parsed.projectName;
  const existingProject = projectName ? findProjectByName(data, projectName) : null;
  const defaultProject = data.projects.find((p) => p.id === defaults.projectId);
  const due = parsed.due ?? defaults.due ?? null;
  const isAi = parsed.assignee === "ai" || (!parsed.assignee && defaults.assignee === "ai");

  return (
    <div className="qa">
      <div className="qa-field">
        <div className="qa-backdrop" ref={backdropRef} aria-hidden="true">
          {highlighted}
        </div>
        <input
          ref={inputRef}
          className="qa-input"
          value={text}
          autoFocus
          placeholder="タスク名　例: 明日 15時 企画書を送る #仕事 p1"
          aria-label="新しいタスク"
          enterKeyHint="done"
          onChange={(e) => {
            setText(e.target.value);
            setCaret(e.target.selectionStart ?? e.target.value.length);
            setActive(0);
            syncScroll();
          }}
          onSelect={(e) => {
            setCaret(e.currentTarget.selectionStart ?? 0);
            syncScroll();
          }}
          onScroll={syncScroll}
          onKeyDown={onKeyDown}
        />
        <Presence show={suggestions.length > 0} ms={120}>
          <div className="suggest" role="listbox">
            {suggestions.map((p, i) => (
              <button
                type="button"
                key={p.id}
                role="option"
                aria-selected={i === active}
                className={i === active ? "active" : ""}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pickProject(p.name);
                }}
              >
                <span className="dot" style={{ background: p.color }} />
                {p.name}
              </button>
            ))}
          </div>
        </Presence>
      </div>
      {/* 解釈した語句が増減した時に、他のチップを横へ滑らせる */}
      <FlipGroup className="qa-chips" axis="both" enter={CHIP_ENTER} exit={CHIP_EXIT}>
        {due && (
          <span className={`chip ${parsed.due ? "on" : ""}`} data-flip="due">
            <Icon name="today" size={14} />
            {formatDue(due.date, today, due.time)}
            {parsed.recurrence && (
              <>
                <Icon name="repeat" size={13} />
                {formatRecurrence(parsed.recurrence)}
              </>
            )}
          </span>
        )}
        {(projectName || defaultProject) && (
          <span className={`chip ${projectName ? "on" : ""}`} data-flip="project">
            <Icon name="hash" size={13} />
            {projectName
              ? existingProject
                ? existingProject.name
                : `${projectName}（新規）`
              : defaultProject?.name}
          </span>
        )}
        {parsed.priority && parsed.priority < 4 && (
          <span className={`chip on p${parsed.priority}`} data-flip="priority">
            <Icon name="flag" size={13} />P{parsed.priority}
          </span>
        )}
        <button
          type="button"
          className={`chip ai ${isAi ? "on" : ""}`}
          data-flip="ai"
          onClick={toggleAi}
        >
          <Icon name="ai" size={14} />
          {isAi ? "AI に依頼" : "AI に依頼する"}
        </button>
        {!text && (
          <span className="qa-hint" data-flip="hint">
            日付・#プロジェクト・p1〜p4・@ai を文中に書けます
          </span>
        )}
      </FlipGroup>
      <div className="qa-foot">
        <span className="qa-hint">
          <kbd>Enter</kbd> で追加・続けて入力できます
        </span>
        <span className="spacer" />
        {onClose && (
          <button type="button" className="btn ghost" onClick={onClose}>
            閉じる
          </button>
        )}
        <button type="button" className="btn primary" disabled={!parsed.title} onClick={submit}>
          追加
        </button>
      </div>
    </div>
  );
}
