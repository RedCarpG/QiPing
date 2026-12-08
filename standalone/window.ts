// 单独运行（docs/standalone.md §2.2）：页面上的 window.cirra，打包成 standalone-dist/_/window.js（web/index.html 本来就引这个地址；
// 在 Cirra 里它是主线给的小库）。普通脚本，在 main.js 之前跑完：
//   · send / onMessage：直连同一页里的后台（backend.ts，随后用 import() 载进来；后台没好之前页面发的先排着）
//   · drag：网页里什么都不做；close：回到「新局」页（关浏览器标签由你自己）
//     桌面版（Tauri，docs/standalone.md §19）：drag(el) 在 el 的空处按下就交给系统拖窗（startDragging），
//     按钮、输入框、链接、data-no-drag 的上面不拖（照 Cirra 主线 plugin-window/window.js）；close 先叫后台封盘、存完（beforeClose）再真关窗。
//     窗口右上角没有系统的 ×（无边框，和 Cirra 里一样），Alt+F4、任务栏关也走同一路（onCloseRequested）
//   · onPause / onResume：页面切到后台（visibilitychange）时停、回来时接着
//   · 深浅色跟系统（prefers-color-scheme → <html data-theme>），在 Cirra 里是主线的 window.js 设的
//   · 存档读不出来、存不了：页面底下出一行小提示（problems）
//   · 同一个浏览器只让一个标签页接后台（Web Locks，锁名 qiping-standalone）：第二页盖一层纸「已经在另一个标签页里开着」，
//     先不载后台；那一页关了（锁放了）这里自己接上，从 IndexedDB 重新读（以前两页各存各的，后存的盖掉先存的，§12.4）
//   · 界面上不出现「她」，换成「对手」（wording.ts，docs/standalone.md §22）
//   · 手机竖着拿时盖一层纸请人横过来（rotate.ts；只在网页版，桌面版不用）
//   · 注册离线缓存 sw.js（PWA，standalone/pwa.mjs 生成；docs/standalone.md §17）
// 页面代码（web/）不知道自己在哪跑：这里只用 DOM 上公开的东西（菜单里的「新局」按钮）。

/* eslint-disable @typescript-eslint/no-explicit-any */
declare const window: any;
declare const document: any;
declare const location: any;
declare const navigator: any;

import { installRotateHint } from "./rotate.js";
import { installOpponentWording } from "./wording.js";

type Fn<T = void> = (a: T) => void;

export interface Bridge {
  /** 后台接上：之前排着的页面消息一起交过去。 */
  attach(toBackend: Fn<unknown>): void;
  /** 后台发给页面的。 */
  deliver(data: unknown): void;
  /** 出一条 ⚠（text 为 null 是这一条好了）。 */
  problem(key: string, text: string | null, hint?: string): void;
  /** 现在显示的提示（测试看）。 */
  problems(): Record<string, string>;
  /** 后台载好了、开了第一局（测试等这个）。 */
  ready: boolean;
  /** 马上把存档存回 IndexedDB（后台接上后才有）。 */
  flush?: () => Promise<void>;
  /** 桌面版关窗前：封盘、记录写完、存回文件夹（后台接上后才有）。 */
  beforeClose?: () => Promise<void>;
}

/** 拖窗时不拖的：按钮、输入框、链接这些点得动的，和标了 data-no-drag 的（棋盘那一块）。 */
export const NO_DRAG = 'button, input, select, textarea, a[href], label, summary, [contenteditable=""], [contenteditable="true"], [role="button"], [role="slider"], [data-no-drag]';

/** 桌面版的窗口（window.__TAURI__.window.getCurrentWindow()），网页里是 null。 */
export interface TauriWin {
  startDragging(): Promise<void>;
  close(): Promise<void>;
  onCloseRequested(fn: (e: { preventDefault(): void }) => Promise<void> | void): Promise<unknown>;
}

/** 关窗前最多等这么久（存档卡住也要关得掉；日记已经同步记下了）。 */
export const CLOSE_WAIT_MS = 3000;

/** 桌面版的 drag、close（单独拿出来好测）。 */
export function desktopWindow(win: TauriWin, bridge: Pick<Bridge, "beforeClose">, wait = CLOSE_WAIT_MS) {
  win
    .onCloseRequested(async () => {
      // 不 preventDefault：这个函数走完 Tauri 自己关（destroy）
      const done = bridge.beforeClose?.().catch((e: unknown) => console.error("[棋枰] 关窗前没存完", e));
      await Promise.race([done, new Promise((r) => setTimeout(r, wait))]);
    })
    .catch((e: unknown) => console.error("[棋枰] 接不上关窗", e));
  return {
    drag(el: any) {
      el?.addEventListener?.("mousedown", (e: any) => {
        if (e.button !== 0 || e.defaultPrevented) return;
        if (e.target?.closest?.(NO_DRAG)) return;
        void win.startDragging().catch((err: unknown) => console.warn("[棋枰] 拖不动窗口", err));
      });
    },
    close() {
      void win.close().catch((e: unknown) => console.error("[棋枰] 关不掉窗口", e));
    },
  };
}

