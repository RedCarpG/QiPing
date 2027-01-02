// 页面测试（*.dom.test.ts）共用的搭建（让页面测试跑快、机器忙时不抖）。只管搭建，不管断言。

import { createRequire } from "node:module";

// 服务器、假宿主在 screens/serve.mjs（截图脚本也用），这里转一手，页面测试照旧从 dom-setup 拿。
export { FAKE_CIRRA, listenSafe, readWeb, serveWeb } from "./screens/serve.mjs";

type Clocked = { clock: { install(o?: { time?: Date }): Promise<void>; pauseAt(t: Date): Promise<void> } };

/**
 * 装上 Playwright 的假时钟、停在 at（在 goto 之前叫）：之后时间只在 runFor 里走。
 * 以前是装在 at 前 1 秒、再 pauseAt(at)：机器忙时装和停之间真时间过去了 1 秒多，pauseAt 报「Cannot fast-forward to the past」。
 * 现在装在 at 前 60 秒：页面还没打开（about:blank，没有定时器），停下来的时刻和以前一样是 at。
 */
export async function pauseClock(page: Clocked, at: Date): Promise<void> {
  await page.clock.install({ time: new Date(at.getTime() - 60_000) });
  await page.clock.pauseAt(at);
}

/**
 * 假时钟管不到动画（WAAPI、CSS 动画）的时间轴，慢机器上它照真时间走、测到哪一刻说不准。
 * 停住整页的动画时间轴，要看哪一刻就自己拨 currentTime 或 finish()。只有 Chromium 能用。
 */
export async function freezeAnimations(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Animation.enable");
  await cdp.send("Animation.setPlaybackRate", { playbackRate: 0 });
}

/**
 * 页面测试默认关光影（开发、测试、截图时和光影无关的一律关掉，只有测光影或截光影效果时才开；产品默认值 live 不改）。
 * 各文件发给页面的偏好里打头展开它（{ ...NO_LIGHT, ... }），测光影的那几条自己写 lighting: "live" 盖过去。
 * lighting.dom、feel-e6 整个文件测光影，不用它。
 */
export const NO_LIGHT = { lighting: "off" } as const;

/**
 * 固定画面（web/stage.js）：整页按 1600 × 900 排、用 zoom 缩放到窗口。页面里量到的坐标（getBoundingClientRect）
 * 是缩放前的，page.mouse 要的是窗口坐标：乘上这个数再点。窗口正好 1600 × 900 时是 1。
 */
export async function stageScale(page: Pick<Page, "evaluate">): Promise<number> {
  return page.evaluate(() => (globalThis as unknown as { __qipingStage?: { k(): number } }).__qipingStage?.k() ?? 1);
}

/**
 * 关掉固定画面（在 goto 之前叫）：按真实窗口尺寸排。测「窗口多大怎么排」的那几条用，
 * 它们测的是 ?stage=0 时的排法（固定画面开着时页面看到的窗口总是至少 1600 × 900，走不到窄窗口那几支）。
 */
export async function stageOff(page: Pick<Page, "addInitScript">): Promise<void> {
  await page.addInitScript(() => {
    try {
      (globalThis as unknown as { localStorage: { setItem(k: string, v: string): void } }).localStorage.setItem("qiping-stage", "0");
    } catch {
      // 拿不到 localStorage 就算了
    }
  });
}

/** 这个浏览器开的每一页都关掉固定画面（stageOff）：整个文件测按窗口尺寸排的时候用。 */
export function stageOffBrowser(b: Browser): Browser {
  return {
    newPage: async (o?: unknown) => {
      const p = await b.newPage(o);
      await stageOff(p);
      return p;
    },
    newContext: (o?: unknown) => b.newContext(o),
    close: () => b.close(),
  };
}

/**
 * 页面测试用到的那一截 Playwright 页面（playwright 不在依赖里，类型自己写；只写这些测试用到的）。
 * page.evaluate 里的函数在页面里跑，各文件照旧自己 declare window / document。
 */
export type Box = { x: number; y: number; width: number; height: number };
export type Page = {
  goto(u: string): Promise<unknown>;
  reload(): Promise<unknown>;
  evaluate<T, A = unknown>(fn: ((a: A) => T) | string, arg?: A): Promise<T>;
  waitForFunction<A = unknown>(fn: ((a: A) => unknown) | string, arg?: A, o?: unknown): Promise<unknown>;
  /** "download" 回下载（suggestedFilename、path），"filechooser" 回选文件框（setFiles），"load" 什么都不用。 */
  waitForEvent(e: string, o?: unknown): Promise<{ suggestedFilename(): string; path(): Promise<string>; setFiles(f: string): Promise<void> }>;
  addInitScript<A = unknown>(fn: ((a: A) => void) | string, arg?: A): Promise<void>;
  click(sel: string): Promise<void>;
  dblclick(sel: string): Promise<void>;
  focus(sel: string): Promise<void>;
  isVisible(sel: string): Promise<boolean>;
  isDisabled(sel: string): Promise<boolean>;
  textContent(sel: string): Promise<string | null>;
  getAttribute(sel: string, a: string): Promise<string | null>;
  locator(sel: string): { boundingBox(): Promise<Box | null> };
  $(sel: string): Promise<{ boundingBox(): Promise<Box> }>;
  keyboard: { press(k: string): Promise<void>; type(text: string): Promise<void> };
  inputValue(sel: string): Promise<string>;
  hover(sel: string): Promise<void>;
  mouse: { move(x: number, y: number, o?: { steps?: number }): Promise<void>; click(x: number, y: number): Promise<void>; down(): Promise<void>; up(): Promise<void> };
  clock: { install(o?: unknown): Promise<void>; pauseAt(t: Date): Promise<void>; runFor(ms: number): Promise<void>; fastForward(ms: number): Promise<void> };
  emulateMedia(o: { reducedMotion: "reduce" | "no-preference" }): Promise<void>;
  setViewportSize(o: { width: number; height: number }): Promise<void>;
  on(ev: "pageerror", fn: (e: Error) => void): void;
  close(o?: { runBeforeUnload?: boolean }): Promise<void>;
  context(): { newCDPSession(p: Page): Promise<{ send(m: string, a?: unknown): Promise<unknown> }> };
};
export type Context = { newPage(): Promise<Page>; setOffline(b: boolean): Promise<void>; close(): Promise<void> };
export type Browser = { newPage(o?: unknown): Promise<Page>; newContext(o?: unknown): Promise<Context>; close(): Promise<void> };

/** 装了 Playwright 就是它，没装（CI）是 null：describe.skipIf(!pw) 整组跳过。 */
export const pw: { chromium: { launch(o?: unknown): Promise<Browser> } } | null = (() => {
  try {
    return createRequire(import.meta.url)("playwright");
  } catch {
    return null;
  }
})();
