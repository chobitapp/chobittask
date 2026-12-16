import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  type DragOverEvent,
  DragOverlay,
  type DragStartEvent,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { arrayMove, SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { useState } from "react";
import { actions } from "../lib/app";
import { formatDayHeading } from "../lib/date";
import type { QuickAddDefaults, Section } from "../lib/ops";
import type { AppData, Task, ViewId } from "../lib/types";
import { Icon } from "./Icon";
import { Count } from "./Motion";
import { QuickAdd } from "./QuickAdd";
import { TaskRow } from "./TaskRow";

interface Props {
  data: AppData;
  view: ViewId;
  sections: Section[];
  today: string;
  selectedId: string | null;
  openId: string | null;
  onSelect: (id: string | null) => void;
  onOpen: (id: string) => void;
  defaults: QuickAddDefaults;
  /** キーボードの q などで一覧末尾の追加欄を開くための外部状態 */
  addingKey: string | null;
  setAddingKey: (k: string | null) => void;
}

const SECTION_PREFIX = "section:";

function SectionDrop({
  section,
  highlight,
  children,
}: {
  section: Section;
  highlight: boolean;
  children: React.ReactNode;
}) {
  const { setNodeRef } = useDroppable({
    id: SECTION_PREFIX + section.key,
    data: { sectionKey: section.key },
  });
  return (
    <section ref={setNodeRef} className={`section ${highlight ? "drop-target" : ""}`}>
      {children}
    </section>
  );
}

export function TaskList({
  data,
  view,
  sections,
  today,
  selectedId,
  openId,
  onSelect,
  onOpen,
  defaults,
  addingKey,
  setAddingKey,
}: Props) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [overSection, setOverSection] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    // スマホではスクロールと区別するため長押しでドラッグを始める
    useSensor(TouchSensor, { activationConstraint: { delay: 280, tolerance: 8 } }),
    useSensor(KeyboardSensor),
  );

  const sortable = view.kind !== "completed" && view.kind !== "search";
  const projects = new Map(data.projects.map((p) => [p.id, p]));
  const showProject = view.kind !== "project" && view.kind !== "inbox";
  const sectionOf = (taskId: string) => sections.find((s) => s.tasks.some((t) => t.id === taskId));
  const activeTask = activeId ? data.tasks.find((t) => t.id === activeId) : null;

  const targetSectionKey = (overId: string, overData?: { sectionKey?: string }) =>
    overData?.sectionKey ??
    (overId.startsWith(SECTION_PREFIX)
      ? overId.slice(SECTION_PREFIX.length)
      : sectionOf(overId)?.key);

  const onDragStart = (e: DragStartEvent) => {
    setActiveId(String(e.active.id));
    onSelect(String(e.active.id));
  };

  const onDragOver = (e: DragOverEvent) => {
    if (!e.over) return setOverSection(null);
    const key = targetSectionKey(String(e.over.id), e.over.data.current as { sectionKey?: string });
    const from = sectionOf(String(e.active.id));
    const to = sections.find((s) => s.key === key);
    setOverSection(to && from && to.key !== from.key && to.dropPatch ? to.key : null);
  };

  const onDragEnd = (e: DragEndEvent) => {
    setActiveId(null);
    setOverSection(null);
    const { active, over } = e;
    if (!over) return;
    const id = String(active.id);
    const overId = String(over.id);
    const from = sectionOf(id);
    const toKey = targetSectionKey(overId, over.data.current as { sectionKey?: string });
    const to = sections.find((s) => s.key === toKey);
    if (!from || !to) return;

    if (from.key === to.key) {
      if (id === overId || overId.startsWith(SECTION_PREFIX)) return;
      const ids = from.tasks.map((t) => t.id);
      actions.reorder(arrayMove(ids, ids.indexOf(id), ids.indexOf(overId)));
      return;
    }
    if (!to.dropPatch) return;
    const task = data.tasks.find((t) => t.id === id);
    const patch = { ...to.dropPatch };
    // 日付だけを移し、時刻は元のまま残す
    if (patch.due && task?.due?.time) patch.due = { ...patch.due, time: task.due.time };
    const ids = to.tasks.map((t) => t.id);
    const idx = ids.indexOf(overId);
    ids.splice(idx < 0 ? ids.length : idx, 0, id);
    actions.moveTo(id, patch, ids);
  };

  const sectionTitle = (s: Section) => {
    if (view.kind === "upcoming" && /^\d{4}-\d{2}-\d{2}$/.test(s.key))
      return formatDayHeading(s.key, today);
    return s.title;
  };

  const canAdd = view.kind !== "completed" && view.kind !== "search";

  const renderRows = (s: Section, tasks: Task[]) => (
    <SortableContext items={tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
      <ul className="task-list">
        {tasks.map((t) => (
          <TaskRow
            key={t.id}
            task={t}
            project={t.projectId ? projects.get(t.projectId) : undefined}
            today={today}
            selected={selectedId === t.id}
            open={openId === t.id}
            showProject={showProject}
            hideDate={!!s.addDue && s.addDue.date === t.due?.date}
            sectionKey={s.key}
            sortable={sortable && !t.completedAt}
            onSelect={onSelect}
            onOpen={onOpen}
          />
        ))}
      </ul>
    </SortableContext>
  );

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={() => {
        setActiveId(null);
        setOverSection(null);
      }}
    >
      {sections.map((s) => {
        const title = sectionTitle(s);
        // 近日予定は空の日も見出しを出して、その日に追加・ドロップできるようにする
        const hide =
          s.key !== "all" &&
          !s.tasks.length &&
          !s.addDue &&
          view.kind !== "ai" &&
          sections.length > 1;
        if (hide) return null;
        const sectionDefaults = {
          ...defaults,
          ...(s.addDue !== undefined ? { due: s.addDue } : {}),
        };
        return (
          <SectionDrop key={s.key} section={s} highlight={overSection === s.key}>
            {title && (
              <div
                className={`section-head ${s.tone === "overdue" ? "overdue" : ""}`}
                data-flip={`head:${s.key}`}
              >
                {title}
                <Count className="n" value={s.tasks.length || ""} />
                {s.key === "overdue" && view.kind === "today" && (
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() =>
                      actions.reschedule(
                        s.tasks.map((t) => t.id),
                        today,
                      )
                    }
                  >
                    すべて今日に移動
                  </button>
                )}
              </div>
            )}
            {renderRows(s, s.tasks)}
            {canAdd &&
              s.key !== "all-done" &&
              s.key !== "overdue" &&
              s.key !== "later" &&
              (view.kind !== "ai" || s.key === "queued") &&
              (addingKey === s.key ? (
                <div data-flip={`qa:${s.key}`}>
                  <QuickAdd defaults={sectionDefaults} onClose={() => setAddingKey(null)} />
                </div>
              ) : (
                <button
                  type="button"
                  className="add-row"
                  data-flip={`add:${s.key}`}
                  onClick={() => setAddingKey(s.key)}
                >
                  <span className="plus">
                    <Icon name="plus" size={16} />
                  </span>
                  タスクを追加
                </button>
              ))}
          </SectionDrop>
        );
      })}
      <DragOverlay dropAnimation={{ duration: 180, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" }}>
        {activeTask && (
          <ul className="task-list">
            <TaskRow
              task={activeTask}
              project={activeTask.projectId ? projects.get(activeTask.projectId) : undefined}
              today={today}
              selected={false}
              open={false}
              showProject={showProject}
              hideDate={false}
              sectionKey=""
              sortable={false}
              onSelect={() => {}}
              onOpen={() => {}}
              overlay
            />
          </ul>
        )}
      </DragOverlay>
    </DndContext>
  );
}
