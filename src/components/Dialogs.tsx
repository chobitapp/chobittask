import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { getModelContext } from "../lib/ai";
import { actions, store } from "../lib/app";
import { FONT_SIZES, setFontSize, useFontSize } from "../lib/prefs";
import { parseData } from "../lib/storage";
import { dismissToast, showToast, subscribeToasts, type Toast } from "../lib/toast";
import { Icon } from "./Icon";
import { FlipGroup, SlidingThumb, usePresence, withViewTransition } from "./Motion";

/** 閉じる動きの長さ。styles.css の modal-out と合わせる */
const MODAL_EXIT_MS = 180;

export function Modal({
  open,
  onClose,
  children,
  className = "",
  label,
}: {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  className?: string;
  label: string;
}) {
  const { mounted, state } = usePresence(open, MODAL_EXIT_MS);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, onClose]);
  if (!mounted) return null;
  return (
    <>
      <div className="backdrop" data-state={state} onClick={onClose} aria-hidden="true" />
      <div
        className="modal-wrap"
        data-state={state}
        onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      >
        <div
          className={`modal ${className}`}
          data-state={state}
          role="dialog"
          aria-modal="true"
          aria-label={label}
        >
          {children}
        </div>
      </div>
    </>
  );
}

const SHORTCUTS: [string, string][] = [
  ["タスクを追加", "q"],
  ["検索", "/"],
  ["下 / 上のタスクを選ぶ", "j / k"],
  ["詳細を開く", "Enter"],
  ["完了にする", "e"],
  ["期日を今日 / 明日に", "t / m"],
  ["期日を選ぶ", "s"],
  ["優先度", "1〜4"],
  ["AI に依頼 / 自分に戻す", "i"],
  ["上下に移動", "⌥ ↑ / ↓"],
  ["削除", "Delete"],
  ["元に戻す", "z / ⌘Z"],
  ["受信箱 / 今日 / 近日予定", "g i / g t / g u"],
  ["全タスク", "g l"],
  ["AI に依頼 / 完了済み", "g a / g c"],
  ["メニューの開閉", "["],
  ["閉じる", "Esc"],
];

export function HelpDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} className="panel" label="キーボードショートカット">
      <button type="button" className="icon-btn close" aria-label="閉じる" onClick={onClose}>
        <Icon name="close" />
      </button>
      <h2>キーボードショートカット</h2>
      <div className="shortcuts">
        {SHORTCUTS.map(([label, key]) => (
          <div key={label}>
            <span>{label}</span>
            <kbd>{key}</kbd>
          </div>
        ))}
      </div>
      <h3>クイック追加の書き方</h3>
      <p>
        タスク名に続けて書くと自動で読み取ります。
        <br />
        日付: 今日 / 明日 / 金曜 / 来週水曜 / 12/25 / 3日後　時刻: 15時 / 午後3時半 / 10:30
        <br />
        繰り返し: 毎日 / 平日 / 毎週月・木 / 毎月25日 / 隔週　その他: #プロジェクト / p1〜p4 / @ai
      </p>
    </Modal>
  );
}

const JS_STEPS = `ページ上の JavaScript で window.chobittask を使ってください。
まず await chobittask.help() を実行して使い方を確認し、
await chobittask.listAiRequests() で私が AI に依頼したタスクを取得して、順番に対応してください。
着手したら chobittask.start(id)、終わったら chobittask.report(id, "やったことと結果") で報告してください。`;

/**
 * ブラウザを操作できる AI に渡す指示文。
 * WebMCP が使えるのは今は Chrome だけなので、このブラウザで有効な時だけ Chrome と WebMCP のことを書く。
 * どの手段でタブを操作するかは AI の環境で決まるため、WebMCP が使えない AI 向けに window.chobittask の手順も残す。
 * url を書かないと、AI はどのタブを操作すればよいか分からない。
 */
function agentPrompt(url: string, webmcp: boolean): string {
  if (!webmcp) return `${url} で chobittask（タスク管理アプリ）のタブを開いています。${JS_STEPS}`;
  return `Chrome で ${url} の chobittask（タスク管理アプリ）のタブを開いています。このページは WebMCP（document.modelContext）でタスクを操作するツールを公開しています。
WebMCP のツールを使える場合（Chrome DevTools MCP の list_webmcp_tools と execute_webmcp_tool など）は、それを使ってください。
chobittask_list_ai_requests で私が AI に依頼したタスクを取得して、順番に対応してください。
着手したら chobittask_start_ai_task、終わったら chobittask_report_ai_task でやったことと結果を報告してください。

WebMCP のツールを使えない場合は、${JS_STEPS}`;
}

