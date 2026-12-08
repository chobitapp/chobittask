/**
 * UI の変化を滑らかに見せるための共通部品。
 * 出入りする要素は消える動きを見せてから外し、一覧の並びが変わった時は各要素を元の位置から新しい位置へ動かす。
 * 動きを減らす設定の利用者には、どの部品も動かさずに即座に切り替える。
 */
import {
  Children,
  Component,
  cloneElement,
  createElement,
  type HTMLAttributes,
  isValidElement,
  type ReactElement,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

export const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";

export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export type PresenceState = "open" | "closing";

/**
 * show が false になってから ms だけ描画を続け、その間は state を "closing" にする。
 * CSS は data-state="closing" を見て消える動きを付ける。ms は CSS の動きの長さに合わせる。
 */
export function usePresence(show: boolean, ms: number): { mounted: boolean; state: PresenceState } {
  const [mounted, setMounted] = useState(show);
  if (show && !mounted) setMounted(true);
  useEffect(() => {
    if (show || !mounted) return;
    const t = setTimeout(() => setMounted(false), reducedMotion() ? 0 : ms);
    return () => clearTimeout(t);
  }, [show, mounted, ms]);
  return { mounted: show || mounted, state: show ? "open" : "closing" };
}

/**
 * 子要素を出し入れする。消える間は最後に表示した子要素を data-state="closing" を付けて残す。
 * 子要素は data-state を受け取れる 1 つの要素にする。
 */
export function Presence({
  show,
  ms = 160,
  children,
}: {
  show: boolean;
  ms?: number;
  children: ReactNode;
}) {
  const { mounted, state } = usePresence(show, ms);
  const last = useRef<ReactNode>(children);
  if (show) last.current = children;
  if (!mounted) return null;
  const child = Children.only(last.current);
  if (!isValidElement(child)) return null;
  return cloneElement(child as ReactElement<Record<string, unknown>>, { "data-state": state });
}

/** 高さを 0 から伸ばして出し、縮めて消す */
export function Collapse({
  show,
  children,
  className = "",
}: {
  show: boolean;
  children: ReactNode;
  className?: string;
}) {
  const { mounted, state } = usePresence(show, 220);
  const last = useRef<ReactNode>(children);
  if (show) last.current = children;
  if (!mounted) return null;
  return (
    <div className={`collapse ${className}`} data-state={state}>
      <div className="collapse-inner">{last.current}</div>
    </div>
  );
}

/**
 * 親要素の中で selector に合う要素の下へ、背景の板を滑らせて重ねる。
 * 選択中の項目が切り替わった時に、ハイライトが移動して見えるようにする。
 * 親要素は position を持ち、対象の要素の offsetParent になっている必要がある。
 */
export function SlidingThumb({ selector, className }: { selector: string; className: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const place = useRef<() => void>(() => {});

  place.current = () => {
    const thumb = ref.current;
    const host = thumb?.parentElement;
    if (!thumb || !host) return;
    const target = host.querySelector<HTMLElement>(selector);
    if (!target) {
      thumb.style.opacity = "0";
      return;
    }
    // 見えていなかった時は、前の位置から滑らせずにその場で出す
    const appearing = thumb.style.opacity !== "1";
    if (appearing) delete thumb.dataset.ready;
    thumb.style.opacity = "1";
    thumb.style.transform = `translate(${target.offsetLeft}px, ${target.offsetTop}px)`;
    thumb.style.width = `${target.offsetWidth}px`;
    thumb.style.height = `${target.offsetHeight}px`;
    if (appearing) {
      thumb.getBoundingClientRect();
      requestAnimationFrame(() => {
        if (ref.current) ref.current.dataset.ready = "";
      });
    }
  };

  useLayoutEffect(() => place.current());

  useEffect(() => {
    const host = ref.current?.parentElement;
    if (!host) return;
    // 文字の大きさの変更や幅の変化で項目の位置が変わった時に合わせ直す
    const ro = new ResizeObserver(() => place.current());
    ro.observe(host);
    for (const el of host.children) ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return <span ref={ref} className={`thumb ${className}`} aria-hidden="true" />;
}

/** 数が変わった時に、増えたら下から・減ったら上から数字を差し替える */
export function Count({ value, className }: { value: number | string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const prev = useRef(value);
  useLayoutEffect(() => {
    const before = prev.current;
    prev.current = value;
    if (before === value || !ref.current || reducedMotion()) return;
    const up = Number(value) > Number(before);
    ref.current.animate(
      [
        { transform: `translateY(${up ? 40 : -40}%)`, opacity: 0 },
        { transform: "none", opacity: 1 },
      ],
      { duration: 240, easing: EASE },
    );
  }, [value]);
  return (
    <span ref={ref} className={className}>
      {value}
    </span>
  );
}

type FlipProps = Omit<HTMLAttributes<HTMLElement>, "children"> & {
  as?: "div" | "nav" | "section";
  children: ReactNode;
  /** 変わったら別の画面に切り替わったとみなし、位置を補間せずに上から順に出す */
  flipKey?: string;
  /** 初めて描画した時も上から順に出す */
  staggerOnMount?: boolean;
  /** 位置を補間する向き。横に並ぶ一覧では both にする */
  axis?: "y" | "both";
  /** 新しく現れた要素の動き */
  enter?: Keyframe[];
  /** 消えた要素の動き */
  exit?: Keyframe[];
  /** 新しく現れた要素のうち、これに合うものは背景を一瞬光らせて、どこに入ったかを示す */
  flashSelector?: string;
};

type Snapshot = Map<string, { rect: DOMRect; el: HTMLElement; skip: boolean }>;

const DEFAULT_ENTER: Keyframe[] = [
  { opacity: 0, transform: "translateY(-6px) scale(0.98)" },
  { opacity: 1, transform: "none" },
];

const DEFAULT_EXIT: Keyframe[] = [
  { opacity: 1, transform: "none" },
  { opacity: 0, transform: "translateX(10px)" },
];

/**
 * data-flip 属性を持つ子孫を一覧の項目として扱い、描画のたびに出入りと位置の変化を動かす（FLIP）。
 * 同じ data-flip の要素は、別の場所で描き直されても同じ項目とみなすので、別の節へ移ったタスクも滑って移る。
 * DOM が書き換わる直前の位置を取る必要があり、関数コンポーネントにはその機会が無いため class で書く。
 */
export class FlipGroup extends Component<FlipProps> {
  private el: HTMLElement | null = null;

  private items(): HTMLElement[] {
    return this.el ? [...this.el.querySelectorAll<HTMLElement>("[data-flip]")] : [];
  }

  componentDidMount() {
    if (this.props.staggerOnMount) this.stagger();
  }

  getSnapshotBeforeUpdate(prev: FlipProps): Snapshot | null {
    if (!this.el || prev.flipKey !== this.props.flipKey || reducedMotion()) return null;
    const snap: Snapshot = new Map();
    for (const el of this.items()) {
      const id = el.dataset.flip;
      // ドラッグして離した行は、浮いている行（DragOverlay）が落ちる動きに任せる
      if (id) snap.set(id, { rect: el.getBoundingClientRect(), el, skip: el.matches(".dragging") });
    }
    return snap;
  }

  componentDidUpdate(prev: FlipProps, _state: unknown, snap: Snapshot | null) {
    if (prev.flipKey !== this.props.flipKey) {
      this.stagger();
      return;
    }
    if (!snap || !this.el) return;
    const vh = window.innerHeight;
    const seen = new Set<string>();
    for (const el of this.items()) {
      const id = el.dataset.flip;
      if (!id) continue;
      seen.add(id);
      const before = snap.get(id);
      // 動いている途中の位置も含めて測る。新しい動きは加算で重ねるので、途中で向きが変わっても跳ばない
      const r = el.getBoundingClientRect();
      if (!before) {
        if (r.bottom > 0 && r.top < vh) this.enter(el);
        continue;
      }
      if (before.skip) continue;
      const dy = before.rect.top - r.top;
      const dx = this.props.axis === "both" ? before.rect.left - r.left : 0;
      if (Math.abs(dy) < 1 && Math.abs(dx) < 1) continue;
      const offscreen = (t: number, b: number) => b < 0 || t > vh;
      if (offscreen(before.rect.top, before.rect.bottom) && offscreen(r.top, r.bottom)) continue;
      el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], {
        duration: 320,
        easing: EASE,
        composite: "add",
      });
    }
    for (const [id, { rect, el }] of snap) {
      if (!seen.has(id) && !el.isConnected) this.ghost(el, rect);
    }
  }

  private enter(el: HTMLElement) {
    el.animate(this.props.enter ?? DEFAULT_ENTER, { duration: 260, easing: EASE });
    const { flashSelector } = this.props;
    if (flashSelector && el.matches(flashSelector)) {
      el.classList.remove("flash");
      void el.offsetWidth;
      el.classList.add("flash");
      el.addEventListener("animationend", () => el.classList.remove("flash"), { once: true });
    }
  }

  /** React が外した要素をその場に置き直し、消える動きを見せてから取り除く */
  private ghost(el: HTMLElement, rect: DOMRect) {
    const host = this.el;
    // 完了の時のように、自分で消える動きを済ませた要素は置き直さない
    if (!host || el.classList.contains("leaving") || rect.height === 0) return;
    const h = host.getBoundingClientRect();
    el.classList.add("flip-ghost");
    el.removeAttribute("data-flip");
    Object.assign(el.style, {
      position: "absolute",
      top: `${rect.top - h.top - host.clientTop + host.scrollTop}px`,
      left: `${rect.left - h.left - host.clientLeft + host.scrollLeft}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      margin: "0",
      transform: "none",
    });
    host.appendChild(el);
    const a = el.animate(this.props.exit ?? DEFAULT_EXIT, {
      duration: 200,
      easing: "ease-out",
      fill: "forwards",
    });
    a.onfinish = () => el.remove();
  }

  /** 画面に見えている項目を上から少しずつ遅らせて出す */
  private stagger() {
    if (reducedMotion()) return;
    const vh = window.innerHeight;
    let i = 0;
    for (const el of this.items()) {
      const r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > vh) continue;
      el.animate(
        [
          { opacity: 0, transform: "translateY(8px)" },
          { opacity: 1, transform: "none" },
        ],
        { duration: 300, delay: Math.min(i, 12) * 18, easing: EASE, fill: "backwards" },
      );
      i++;
    }
  }

  render() {
    const {
      as = "div",
      children,
      flipKey: _k,
      staggerOnMount: _s,
      axis: _a,
      enter: _e,
      exit: _x,
      flashSelector: _f,
      ...rest
    } = this.props;
    return createElement(
      as,
      {
        ...rest,
        ref: (el: HTMLElement | null) => {
          this.el = el;
        },
      },
      children,
    );
  }
}

/**
 * 画面全体の見た目が一度に変わる操作を、前後の画面の重ね合わせで切り替える。
 * View Transitions に対応していないブラウザや、動きを減らす設定ではそのまま切り替える。
 */
export function withViewTransition(update: () => void) {
  if (!document.startViewTransition || reducedMotion()) {
    update();
    return;
  }
  // 続けて切り替えると前の遷移は飛ばされ、ready が拒否される。表示は新しい遷移が引き継ぐので無視してよい
  document.startViewTransition(update).ready.catch(() => {});
}