(() => {
  if (window.__qipingStandalone) return;
  const queue: unknown[] = [];
  let toBackend: Fn<unknown> | null = null;
  const pageFns = new Set<Fn<unknown>>();
  const pauseFns = new Set<() => void>();
  const resumeFns = new Set<() => void>();
  const shown = new Map<string, string>();

  // ── 深浅色 ──
  const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
  const theme = () => document.documentElement.setAttribute("data-theme", mq?.matches ? "dark" : "light");
  theme();
  mq?.addEventListener?.("change", theme);

  // ── 她 → 对手（页面上显示的字） ──
  installOpponentWording(document, window.MutationObserver);

  // ── 小提示：一行字贴在页面底下，点一下收起 ──
  let note: any = null;
  const renderNote = () => {
    const text = [...shown.values()].join("　");
    if (!text) return void (note && (note.hidden = true));
    if (!note) {
      note = document.createElement("div");
      note.id = "standalone-note";
      note.setAttribute("role", "status");
      note.style.cssText =
        "position:fixed;left:50%;bottom:8px;transform:translateX(-50%);z-index:2147483647;max-width:min(92vw,560px);padding:4px 12px;border-radius:6px;font:13px/1.5 system-ui,sans-serif;background:rgba(60,40,20,.88);color:#fff;cursor:pointer";
      note.title = "点一下收起";
      note.addEventListener("click", () => (note.hidden = true));
      (document.body ?? document.documentElement).appendChild(note);
    }
    note.textContent = `⚠ ${text}`;
    note.hidden = false;
  };

  const bridge: Bridge = {
    ready: false,
    attach(fn) {
      toBackend = fn;
      for (const m of queue.splice(0)) fn(m);
    },
    deliver(data) {
      for (const fn of pageFns) fn(data);
    },
    problem(key, text, hint) {
      if (text === null) shown.delete(key);
      else shown.set(key, hint ? `${text}（${hint}）` : text);
      if (document.body) renderNote();
      else document.addEventListener("DOMContentLoaded", renderNote, { once: true });
    },
    problems: () => Object.fromEntries(shown),
  };
  window.__qipingStandalone = bridge;

  /** 「关掉」：回到新局页（菜单里那一项；菜单没开先开）。 */
  const toNewGame = () => {
    const btn = () => document.querySelector('#menu [data-go="new"]');
    if (document.getElementById("menu")?.hidden) document.getElementById("menubtn")?.click();
    btn()?.click();
  };

  // 桌面版（Tauri 的窗口里，withGlobalTauri 给了 window.__TAURI__）
  const tauriWin: TauriWin | null = window.__TAURI__?.window?.getCurrentWindow?.() ?? null;
  const desktop = tauriWin ? desktopWindow(tauriWin, bridge) : null;

  window.cirra = {
    send(data: unknown) {
      if (toBackend) toBackend(data);
      else queue.push(data);
    },
    onMessage(fn: Fn<unknown>) {
      pageFns.add(fn);
      return () => pageFns.delete(fn);
    },
    drag: desktop ? desktop.drag : () => {},
    close: desktop ? desktop.close : toNewGame,
    onPause(fn: () => void) {
      pauseFns.add(fn);
      return () => pauseFns.delete(fn);
    },
    onResume(fn: () => void) {
      resumeFns.add(fn);
      return () => resumeFns.delete(fn);
    },
  };

  document.addEventListener("visibilitychange", () => {
    for (const fn of document.visibilityState === "hidden" ? pauseFns : resumeFns) fn();
  });

  // 后台（插件那一半 + 内存文件系统 + IndexedDB）：和这个文件放在一起
  const here = document.currentScript?.src ?? new URL("_/window.js", location.href).href;
  const loadBackend = () =>
    import(/* @vite-ignore */ new URL("backend.js", here).href).catch((e: unknown) => {
      console.error("[棋枰] 后台载不进来", e);
      bridge.problem("backend", "棋枰的后台载不进来，存档和她说话都用不了", "看看浏览器控制台");
    });

  // ── 一个浏览器只开一份：第二个标签页等着 ──
  let cover: any = null;
  const showCover = () => {
    cover = document.createElement("div");
    cover.id = "standalone-busy";
    cover.setAttribute("role", "alertdialog");
    cover.setAttribute("aria-live", "assertive");
    cover.style.cssText =
      "position:fixed;inset:0;z-index:2147483646;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:24px;text-align:center;font:15px/1.7 system-ui,sans-serif;" +
      // 深浅色跟页面（同 theme.css 的宣纸 / 旧纸）
      (mq?.matches ? "background:rgba(24,21,17,.94);color:#e9e0cc" : "background:rgba(240,232,215,.94);color:#3c2814");
    const b = document.createElement("b");
    b.textContent = "棋枰已经在另一个标签页里开着。";
    const p = document.createElement("span");
    p.textContent = "同一盘棋、同一份存档只能在一处下。那一页关了，这里会自己接上。";
    cover.append(b, p);
    (document.body ?? document.documentElement).appendChild(cover);
  };
  const locks = navigator.locks;
  if (!locks?.request) loadBackend();
  else
    void locks
      .request("qiping-standalone", { ifAvailable: true }, (lock: unknown) => {
        // 锁一直拿着（不 resolve），页面关了浏览器才放
        if (lock) return loadBackend().then(() => new Promise(() => {}));
        if (document.body) showCover();
        else document.addEventListener("DOMContentLoaded", showCover, { once: true });
        return locks.request("qiping-standalone", () => {
          document.removeEventListener("DOMContentLoaded", showCover);
          cover?.remove();
          cover = null;
          return loadBackend().then(() => new Promise(() => {}));
        });
      })
      .catch((e: unknown) => {
        console.error("[棋枰] 拿不到标签页的锁，照常开", e);
        void loadBackend();
      });

  // ── 手机竖着拿：请人横过来（网页版才有；桌面版是电脑窗口） ──
  if (!desktop) {
    const rotate = () => installRotateHint(window, document);
    if (document.body) rotate();
    else document.addEventListener("DOMContentLoaded", rotate, { once: true });
  }

  // ── 离线缓存（http 本机地址、https 才有；file:// 没有；桌面版不装，离线缓存是给网页版的） ──
  if (!desktop) navigator.serviceWorker?.register(new URL("../sw.js", here).href).catch((e: unknown) => console.warn("[棋枰] 离线缓存没装上", e));
})();
