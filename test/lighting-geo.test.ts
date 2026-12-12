// 光照画布的几何（web/feel-lighting.js）：resize 什么时候不用重算、画布只长不缩、木纹贴图挂在 #wrap 上、浮尘按棋盘撒。
// 开局时棋盘从侧边滑到正中、画布多画一截，这些都只是挪位置：缓存要照用，浮尘不能整片换地方。
import { afterEach, describe, expect, it } from "vitest";
import { DRIFT } from "../web/feel-drift.js";
import { setSceneLight } from "../web/feel-light.js";
import { createLighting, geoChange, growExt, moteHomes, moteSpots, spriteCell, tableFrame, useLighting } from "../web/feel-lighting.js";

afterEach(() => {
  useLighting(null);
  setSceneLight(null);
});

const G = { W: 900, H: 700, lx: -8, ly: -4, bx: 300, by: 120, bw: 480, bh: 480, dpr: 1 };
const E = (l: number, t: number, r: number, b: number) => ({ l, t, r, b });

describe("geoChange", () => {
  it("第一次量、什么都没变、只挪了位置、大小变了", () => {
    expect(geoChange(null, G)).toBe("changed");
    expect(geoChange(G, { ...G })).toBe("same");
    // 棋盘滑到正中、画布多画一截：只是挪了位置
    expect(geoChange(G, { ...G, bx: 360, W: 1000, lx: -108 })).toBe("moved");
    expect(geoChange(G, { ...G, bw: 500, bh: 500 })).toBe("changed");
    expect(geoChange(G, { ...G, dpr: 2 })).toBe("changed");
  });
});

describe("growExt", () => {
  it("窗口大小没变：只往大里长，不缩回去", () => {
    const a = growExt(E(4, 4, 4, 4), E(4, 4, 120, 4), true);
    expect(a).toEqual(E(4, 4, 120, 4));
    // 滑完了要的又是原来那么大：不缩
    expect(growExt(a, E(4, 4, 4, 4), true)).toEqual(E(4, 4, 120, 4));
    expect(growExt(a, E(30, 4, 4, 4), true)).toEqual(E(30, 4, 120, 4));
  });
  it("窗口大小变了：照这一次要的", () => {
    expect(growExt(E(4, 4, 120, 4), E(4, 4, 4, 4), false)).toEqual(E(4, 4, 4, 4));
  });
});

describe("tableFrame", () => {
  it("只看 #wrap 的大小和四边：画布多画的一截在余量以内时贴图大小、磨损的地方都不变", () => {
    const e0 = E(20, 4, 20, 30);
    const a = tableFrame(1000, 700, e0, e0);
    const b = tableFrame(1000, 700, e0, E(20, 4, 200, 30));
    expect([b.w, b.h, b.hand]).toEqual([a.w, a.h, a.hand]);
    // 画布左上角在贴图里的位置：右边多画的不影响左上角
    expect([b.ox, b.oy]).toEqual([a.ox, a.oy]);
    // 光照画布那一块整个落在贴图里
    for (const [f, ext] of [
      [a, e0],
      [b, E(20, 4, 200, 30)],
    ] as const) {
      expect(f.ox).toBeGreaterThanOrEqual(0);
      expect(f.oy).toBeGreaterThanOrEqual(0);
      expect(f.ox + 1000 + ext.l + ext.r).toBeLessThanOrEqual(f.w);
      expect(f.oy + 700 + ext.t + ext.b).toBeLessThanOrEqual(f.h);
    }
  });
  it("磨损在窗口正中的下沿（不跟着棋盘）", () => {
    const e0 = E(20, 4, 20, 30);
    const f = tableFrame(1000, 700, e0, e0);
    // 贴图坐标换成 #wrap 坐标：x 在 #wrap 正中，y 在画布下沿
    expect(f.hand.x - f.ox - e0.l).toBe(500);
    expect(f.hand.y - f.oy - e0.t).toBe(700 + e0.b);
  });
  it("多画的一截比余量还大：贴图跟着加大，画布照样整个落在里面", () => {
    const e0 = E(4, 4, 4, 4);
    const ext = E(4, 4, 900, 4);
    const f = tableFrame(600, 400, e0, ext);
    expect(f.ox + 600 + ext.l + ext.r).toBeLessThanOrEqual(f.w);
  });
});

