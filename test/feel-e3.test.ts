// 吃子、提子（「E3」，web/feel-capture.js；走子、将军那一下接它：web/feel-hand.js 的 carryPiece、web/feel-key.js 的 checkMove）：
// 碎块 ≤ 8、形状和运动确定（同一 t 两次一样）、大子比兵卒碎得狠；播完 rAF 归零；吃子把走子拉长到碎完、走的那颗先交回棋盘；
// 吃子同时将军是同一下（不另起）、标 lead（将死时大字等它）；围棋飘出的节奏 ≤ 1.2 秒、一块 ≥ 6 先整块抬；
// 那一格看不见（单元测试里没有 document）时退回原地淡掉；「少」只淡出、「关」不播。不用真时钟：rAF、时间都是假的。
import { describe, expect, it } from "vitest";
import { createFeel } from "../web/feel.js";
import { setMotionPref } from "../web/motion.js";
import { carryPiece, useFeel } from "../web/feel-hand.js";
import { checkMove } from "../web/feel-key.js";
import { CHECK_DUR, checkKind } from "../web/feel-moments.js";
import { FADE, FLOAT, SHATTER, fadePose, floatPlan, floatPose, goCapture, shardsOf, shatterAt, shatterKind, xqCapture, xqCaptureAlone } from "../web/feel-capture.js";
import { LIMITS } from "../web/feel-physics.js";
import { LEAD_KEY_MAX } from "../web/feel-end.js";
import { DUR } from "../web/feel-moves.js";
import { BLACK, Game, toOf } from "../web/xiangqi-rules.js";

/* eslint-disable @typescript-eslint/no-explicit-any */
function fakeCanvas() {
  const grad = { addColorStop() {} };
  const g = new Proxy({} as Record<string, unknown>, {
    get: (t, k) => (k in t ? t[k as string] : k === "createRadialGradient" || k === "createLinearGradient" ? () => grad : () => undefined),
    set: (t, k, v) => ((t[k as string] = v), true),
  });
  return { width: 0, height: 0, style: {} as Record<string, string>, getContext: () => g };
}
function fakeLoop() {
  let t = 0;
  let next: (() => void) | null = null;
  return {
    now: () => t,
    raf: (f: () => void) => ((next = f), 1),
    caf: () => void (next = null),
    step(ms: number) {
      t += ms;
      const f = next;
      next = null;
      f?.();
    },
    pending: () => next !== null,
  };
}
/** 效果层 + 一块假棋盘（9 × 10 象棋或 9 路围棋，格距 40）。 */
function setup(motion: "normal" | "less" | "off" = "normal", cols = 9, n = 90) {
  setMotionPref(motion);
  const loop = fakeLoop();
  const board = { style: {} as Record<string, string> };
  const fxEl = { style: {} as Record<string, string> };
  const feel = createFeel({ fx: fakeCanvas(), big: fakeCanvas(), shake: [board, fxEl], plate: [board], motion: () => motion, raf: loop.raf, caf: loop.caf, now: loop.now, dpr: () => 1 });
  feel.resize(600);
  useFeel(feel);
  const lifted = new Map<number, number>();
  const drawn: { x: number; y: number; v: number; o: Record<string, any> }[] = [];
  const cells = new Array(n).fill(0);
  const A = {
    point: (i: number) => ({ x: (i % cols) * 40 + 20, y: Math.floor(i / cols) * 40 + 20, step: 40 }),
    draw: (_g: unknown, x: number, y: number, v: number, o: Record<string, any>) => void drawn.push({ x, y, v, o }),
    lift(list: number[], on: boolean) {
      for (const i of list) {
        const k = (lifted.get(i) ?? 0) + (on ? 1 : -1);
        if (k > 0) lifted.set(i, k);
        else lifted.delete(i);
      }
    },
    cells: () => cells,
    size: cols,
    drops: [] as { end(): void }[],
  };
  return { loop, feel, A, lifted, drawn, cells, board };
}
/** 跑到停：回走了多少毫秒。 */
function runOut(loop: ReturnType<typeof fakeLoop>, max = 5000) {
  let t = 0;
  while (loop.pending() && t < max) {
    loop.step(16);
    t += 16;
  }
  return t;
}
const mv = (t: string) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7);
// 象棋子：红 车 5、马 4、炮 6、兵 7、士 2；黑 = | 8
const ROOK = 5;
const PAWN = 7;
const ADVISOR = 2;
const CANNON_B = 8 | 6;

