import { actions, store } from "./app";
import { todayStr } from "./date";

const SEEDED_KEY = "chobittask:seeded";

/** 初めて開いた時だけ、使い方を兼ねたタスクを入れる */
export function seedIfFirstVisit() {
  if (localStorage.getItem(SEEDED_KEY)) return;
  localStorage.setItem(SEEDED_KEY, "1");
  if (store.getData().tasks.length) return;
  const date = todayStr();
  actions.addTask({
    title: "chobittask へようこそ。左の丸を押すと完了します",
    due: { date },
    priority: 1,
  });
  actions.addTask({
    title: "q キーでどこからでも追加。「明日 15時 歯医者 #私用 p2」のように書けます",
    due: { date },
  });
  const ai = actions.addTask({
    title: "@ai を付けると AI に依頼できます",
    note: "設定の「AI 連携」に、AI への頼み方があります。",
    due: { date },
    assignee: "ai",
  });
  actions.comment(ai.id, "ai", "このように、AI からの報告がここに届きます。");
  actions.addTask({ title: "? キーでショートカット一覧を表示", due: { date }, priority: 4 });
  // 見本のタスクの追加は取り消し対象にしない
  store.clearUndo();
}