describe("浮尘按棋盘撒", () => {
  const rel = (ps: { i: number; x: number; y: number }[], bx: number, by: number) => new Map(ps.map((p) => [p.i, [p.x - bx, p.y - by].map((v) => Math.round(v * 1000) / 1000)]));
  it("moteSpots：棋盘挪了、画布多画一截，两边都在画布里的那几颗还在棋盘的同一处", () => {
    const a = moteSpots({ bx: 200, by: 100, bw: 400, bh: 400, W: 1000, H: 700 }, 500, 0x2f6b1d, 4);
    const b = moteSpots({ bx: 300, by: 100, bw: 400, bh: 400, W: 1200, H: 700 }, 500, 0x2f6b1d, 4);
    const ra = rel(a, 200, 100);
    const rb = rel(b, 300, 100);
    let both = 0;
    for (const [i, p] of ra)
      if (rb.has(i)) {
        both++;
        expect(rb.get(i)).toEqual(p);
      }
    expect(both).toBeGreaterThan(100);
    // 每颗带着自己的随机数（大小、浓淡），也不跟着位置变
    const ua = new Map(a.map((p) => [p.i, p.u]));
    for (const p of b) if (ua.has(p.i)) expect(p.u).toEqual(ua.get(p.i));
  });
  it("moteHomes：会飘的那几颗的家跟着棋盘走，最多 DRIFT.max 个；照不到的地方不安家", () => {
    // 光是按棋盘算的：亮处是棋盘左上那一片
    const lightAt = (bx: number, by: number) => (x: number, y: number) => (x - bx < 240 && y - by < 240 ? 0.9 : 0);
    const a = moteHomes(lightAt(200, 100), { bx: 200, by: 100, bw: 400, bh: 400 });
    const b = moteHomes(lightAt(330, 60), { bx: 330, by: 60, bw: 400, bh: 400 });
    expect(a.length).toBe(DRIFT.max);
    expect(rel(b, 330, 60)).toEqual(rel(a, 200, 100));
    expect(moteHomes(() => 0, { bx: 200, by: 100, bw: 400, bh: 400 })).toEqual([]);
  });
});

it("spriteCell：棋盘坐标每 6 像素一格", () => {
  expect(spriteCell([0, 0])).toEqual([0, 0]);
  expect(spriteCell([212, 35])).toEqual([35, 6]);
});

/** 假的光照画布（2d 退路）：resize 照样量、照样记几何。 */
function make() {
  const lit = { style: {} as Record<string, string>, width: 0, height: 0, getContext: () => null, addEventListener() {} };
  const board = { clientWidth: 400, clientHeight: 400, offsetLeft: 40, offsetTop: 70, style: {} };
  const stage = { classList: { toggle() {} }, offsetLeft: 0, offsetTop: 0 };
  const L = createLighting({
    lit,
    board,
    stage,
    wrap: { clientWidth: 480, clientHeight: 520 },
    now: () => new Date(2026, 10, 22, 12),
    timer: () => 0,
    clearTimer() {},
    doc: null,
  } as any);
  return { L, lit, board };
}

describe("resize", () => {
  it("量到的几何没变：画布大小、位置都不动；棋盘挪了跟着挪", () => {
    const { L, lit, board } = make();
    L.resize();
    const w = lit.width;
    const left = lit.style.left;
    L.resize();
    expect([lit.width, lit.style.left]).toEqual([w, left]);
    board.offsetLeft = 60;
    L.resize();
    expect(lit.width).toBe(w);
    L.destroy();
  });
  it("窗口大小没变时多画的一截只长不缩：滑完了画布不缩回去", () => {
    const { L, lit } = make();
    L.resize();
    const w0 = lit.width;
    L.resize({ l: 0, t: 0, r: 200, b: 0 });
    expect(lit.width).toBe(w0 + 200);
    L.resize();
    expect(lit.width).toBe(w0 + 200);
    L.destroy();
  });
});