export function SettingsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} className="panel" label="設定と AI 連携">
      <SettingsContent onClose={onClose} />
    </Modal>
  );
}

/** 開くたびに「コピーしました」などの一時的な状態を戻すため、Modal の中で作り直す */
function SettingsContent({ onClose }: { onClose: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false);
  const webmcp = !!getModelContext();
  const prompt = agentPrompt(location.origin, webmcp);
  const fontSize = useFontSize();

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(store.getData(), null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `chobittask-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importJson = async (file: File) => {
    try {
      const data = parseData(await file.text());
      if (!data.tasks.length && !data.projects.length) throw new Error("empty");
      actions.importData(data);
      onClose();
    } catch {
      showToast("読み込めないファイルです");
    }
  };

  return (
    <>
      <button type="button" className="icon-btn close" aria-label="閉じる" onClick={onClose}>
        <Icon name="close" />
      </button>
      <h2>設定・AI 連携</h2>

      <h3>文字の大きさ</h3>
      <p>画面全体の文字の大きさを選べます。この端末だけの設定です。</p>
      <div className="seg">
        <SlidingThumb selector=".on" className="seg-thumb" />
        {FONT_SIZES.map((f) => (
          <button
            key={f.value}
            type="button"
            aria-pressed={fontSize === f.value}
            className={fontSize === f.value ? "on" : ""}
            onClick={() =>
              // 画面全体の文字が一度に変わるので、前後の画面を重ねて切り替える
              withViewTransition(() => flushSync(() => setFontSize(f.value)))
            }
          >
            {f.label}
          </button>
        ))}
      </div>

      <h3>AI にタスクを任せる</h3>
      <p>
        タスクに <code>@ai</code> を付けるか、担当を「AI」にすると AI への依頼になります。AI
        は依頼を読み取り、作業して報告を書き戻します。報告が届くと「AI
        に依頼」に「確認」と表示されます。
      </p>
      <p>
        <strong>ブラウザを操作できる AI</strong>（Claude in Chrome、Chrome DevTools MCP をつないだ
        Claude Code など）には、このタブで次のように頼んでください。
      </p>
      <div className="codebox">{prompt}</div>
      <div className="row" style={{ marginTop: 8 }}>
        <button
          type="button"
          className="btn"
          onClick={async () => {
            await navigator.clipboard.writeText(prompt);
            setCopied(true);
          }}
        >
          <Icon
            key={copied ? "check" : "copy"}
            name={copied ? "check" : "copy"}
            size={14}
            className={copied ? "pop-in" : undefined}
          />
          {copied ? "コピーしました" : "指示文をコピー"}
        </button>
        <a className="btn ghost" href="/llms.txt" target="_blank" rel="noreferrer">
          AI 向けの説明（llms.txt）
        </a>
      </div>
      <p>
        <strong>WebMCP</strong> に対応したブラウザでは、AI がツールとしてタスクを直接操作できます（
        {webmcp ? "このブラウザは対応しています" : "このブラウザは未対応です"}）。 チャットの AI
        には、タスク詳細の「依頼文をコピー」で依頼文を渡せます。
      </p>

      <h3>データ</h3>
      <p>
        タスクはこのブラウザの中だけに保存されています。他の端末との同期は Google
        ログイン機能で対応予定です。
      </p>
      <div className="row">
        <button type="button" className="btn" onClick={exportJson}>
          <Icon name="download" size={14} />
          書き出す（JSON）
        </button>
        <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
          <Icon name="upload" size={14} />
          読み込む
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) importJson(f);
            e.target.value = "";
          }}
        />
      </div>
    </>
  );
}

const TOAST_ENTER: Keyframe[] = [
  { opacity: 0, transform: "translateY(14px) scale(0.96)" },
  { opacity: 1, transform: "none" },
];
const TOAST_EXIT: Keyframe[] = [
  { opacity: 1, transform: "none" },
  { opacity: 0, transform: "translateY(8px) scale(0.96)" },
];

export function Toasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  useEffect(() => subscribeToasts(setToasts), []);
  return (
    <FlipGroup className="toasts" aria-live="polite" enter={TOAST_ENTER} exit={TOAST_EXIT}>
      {toasts.map((t) => (
        <div className="toast" key={t.id} data-flip={t.id}>
          <span>{t.message}</span>
          {t.undoId !== undefined && (
            <button
              type="button"
              onClick={() => {
                dismissToast(t.id);
                actions.undo(t.undoId);
              }}
            >
              元に戻す
            </button>
          )}
          <button
            type="button"
            className="x"
            aria-label="閉じる"
            onClick={() => dismissToast(t.id)}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      ))}
    </FlipGroup>
  );
}
