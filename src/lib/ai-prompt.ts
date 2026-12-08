import { formatDue, todayStr } from "./date";
import { formatRecurrence } from "./recurrence";
import type { Project, Task } from "./types";

const fmtTime = (iso: string) => {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(
    d.getMinutes(),
  ).padStart(2, "0")}`;
};

/**
 * chobittask を直接操作できない AI（チャット画面など）に、タスクを貼り付けて依頼するための文面。
 * 操作できる AI にはそのまま結果を書き戻す方法も伝える。
 * url は依頼文をコピーしたページのオリジン。AI がどのタブを操作すればよいか分かるように書く。
 * webmcp は依頼文をコピーしたブラウザで WebMCP が有効かどうか。WebMCP が使えるのは今は Chrome だけなので、
 * 有効な時だけ Chrome と WebMCP のツールのことを書く。
 */
export function buildTaskPrompt(
  task: Task,
  project: Project | undefined,
  url: string,
  webmcp = false,
): string {
  const lines = [
    "次のタスクをお願いします。終わったら、何をしたかと結果を報告してください。",
    "",
    `# ${task.title}`,
    "",
  ];
  if (task.due)
    lines.push(
      `- 期日: ${formatDue(task.due.date, todayStr(), task.due.time)}（${task.due.date}）`,
    );
  if (task.recurrence) lines.push(`- 繰り返し: ${formatRecurrence(task.recurrence)}`);
  if (task.priority < 4) lines.push(`- 優先度: P${task.priority}`);
  lines.push(`- プロジェクト: ${project?.name ?? "受信箱"}`);
  if (task.note.trim()) lines.push("", "## メモ", "", task.note.trim());
  if (task.comments.length) {
    lines.push("", "## これまでのやりとり", "");
    for (const c of task.comments) {
      lines.push(
        `- ${c.author === "ai" ? "AI" : "依頼者"}（${fmtTime(c.createdAt)}）: ${c.text.replace(/\n/g, "\n  ")}`,
      );
    }
  }
  const report = `\`await chobittask.report("${task.id}", "報告内容")\``;
  lines.push("", "## 報告の仕方", "");
  if (webmcp) {
    lines.push(
      `chobittask は Chrome で ${url} のタブを開いていて、WebMCP（document.modelContext）でタスクを操作するツールを公開しています。`,
      `WebMCP のツールを使える場合（Chrome DevTools MCP の list_webmcp_tools と execute_webmcp_tool など）は、chobittask_report_ai_task に \`{"id": "${task.id}", "text": "報告内容"}\` を渡して報告してください。`,
      `WebMCP のツールは使えないが chobittask のページを操作できる場合は、ページ上で ${report} を実行してください。`,
      "どちらもできない場合は、報告内容を返答してください。依頼者が chobittask に貼り付けます。",
    );
  } else {
    lines.push(
      `chobittask は ${url} のタブで開いています。`,
      `chobittask のページを操作できる場合は、ページ上で ${report} を実行してください。`,
      "操作できない場合は、報告内容を返答してください。依頼者が chobittask に貼り付けます。",
    );
  }
  return lines.join("\n");
}