describe("象棋：木子震碎（形状和运动）", () => {
  it("碎块 ≤ 8：车马炮 8 块、士象 6 块、兵卒 4 块；同一个种子形状一样", () => {
    expect(shatterKind(ROOK)).toBe("big");
    expect(shatterKind(CANNON_B)).toBe("big");
    expect(shatterKind(ADVISOR)).toBe("mid");
    expect(shatterKind(PAWN)).toBe("small");
    expect(shardsOf(ROOK, 3)).toHaveLength(8);
    expect(shardsOf(ADVISOR, 3)).toHaveLength(6);
    expect(shardsOf(PAWN, 3)).toHaveLength(4);
    for (let s = 1; s < 40; s++) for (const p of [ROOK, ADVISOR, PAWN, 0]) expect(shardsOf(p, s).length).toBeLessThanOrEqual(LIMITS.shards);
    expect(shardsOf(ROOK, 7)).toEqual(shardsOf(ROOK, 7));
    expect(shardsOf(ROOK, 7)).not.toEqual(shardsOf(ROOK, 8));
  });

  it("碎块都在子的圆里，拼起来大致是整个圆（面积 ≈ π）", () => {
    const area = (poly: [number, number][]) => Math.abs(poly.reduce((a, [x, y], i) => a + x * poly[(i + 1) % poly.length][1] - poly[(i + 1) % poly.length][0] * y, 0)) / 2;
    for (const p of [ROOK, ADVISOR, PAWN]) {
      const sh = shardsOf(p, 11);
      for (const s of sh) for (const [x, y] of s.poly) expect(Math.hypot(x, y)).toBeLessThanOrEqual(1.0001);
      const total = sh.reduce((a, s) => a + area(s.poly), 0);
      expect(total).toBeGreaterThan(Math.PI * 0.85);
      expect(total).toBeLessThan(Math.PI * 1.15);
    }
  });

  it("运动：同一 t 两次一样；先「咔」（还在原处）再崩开、往上跳、落回盘面；大子崩得比兵卒远；最后淡完", () => {
    const big = shardsOf(ROOK, 5);
    const small = shardsOf(PAWN, 5);
    expect(shatterAt(big, 333, 40, 17.6)).toEqual(shatterAt(big, 333, 40, 17.6));
    const crack = shatterAt(big, SHATTER.crack, 40, 17.6);
    for (const [i, b] of crack.entries()) expect(Math.hypot(b.x - big[i].cx * 17.6, b.y - big[i].cy * 17.6)).toBeLessThan(1);
    const up = shatterAt(big, 160, 40, 17.6);
    expect(Math.max(...up.map((b) => b.z))).toBeGreaterThan(5);
    const late = shatterAt(big, 900, 40, 17.6);
    for (const b of late) expect(b.z).toBeLessThan(0.5);
    const reach = (sh: typeof big) => Math.max(...shatterAt(sh, 900, 40, 17.6).map((b) => Math.hypot(b.x, b.y)));
    expect(reach(big)).toBeGreaterThan(reach(small));
    // 一到两格以内（不飞出半个棋盘）
    expect(reach(big)).toBeLessThan(40 * 2.6);
    expect(shatterAt(big, SHATTER.fadeAt - 1, 40, 17.6)[0].alpha).toBe(1);
    expect(shatterAt(big, SHATTER.dur, 40, 17.6)[0].alpha).toBe(0);
  });
});

