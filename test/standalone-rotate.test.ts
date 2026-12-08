// 网页版手机竖着拿时请人横过来（standalone/rotate.ts）：什么时候盖、什么时候收、试着锁横屏。假的 matchMedia、document，不要浏览器。
import { describe, expect, it, vi } from "vitest";
import { installRotateHint, PORTRAIT_TOUCH, ROTATE_TITLE, tryLockLandscape } from "../standalone/rotate.js";

function fakeNode(tag: string) {
  const n: any = {
    tag,
    hidden: false,
    style: {} as Record<string, string>,
    attrs: {} as Record<string, string>,
    children: [] as any[],
    textContent: "",
    innerHTML: "",
    setAttribute(k: string, v: string) {
      n.attrs[k] = v;
    },
    append(...c: any[]) {
      n.children.push(...c);
    },
    appendChild(c: any) {
      n.children.push(c);
    },
  };
  return n;
}

function fakeEnv(matches: boolean, lock?: (o: string) => Promise<void>) {
  const listeners: (() => void)[] = [];
  const mq = {
    matches,
    addEventListener: (_t: string, fn: () => void) => listeners.push(fn),
  };
  const queries: string[] = [];
  const win = {
    matchMedia: (q: string) => (queries.push(q), mq),
    screen: lock ? { orientation: { lock } } : {},
  };
  const body = fakeNode("body");
  const doc = { body, createElement: fakeNode };
  const flip = (m: boolean) => {
    mq.matches = m;
    for (const fn of listeners) fn();
  };
  return { win, doc, body, queries, flip };
}

describe("请人横过来（installRotateHint）", () => {
  it("竖着、手指点的：盖一层纸，读屏念得出来，写着「把手机横过来下」；横过来收掉，再竖回去还是那一张", () => {
    const lock = vi.fn(async () => {});
    const e = fakeEnv(true, lock);
    const hint = installRotateHint(e.win, e.doc)!;
    expect(e.queries).toEqual([PORTRAIT_TOUCH]);
    expect(hint.shown()).toBe(true);
    expect(e.body.children).toHaveLength(1);
    const el = e.body.children[0];
    expect(el.attrs.role).toBe("alert");
    expect(el.children.some((c: any) => c.textContent === ROTATE_TITLE)).toBe(true);
    expect(lock).toHaveBeenCalledWith("landscape");

    e.flip(false);
    expect(hint.shown()).toBe(false);
    expect(el.style.display).toBe("none");

    e.flip(true);
    expect(hint.shown()).toBe(true);
    expect(el.style.display).toBe("flex");
    expect(e.body.children).toHaveLength(1);
  });

  it("横着、或是电脑（pointer: fine，媒体查询不中）：什么都不盖，等方向变了再看", () => {
    const e = fakeEnv(false);
    const hint = installRotateHint(e.win, e.doc)!;
    expect(hint.shown()).toBe(false);
    expect(e.body.children).toHaveLength(0);
    e.flip(true);
    expect(hint.shown()).toBe(true);
  });

  it("没有 matchMedia：不装", () => {
    expect(installRotateHint({}, { body: fakeNode("body"), createElement: fakeNode })).toBeNull();
  });

  it("锁横屏不成（没全屏 reject、直接抛错、没这个接口）都不出错", () => {
    expect(() => tryLockLandscape({ orientation: { lock: () => Promise.reject(new Error("NotSupported")) } })).not.toThrow();
    expect(() =>
      tryLockLandscape({
        orientation: {
          lock: () => {
            throw new Error("x");
          },
        },
      }),
    ).not.toThrow();
    expect(() => tryLockLandscape({})).not.toThrow();
    expect(() => tryLockLandscape(undefined)).not.toThrow();
  });
});
