// 换棋种（web/board-loading.js）里不碰真页面的那一半：createBoardSwap 的先后（抄一份 #wrap 淡到一半、改偏好、换、交叉淡入、兜底的线）、
// 「关」直接换、淡的时候又点了一下；CSS 里的时长和 JS 一致、动画都有尽头。页面上走一遍在 board-loading.dom.test.ts。
// 闲着时预热另外两种棋（createWarmup）：一次空闲一种、跳过正在下的、做完就不再排。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { HINT_MS, STILL_IN_MS, STILL_OUT_MS, SWAP_IN_MS, SWAP_OUT_MS, createBoardSwap, createWarmup } from "../web/board-loading.js";
import { createStills } from "../web/board-stills.js";

type El = {
  tag: string;
  className: string;
  kids: El[];
  attrs: Map<string, string>;
  cls: Set<string>;
  style: Record<string, string> & { setProperty(k: string, v: string): void };
  removed: boolean;
  width: number;
  height: number;
};
/** 够用的假 DOM：元素记下类名、属性、样式、子元素；画布能 getContext、drawImage。 */
function fakeDoc() {
  const made: El[] = [];
  let body: El & Record<string, unknown>;
  const el = (tag: string): El & Record<string, unknown> => {
    const style = {} as El["style"];
    style.setProperty = (k: string, v: string) => (style[k] = v);
    const e = {
      tag,
      kids: [] as El[],
      attrs: new Map<string, string>(),
      cls: new Set<string>(),
      style,
      removed: false,
      width: 0,
      height: 0,
      get className() {
        return [...e.cls].join(" ");
      },
      set className(v: string) {
        e.cls = new Set(v.split(" ").filter(Boolean));
      },
      classList: { add: (...cs: string[]) => cs.forEach((c) => e.cls.add(c)), remove: (...cs: string[]) => cs.forEach((c) => e.cls.delete(c)), contains: (c: string) => e.cls.has(c) },
      setAttribute: (k: string, v: string) => e.attrs.set(k, v),
      removeAttribute: (k: string) => e.attrs.delete(k),
      getAttribute: (k: string) => e.attrs.get(k) ?? null,
      append: (c: El) => e.kids.push(c),
      remove: () => (e.removed = true),
      get childElementCount() {
        return e.kids.length;
      },
      getContext: () => ({ drawImage: () => {} }),
      querySelectorAll: () => [],
      offsetLeft: 0,
      offsetTop: 0,
      offsetWidth: 900,
      offsetHeight: 700,
      // 抄一份：类名照抄（不带后面挂的），摆到它后面（这里记进 body，好查）
      cloneNode: () => {
        const c = el(tag);
        for (const k of e.cls) c.cls.add(k);
        return c;
      },
      after: (c: El) => body.kids.push(c),
    } as unknown as El & Record<string, unknown>;
    made.push(e);
    return e;
  };
  // eslint-disable-next-line prefer-const
  body = el("body");
  return { doc: { createElement: el, body } as never, body, made };
}
function fakeTimers() {
  let t = 0;
  let id = 0;
  const q = new Map<number, { at: number; fn: () => void }>();
  return {
    setTimeout: ((fn: () => void, ms: number) => (q.set(++id, { at: t + ms, fn }), id)) as never,
    clearTimeout: ((h: number) => q.delete(h)) as never,
    run(ms: number) {
      const end = t + ms;
      for (;;) {
        const next = [...q].filter(([, v]) => v.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        q.delete(next[0]);
        t = next[1].at;
        next[1].fn();
      }
      t = end;
    },
  };
}
const rect = { left: 100, top: 50, width: 600, height: 600 };

function setup({ reduced = false, kind = "xiangqi", ready = undefined as ((go: () => void) => void) | undefined } = {}) {
  const { doc, body, made } = fakeDoc();
  const timers = fakeTimers();
  const wrap = (doc as { createElement(t: string): El & Record<string, unknown> }).createElement("div");
  const log: string[] = [];
  const S = createBoardSwap({ wrap: wrap as never, board: () => rect, next: () => ({ kind, n: 15 }), reduced: () => reduced, timers, doc, ready });
  return { S, wrap, body, made, timers, log };
}

describe("换棋种：抄一份淡到一半、交叉淡入、兜底的线", () => {
  it("点下去：先抄一份 #wrap 盖着（抄的时候还是旧的样子），再改偏好；真的挂 bs-out（藏着）、aria-busy，兜底的线摆好；淡完换、交叉淡入，再过 SWAP_IN_MS 拿掉抄的那份", () => {
    const t = setup();
    t.wrap.cls.add("old");
    let swapped = 0;
    t.S.run(
      () => {
        // 改偏好的时候已经抄好了、真的已经藏着
        const g = t.body.kids.find((k) => k.cls.has("bs-ghost"));
        t.log.push(`before ghost=${!!g} out=${t.wrap.cls.has("bs-out")}`);
        t.wrap.cls.delete("old");
      },
      () => swapped++,
    );
    expect(t.log).toEqual(["before ghost=true out=true"]);
    const ghost = t.body.kids.find((k) => k.cls.has("bs-ghost"))!;
    expect(ghost.cls.has("old")).toBe(true);
    expect(ghost.cls.has("bs-out")).toBe(false);
    expect(ghost.attrs.get("aria-hidden")).toBe("true");
    expect(t.wrap.attrs.get("aria-busy")).toBe("true");
    const hint = t.body.kids.find((k) => k.cls.has("bs-hint"))!;
    expect(hint.style["--bs-wait"]).toBe(`${HINT_MS / 1000}s`);
    // 象棋：10 条横线 + 2 条边上的竖线 + 7 条竖线各断成两截
    expect(hint.kids.length).toBe(10 + 2 + 7 * 2);
    expect(t.S.busy).toBe(true);
    t.timers.run(SWAP_OUT_MS - 1);
    expect(swapped).toBe(0);
    t.timers.run(1);
    expect(swapped).toBe(1);
    expect(hint.removed).toBe(true);
    expect(ghost.cls.has("gone")).toBe(true);
    expect(t.wrap.cls.has("bs-out")).toBe(false);
    expect(t.wrap.cls.has("bs-in")).toBe(true);
    expect(t.wrap.attrs.has("aria-busy")).toBe(false);
    t.timers.run(SWAP_IN_MS);
    expect(t.wrap.cls.has("bs-in")).toBe(false);
    expect(ghost.removed).toBe(true);
  });

  it("上面盖着（入场）：摆好就算完，不等淡入，等着的马上叫", () => {
    const t = setup();
    let done = 0;
    t.S.run(() => {}, () => {}, true);
    t.S.after(() => done++);
    t.timers.run(SWAP_OUT_MS);
    // 盖着的那张还没盖严，先不揭
    expect(done).toBe(0);
    t.timers.run(300);
    expect(done).toBe(1);
    expect(t.wrap.cls.has("bs-in")).toBe(false);
    expect(t.body.kids.find((k) => k.cls.has("bs-ghost"))!.removed).toBe(true);
  });

  it("新盘摆完、光还没好（ready）：旧的照旧盖着；这时又点了别的，还是那一份盖着，只按后一下的揭开", () => {
    const gos: (() => void)[] = [];
    const t = setup({ ready: (go) => void gos.push(go) });
    const got: string[] = [];
    let done = 0;
    t.S.run(() => {}, () => got.push("go"));
    t.S.after(() => done++);
    t.timers.run(SWAP_OUT_MS);
    expect(got).toEqual(["go"]);
    expect([t.S.busy, t.wrap.cls.has("bs-out"), t.wrap.cls.has("bs-in")]).toEqual([true, true, false]);
    t.S.run(() => {}, () => got.push("xiangqi"));
    expect(t.body.kids.filter((k) => k.cls.has("bs-ghost")).length).toBe(1);
    gos[0]();
    expect(t.wrap.cls.has("bs-in")).toBe(false);
    t.timers.run(SWAP_OUT_MS);
    gos[1]();
    expect(got).toEqual(["go", "xiangqi"]);
    expect([t.S.busy, t.wrap.cls.has("bs-out"), t.wrap.cls.has("bs-in"), done]).toEqual([false, false, true, 0]);
    t.timers.run(SWAP_IN_MS);
    expect(done).toBe(1);
  });

  it("五子棋、围棋：n 条横线 n 条竖线", () => {
    const t = setup({ kind: "gomoku" });
    t.S.run(() => {}, () => {});
    expect(t.body.kids.find((k) => k.cls.has("bs-hint"))!.kids.length).toBe(30);
  });

  it("淡的时候又点了一下：只抄一份（最早的样子），before 照做，只换一次、换的是后点的那一下，线只留一份", () => {
    const t = setup();
    const got: string[] = [];
    t.S.run(() => got.push("b1"), () => got.push("go"));
    t.timers.run(SWAP_OUT_MS - 20);
    t.S.run(() => got.push("b2"), () => got.push("xiangqi"));
    expect(t.body.kids.filter((k) => k.cls.has("bs-ghost")).length).toBe(1);
    expect(t.body.kids.filter((k) => k.cls.has("bs-hint") && !k.removed).length).toBe(1);
    t.timers.run(SWAP_OUT_MS);
    expect(got).toEqual(["b1", "b2", "xiangqi"]);
    expect(t.body.kids.filter((k) => k.cls.has("bs-hint") && !k.removed).length).toBe(0);
  });

  it("换的时候出错：照样收掉藏着、aria-busy、兜底的线", () => {
    const t = setup();
    t.S.run(
      () => {},
      () => {
        throw new Error("x");
      },
    );
    expect(() => t.timers.run(SWAP_OUT_MS)).toThrow();
    expect(t.wrap.cls.has("bs-out")).toBe(false);
    expect(t.wrap.attrs.has("aria-busy")).toBe(false);
  });

  it("「关」：before、swap 直接同步做完，什么都不挂", () => {
    const t = setup({ reduced: true });
    const got: string[] = [];
    t.S.run(() => got.push("b"), () => got.push("s"));
    expect(got).toEqual(["b", "s"]);
    expect(t.wrap.cls.size).toBe(0);
    expect(t.body.kids.length).toBe(0);
  });

  /** 存好的画面 */
  const pic = (t: ReturnType<typeof setup>) => t.wrap.cloneNode as unknown as () => El;

  it("有存好的整桌画面：点下去只淡入它、桌面不藏不抄；淡完才摆，光好了淡没，再拿掉", () => {
    let go: (() => void) | null = null;
    const t = setup({ ready: (f) => (go = f) });
    const still = pic(t)();
    let swapped = 0;
    let after = 0;
    t.S.run(() => t.log.push("before"), () => swapped++, false, still as never);
    t.S.after(() => after++);
    expect(t.log).toEqual(["before"]);
    expect(t.body.kids).toEqual([still]);
    expect([still.cls.has("bs-still"), t.wrap.cls.has("bs-out")]).toEqual([true, false]);
    t.timers.run(STILL_IN_MS);
    // 还在淡的时候什么都不摆
    expect(swapped).toBe(0);
    t.timers.run(200);
    expect([swapped, still.cls.has("gone"), t.S.moving]).toEqual([1, false, true]);
    go!();
    expect(still.cls.has("gone")).toBe(true);
    // 桌面自己不再淡进来一遍
    expect(t.wrap.cls.has("bs-in")).toBe(false);
    expect([t.S.busy, t.S.moving, after]).toEqual([false, true, 0]);
    t.timers.run(STILL_OUT_MS);
    expect([still.removed, t.S.moving, after, t.wrap.className]).toEqual([true, false, 1, ""]);
  });

  it("画面还在淡入时又点了别的：新的盖上来重新计时，只摆最后那一种，垫着的都拿掉；那一种没有画面也照样摆在底下", () => {
    const t = setup();
    const [a, b] = [pic(t)(), pic(t)()];
    t.S.run(() => {}, () => t.log.push("a"), false, a as never);
    t.timers.run(300);
    t.S.run(() => {}, () => t.log.push("b"), false, b as never);
    t.timers.run(STILL_IN_MS);
    expect(t.log).toEqual([]);
    t.S.run(() => {}, () => t.log.push("c"));
    expect(t.body.kids.some((k) => k.cls.has("bs-hint"))).toBe(false);
    t.timers.run(2000);
    expect(t.log).toEqual(["c"]);
    expect([a.removed, b.removed, t.wrap.className, t.wrap.attrs.has("aria-busy")]).toEqual([true, true, "", false]);
  });

  it("整桌画面的存取：条件对得上才给，给了就没了；变了的清掉", () => {
    let light = "day";
    const s = createStills({ key: (k) => `${k}|${light}`, copy: () => ({}) as never });
    s.put("go");
    expect([s.has("go"), s.has("xiangqi")]).toEqual([true, false]);
    light = "night";
    expect(s.has("go")).toBe(false);
    s.prune();
    expect(s.size).toBe(0);
    s.put("go");
    expect(s.take("go")).not.toBeNull();
    expect(s.take("go")).toBeNull();
  });

  it("CSS：淡到一半 0.5、时长和 JS 一致（缓入缓出），兜底的线等 --bs-wait；抄的那份里不重播动画；没有 infinite", () => {
    const css = readFileSync(join(__dirname, "..", "web", "css", "board.css"), "utf8");
    const block = css.slice(css.indexOf("#wrap.bs-out {"));
    expect(block).toMatch(new RegExp(`\\.bs-ghost \\{[^}]*animation: bs-dim 0.3s ease-in-out both;`));
    expect(block).toMatch(new RegExp(`#wrap\\.bs-in \\{\\s*animation: bs-rise ${SWAP_IN_MS / 1000}s ease-in-out both;`));
    expect(block).toMatch(new RegExp(`\\.bs-ghost\\.gone \\{\\s*animation:\\s*bs-dim 0.3s ease-in-out both,\\s*bs-gone ${SWAP_IN_MS / 1000}s ease-in-out both;`));
    expect(block).toMatch(/@keyframes bs-dim \{[^@]*to \{\s*opacity: 0\.5;/);
    expect(block).toMatch(new RegExp(`bs-rise ${STILL_IN_MS / 1000}s ease-in-out both;\\s*will-change`));
    expect(block).toMatch(new RegExp(`\\.bs-still\\.gone[^}]*bs-gone ${STILL_OUT_MS / 1000}s`));
    expect(block).toMatch(/\.bs-ghost \* \{\s*animation: none !important;/);
    expect(block).toMatch(new RegExp(`--bs-wait: ${HINT_MS / 1000}s;`));
    expect(block).not.toMatch(/infinite/);
  });
});

describe("闲着时预热另外两种棋", () => {
  function setup(cur = "gomoku") {
    const q: (() => void)[] = [];
    const did: string[] = [];
    let hide = false;
    const shows: (() => void)[] = [];
    const W = createWarmup({
      kinds: ["gomoku", "go", "xiangqi"],
      current: () => cur,
      warm: (k) => did.push(k),
      idle: (fn) => q.push(fn),
      hidden: () => hide,
      onShow: (fn) => shows.push(fn),
    });
    const tick = () => q.shift()?.();
    return { W, q, did, tick, shows, setHide: (v: boolean) => (hide = v), setCur: (k: string) => (cur = k) };
  }

  it("一次空闲一种，跳过正在下的；做完就不再排，再 start 也不重来", () => {
    const t = setup();
    expect(t.q.length).toBe(0);
    t.W.start();
    expect(t.q.length).toBe(1);
    t.tick();
    expect(t.did).toEqual(["go"]);
    expect(t.q.length).toBe(1);
    t.tick();
    expect(t.did).toEqual(["go", "xiangqi"]);
    expect(t.q.length).toBe(0);
    expect(t.W.done).toBe(true);
    t.W.start();
    expect(t.q.length).toBe(0);
  });

  it("中途换到了还没预热的那一种：那一种不再做", () => {
    const t = setup();
    t.W.start();
    t.tick();
    t.setCur("xiangqi");
    t.tick();
    expect(t.did).toEqual(["go"]);
    expect(t.q.length).toBe(0);
  });

  it("窗口藏着：不做、不排空闲，等露出来再排", () => {
    const t = setup();
    t.setHide(true);
    t.W.start();
    t.tick();
    expect(t.did).toEqual([]);
    expect(t.q.length).toBe(0);
    expect(t.shows.length).toBe(1);
    t.setHide(false);
    t.shows[0]();
    t.tick();
    expect(t.did).toEqual(["go"]);
  });

  it("预热出错也接着排下一种", () => {
    const q: (() => void)[] = [];
    const did: string[] = [];
    const W = createWarmup({ kinds: ["gomoku", "go", "xiangqi"], current: () => "gomoku", warm: (k) => { did.push(k); if (k === "go") throw new Error("x"); }, idle: (fn) => q.push(fn), hidden: () => false });
    W.start();
    expect(() => q.shift()!()).toThrow();
    q.shift()!();
    expect(did).toEqual(["go", "xiangqi"]);
  });
});