describe("象棋：吃子接在走子、将军里", () => {
  it("走子吃子：同一下（不另起）拉长到碎完、标 lead；走的那颗落定就交回棋盘，碎完 rAF 归零", () => {
    const { loop, feel, A, lifted, drawn } = setup();
    const cap = xqCapture(A, { cell: 40, piece: CANNON_B, by: "you", seed: 1 })!;
    expect(cap).not.toBeNull();
    expect(carryPiece(A, { from: 4, to: 40, piece: ROOK, cap })).toBe(true);
    expect(A.drops).toHaveLength(1);
    expect(feel.remaining("lead")).toBeGreaterThan(DUR.carry);
    expect(lifted.has(40)).toBe(true);
    // 落下以前：被吃的炮完好地画在落点上
    loop.step(100);
    expect(drawn.some((d) => d.v === CANNON_B && d.x === 20 + 4 * 40)).toBe(true);
    let t = 100;
    while (t < DUR.carry + 40) {
      loop.step(20);
      t += 20;
    }
    // 走的那颗落定了：交回棋盘，碎块还在播
    expect(lifted.has(40)).toBe(false);
    expect(feel.busy()).toBe(true);
    runOut(loop);
    expect(feel.busy()).toBe(false);
    expect(feel.spinning()).toBe(false);
    const ticks = feel.ticks();
    loop.step(500);
    expect(feel.ticks()).toBe(ticks);
  });

  it("吃子将死：吃子那一下标 lead、在终局大字肯等的 1.8 秒以内（先碎完，再起大字）", () => {
    for (const p of [ROOK, PAWN]) {
      const { feel, A } = setup();
      carryPiece(A, { from: 4, to: 40, piece: ROOK, h0: 1.8, cap: xqCapture(A, { cell: 40, piece: p })! });
      expect(feel.remaining("lead")).toBeGreaterThan(SHATTER.dur);
      expect(feel.remaining("lead")).toBeLessThanOrEqual(LEAD_KEY_MAX);
    }
  });

  it("拖过去吃的：单独起一下，压实就是现在；跳到最后（点一下 / Esc）直接到最后", () => {
    const { feel, A } = setup();
    expect(xqCaptureAlone(A, { cell: 40, piece: PAWN, by: "her" })).toBe(true);
    expect(feel.busy()).toBe(true);
    expect(feel.finish()).toBe(true);
    expect(feel.busy()).toBe(false);
  });

  it("吃子同时将军：碎和将军是同一下（一个效果、lead）、碎在力到将身上之前；1.5 秒内播完", () => {
    // 炮打中卒将军（士上了中路当炮架）
    const g = new Game({});
    for (const m of "h2e2 d9e8".split(" ").map(mv)) expect(g.play(m)).toBeTruthy();
    const m = mv("e2e6");
    const eaten = g.pos.cells[toOf(m)];
    expect(eaten).toBeTruthy();
    expect(g.play(m)).toBeTruthy();
    const cells = Array.from(g.pos.cells) as number[];
    const king = g.pos.kings[BLACK];
    const ck = checkKind(cells, king, toOf(m));
    expect(ck?.kind).toBe("pao");
    const s = setup();
    s.cells.splice(0, 90, ...cells);
    const cap = xqCapture(s.A, { cell: toOf(m), piece: eaten, by: "you", seed: 2 })!;
    let shatterFirst = -1;
    const draw0 = cap.draw;
    cap.draw = (c: any, t: number, impact: number) => {
      if (shatterFirst < 0) shatterFirst = impact;
      draw0(c, t, impact);
    };
    expect(checkMove(s.A, { from: m & 127, to: toOf(m), piece: cells[toOf(m)], king, check: ck, cap })).toBe(true);
    expect(s.A.drops).toHaveLength(1);
    expect(s.feel.remaining("lead")).toBeGreaterThanOrEqual(CHECK_DUR);
    expect(s.feel.remaining("lead")).toBeLessThanOrEqual(1800);
    const t = runOut(s.loop);
    expect(t).toBeLessThanOrEqual(1800 + 32);
    // 碎在力到将身上之前（炮：力晚 0.15 秒才到）
    expect(shatterFirst).toBeGreaterThan(0);
    expect(shatterFirst).toBeLessThan(CHECK_DUR);
    expect(s.feel.spinning()).toBe(false);
  });

  it("「少」：只淡出（不碎，画的是整颗子、越来越淡）；「关」：不播", () => {
    const less = setup("less");
    const cap = xqCapture(less.A, { cell: 40, piece: ROOK, seed: 1 })!;
    expect(cap).not.toBeNull();
    carryPiece(less.A, { from: 4, to: 40, piece: 5, cap });
    const al: number[] = [];
    for (let t = 0; t < 900; t += 20) {
      less.drawn.length = 0;
      less.loop.step(20);
      const d = less.drawn.find((x) => x.v === ROOK && x.x === 20 + 4 * 40 && x.o.alpha !== undefined);
      if (d) al.push(d.o.alpha);
    }
    expect(al.length).toBeGreaterThan(3);
    expect(al.at(-1)!).toBeLessThan(al[0]);
    runOut(less.loop);
    expect(less.feel.busy()).toBe(false);
    const off = setup("off");
    expect(xqCapture(off.A, { cell: 40, piece: ROOK })).toBeNull();
    expect(xqCaptureAlone(off.A, { cell: 40, piece: ROOK })).toBe(false);
  });
});

