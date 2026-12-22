/** 已按画面的显示比例缩放过的光标，热点和大小都是 CSS 像素。 */
export interface CursorShape {
  url: string;
  hx: number;
  hy: number;
}

export type Cursor = "default" | "none" | CursorShape;
type Point = Pick<MouseEvent, "clientX" | "clientY">;

// 还没有收到形状，或桌面模式下对方隐藏了光标：软件光标也要有一支看得见的箭头。
const ARROW: CursorShape = {
  url: `data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="24"><path d="M2 2v18l5-5 4 8 4-2-4-8h7Z" fill="white" stroke="black" stroke-width="1.5" stroke-linejoin="round"/></svg>',
  )}`,
  hx: 2, hy: 2,
};

/**
 * 每个画面（含弹出窗口）一份。通常交给系统画；一些显卡全屏时指针图像会停在原地，
 * 可改为在画面上方跟随本机鼠标绘制。不等网络、视频帧或 React，也不改变发给对方的输入。
 */
export class LocalCursor {
  private readonly screen: HTMLElement;
  private shape: Cursor | null = null;
  private software = false;
  private image: HTMLImageElement | null = null;
  private at: Point | null = null;

  constructor(screen: HTMLElement) {
    this.screen = screen;
  }

  set(shape: Cursor, software: boolean) {
    if (this.shape === shape && this.software === software) return;
    this.shape = shape;
    this.software = software;
    this.render();
  }

  /** 只记坐标，不持有事件。对方换光标或解除隐藏时，鼠标没动也能在原位显示。 */
  move(at: Point) {
    this.at = at;
    if (this.image) this.position(this.image, at);
    else if (this.software && this.shape !== "none") this.render();
  }

  /** 边缘滚动推回系统指针的异步结果可能晚于 pointerleave，不能把光标重新画出来。 */
  repoint(at: Point) {
    if (this.at) this.move(at);
  }

  leave() {
    this.at = null;
    if (this.image) this.render();
  }

  private render() {
    const { screen, shape, at } = this;
    if (!shape) return;
    if (!this.software || !at || shape === "none") {
      this.image?.remove();
      this.image = null;
      // 还不知道指针位置时不藏系统指针（例如刚切回窗口）。
      screen.style.cursor = typeof shape === "string" ? shape
        : this.software ? "default" : `url(${shape.url}) ${shape.hx} ${shape.hy}, default`;
      return;
    }
    const { url, hx, hy } = shape === "default" ? ARROW : shape;
    const img = this.image ?? screen.ownerDocument.createElement("img");
    img.src = url;
    img.style.left = `${-hx}px`;
    img.style.top = `${-hy}px`;
    if (!this.image) {
      img.className = "software-cursor";
      img.alt = "";
      img.draggable = false;
      this.position(img, at);
      screen.appendChild(img);
      this.image = img;
      screen.style.cursor = "none";
    }
  }

  private position(img: HTMLImageElement, at: Point) {
    img.style.transform = `translate3d(${at.clientX}px, ${at.clientY}px, 0)`;
  }
}

// 工具栏和远程画面是同级节点。全屏前就在会话上隐藏系统指针，
// 这样 WebView2 进入全屏的那一帧不会留下仍可见的硬件指针。
const HAND: CursorShape = {
  url: `data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="26" viewBox="0 0 24 26"><path fill="white" stroke="#111" stroke-width="1.4" stroke-linejoin="round" d="M7 14V3a2 2 0 0 1 4 0v7a1.9 1.9 0 0 1 3.8 0v1a1.9 1.9 0 0 1 3.8.4v1a1.8 1.8 0 0 1 3.5.7v3.3c0 3.3-2 5.2-2 7.5H9c0-3.3-6.9-8-7-10.2-.1-1.8 1.8-2.4 3.1-1.2Z"/><path d="M11 10v4m3.8-4v4m3.8-3v3" stroke="#111" stroke-linecap="round"/></svg>'
  )}`,
  hx: 9, hy: 1,
};

/** 只绘制本机界面上的光标。画面内的形状、热区及输入仍交给 RemoteInput。 */
export function attachSessionPointer(bar: HTMLElement) {
  const doc = bar.ownerDocument;
  const win = doc.defaultView!;
  const root = bar.closest<HTMLElement>(".session-view, .popout")!;
  const img = doc.createElement("img");
  img.className = "software-cursor chrome-pointer";
  img.alt = "";
  img.draggable = false;
  img.hidden = true;
  // 挂在 body 上，避免浮栏动画的 transform 和菜单的 overflow 改变定位或裁切。
  doc.body.appendChild(img);
  root.setAttribute("data-software-session", "");
  let current: CursorShape | undefined;
  const hide = () => { img.hidden = true; };
  const move = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    const el = e.target as Element;
    if (doc.pointerLockElement || el.closest(".remote-screen")) {
      hide();
      return;
    }
    const shape = el.closest('button:enabled, a[href], label, [role="button"], input:enabled, select:enabled') ? HAND : ARROW;
    if (current !== shape) {
      current = shape;
      img.src = shape.url;
    }
    img.style.transform = `translate3d(${e.clientX - shape.hx}px, ${e.clientY - shape.hy}px, 0)`;
    img.hidden = false;
  };
  const events = new win.AbortController();
  const signal = events.signal;
  for (const type of ["pointerover", "pointermove", "pointerdown"] as const) {
    root.addEventListener(type, move, { capture: true, passive: true, signal });
  }
  root.addEventListener("pointerleave", hide, { signal });
  root.addEventListener("pointercancel", hide, { signal });
  win.addEventListener("blur", hide, { signal });
  doc.addEventListener("visibilitychange", hide, { signal });
  doc.addEventListener("pointerlockchange", hide, { signal });
  return () => {
    events.abort();
    img.remove();
    root.removeAttribute("data-software-session");
  };
}
