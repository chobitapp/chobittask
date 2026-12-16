import { describe, expect, it } from "vitest";
import * as ops from "../src/lib/ops";
import { formatRecurrence, nextOccurrence } from "../src/lib/recurrence";
import { memoryAdapter } from "../src/lib/storage";
import { Store } from "../src/lib/store";

const now = "2026-12-07T00:00:00.000Z";
const today = "2026-12-07"; // 月曜日

describe("nextOccurrence", () => {
  it("毎日は今日より後へ進める", () => {
    expect(nextOccurrence("2026-12-07", { unit: "day", interval: 1 }, today)).toBe("2026-12-08");
    // 3日前が期日でも、次回は明日
    expect(nextOccurrence("2026-12-04", { unit: "day", interval: 1 }, today)).toBe("2026-12-08");
  });

  it("毎週 月・水・金", () => {
    const r = { unit: "week" as const, interval: 1, weekdays: [1, 3, 5] };
    expect(nextOccurrence("2026-12-07", r, today)).toBe("2026-12-09");
    expect(nextOccurrence("2026-12-11", r, today)).toBe("2026-12-14");
  });

  it("隔週", () => {
    expect(nextOccurrence("2026-12-07", { unit: "week", interval: 2 }, today)).toBe("2026-12-21");
  });

  it("毎月は月末を丸める", () => {
    expect(nextOccurrence("2027-01-31", { unit: "month", interval: 1 }, today)).toBe("2027-02-28");
  });

  it("表記", () => {
    expect(formatRecurrence({ unit: "week", interval: 1, weekdays: [1, 2, 3, 4, 5] })).toBe("平日");
    expect(formatRecurrence({ unit: "week", interval: 1, weekdays: [5, 1] })).toBe("毎週 月・金");
    expect(formatRecurrence({ unit: "day", interval: 3 })).toBe("3日ごと");
  });
});

describe("ops", () => {
  it("quickAdd は存在しないプロジェクトを作り、既存なら再利用する", () => {
    let d = ops.emptyData();
    d = ops.quickAdd(d, "資料作成 #仕事", now, today).data;
    d = ops.quickAdd(d, "メール返信 #仕事", now, today).data;
    expect(d.projects).toHaveLength(1);
    expect(d.tasks.every((t) => t.projectId === d.projects[0]?.id)).toBe(true);
  });

  it("quickAdd は空白を含む既存のプロジェクトに入れる", () => {
    let d = ops.createProject(ops.emptyData(), "Side Project", now).data;
    const r = ops.quickAdd(d, "企画を練る #Side Project", now, today);
    d = r.data;
    expect(d.projects).toHaveLength(1);
    expect(r.task?.projectId).toBe(d.projects[0]?.id);
    expect(r.task?.title).toBe("企画を練る");
  });

  it("繰り返しタスクは完了せずに次回へ進む", () => {
    let d = ops.quickAdd(ops.emptyData(), "毎日 日記", now, today).data;
    const id = d.tasks[0]?.id ?? "";
    const r = ops.completeTask(d, id, now, today);
    d = r.data;
    expect(r.nextDate).toBe("2026-12-08");
    expect(d.tasks[0]?.completedAt).toBeNull();
    expect(d.tasks[0]?.due?.date).toBe("2026-12-08");
  });

  it("AI に依頼すると queued、自分に戻すと AI の状態を消す", () => {
    let d = ops.quickAdd(ops.emptyData(), "調査 @ai", now, today).data;
    const id = d.tasks[0]?.id ?? "";
    expect(d.tasks[0]?.aiStatus).toBe("queued");
    d = ops.updateTask(d, id, { assignee: "me" }, now);
    expect(d.tasks[0]?.aiStatus).toBeNull();
  });

  it("並べ替えは表示外のタスクとの前後関係を保つ", () => {
    let d = ops.emptyData();
    for (const t of ["A", "B", "C", "D"]) d = ops.createTask(d, { title: t }, now).data;
    const id = (title: string) => d.tasks.find((t) => t.title === title)?.id ?? "";
    // 表示中は A と C だけで、それを入れ替える
    d = ops.reorderTasks(d, [id("C"), id("A")]);
    const sorted = [...d.tasks].sort((a, b) => a.order - b.order).map((t) => t.title);
    expect(sorted).toEqual(["C", "B", "A", "D"]);
  });

  it("全タスクは受信箱と各プロジェクトをまとめ、完了済みは指定時だけ別枠に表示する", () => {
    let d = ops.quickAdd(ops.emptyData(), "受信箱のタスク", now, today).data;
    d = ops.quickAdd(d, "調査 #仕事 @ai", now, today).data;
    d = ops.quickAdd(d, "明日 買い物 #家", now, today).data;
    const done = ops.createTask(d, { title: "提出" }, now);
    d = ops.completeTask(done.data, done.task.id, now, today).data;
    const view = { kind: "all" } as const;
    expect(ops.countForView(d, view, today)).toBe(3);
    const sections = ops.sectionsForView(d, { ...view, includeCompleted: true }, today);
    expect(sections.map((s) => s.tasks.map((t) => t.title))).toEqual([
      ["受信箱のタスク", "調査", "買い物"],
      ["提出"],
    ]);
  });

  it("今日の一覧には期限切れも出る", () => {
    let d = ops.emptyData();
    d = ops.createTask(d, { title: "古い", due: { date: "2026-12-01" } }, now).data;
    d = ops.createTask(d, { title: "今日", due: { date: today } }, now).data;
    d = ops.createTask(d, { title: "明日", due: { date: "2026-12-08" } }, now).data;
    const sections = ops.sectionsForView(d, { kind: "today" }, today);
    expect(sections.map((s) => [s.key, s.tasks.map((t) => t.title)])).toEqual([
      ["overdue", ["古い"]],
      ["today", ["今日"]],
    ]);
  });
});

describe("Store の取り消し", () => {
  it("取り消し対象より後の別の編集は残す", () => {
    const store = new Store(memoryAdapter());
    store.commit((d) => ops.createTask(d, { title: "A" }, now).data, "追加");
    store.commit((d) => ops.createTask(d, { title: "B" }, now).data, "追加");
    const a = store.getData().tasks.find((t) => t.title === "A")?.id ?? "";
    const b = store.getData().tasks.find((t) => t.title === "B")?.id ?? "";
    store.commit((d) => ops.completeTask(d, a, now, today).data, "完了");
    store.commit((d) => ops.updateTask(d, b, { title: "B2" }, now));
    store.undo();
    const tasks = store.getData().tasks;
    expect(tasks.find((t) => t.id === a)?.completedAt).toBeNull();
    expect(tasks.find((t) => t.id === b)?.title).toBe("B2");
  });

  it("ID を指定すると、その後の操作を残したまま古い操作だけを取り消す", () => {
    const store = new Store(memoryAdapter());
    store.commit((d) => ops.createTask(d, { title: "A" }, now).data, "追加");
    const a = store.getData().tasks[0]?.id ?? "";
    store.commit((d) => ops.completeTask(d, a, now, today).data, "完了");
    const completeId = store.lastUndoId();
    store.commit((d) => ops.createTask(d, { title: "B" }, now).data, "追加");
    store.undo(completeId);
    const tasks = store.getData().tasks;
    expect(tasks.find((t) => t.id === a)?.completedAt).toBeNull();
    expect(tasks.map((t) => t.title).sort()).toEqual(["A", "B"]);
  });
});