describe("围棋：提子飘出", () => {
  it("节奏：一颗接一颗（隔几十毫秒）；一次提 ≥ 6 颗先整块抬一下；整段 ≤ 1.2 秒；同一 t 两次一样", () => {
    expect(floatPlan(3).lead).toBe(0);
    expect(floatPlan(3).gap).toBe(FLOAT.gap);
    expect(floatPlan(FLOAT.big).lead).toBeGreaterThan(0);
    for (const n of [1, 2, 3, 5, 6, 7, 12, 30, 80]) expect(floatPlan(n).total).toBeLessThanOrEqual(1200);
    expect(floatPose(400, 1, 7)).toEqual(floatPose(400, 1, 7));
    // 一大块：开头整块一起抬起来一点
    expect(floatPose(120, 6, 7).h).toBeGreaterThan(0.3);
    expect(floatPose(120, 6, 7).phase).toBe("wait");
    // 每颗：拿起 → 飘 → 落进去
    const p = floatPlan(3);
    expect(floatPose(p.gap + 50, 1, 3).phase).toBe("lift");
    expect(floatPose(p.gap + FLOAT.lift + 100, 1, 3).phase).toBe("fly");
    expect(floatPose(p.total, 2, 3).phase).toBe("in");
    // 越飘越小
    expect(floatPose(FLOAT.lift + FLOAT.fly - 5, 0, 1).scale).toBeLessThan(0.45);
  });

  it("那一格看不见（这里没有侧边栏）：退回原地拿起来淡掉，从落子停住那一刻起；播完 rAF 归零", () => {
    const { loop, feel, A, drawn } = setup("normal", 9, 81);
    expect(goCapture(A, { cells: [0, 1, 2], color: 2, slot: "go-1", at: 390, from: 3, count: 3 })).toBe(true);
    drawn.length = 0;
    loop.step(200);
    // 停住以前：被提的子还在原处（h 0、不透明）
    const before = drawn.filter((d) => d.v === 2);
    expect(before.length).toBe(3);
    for (const d of before) expect(d.o.h).toBe(0);
    let hs = 0;
    for (let t = 200; t < 700; t += 20) {
      drawn.length = 0;
      loop.step(20);
      for (const d of drawn) if (d.v === 2) hs = Math.max(hs, d.o.h);
    }
    expect(hs).toBeGreaterThan(0.4);
    const t = runOut(loop);
    expect(700 + t).toBeLessThanOrEqual(390 + FADE.max + 40);
    expect(feel.spinning()).toBe(false);
  });

  it("「少」：拿起来（低一点）淡掉；「关」：不播", () => {
    expect(fadePose(150, 0, 1, true).h).toBeLessThan(fadePose(150, 0, 1, false).h);
    expect(fadePose(FADE.dur, 0, 1, true).alpha).toBe(0);
    const less = setup("less", 9, 81);
    expect(goCapture(less.A, { cells: [0], color: 2, slot: "go-1", at: 120 })).toBe(true);
    runOut(less.loop);
    expect(less.feel.busy()).toBe(false);
    const off = setup("off", 9, 81);
    expect(goCapture(off.A, { cells: [0], color: 2, slot: "go-1" })).toBe(false);
  });

  it("落子 + 提子是两下（最多两样），第三下来了先把最早的跳到最后", () => {
    const { A } = setup("normal", 9, 81);
    goCapture(A, { cells: [0], color: 2, slot: "go-1" });
    goCapture(A, { cells: [1], color: 2, slot: "go-1" });
    goCapture(A, { cells: [2], color: 2, slot: "go-1" });
    expect(A.drops.length).toBe(2);
  });
});
