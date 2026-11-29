// 拿起和落下（「E2」，web/feel-moves.js、web/feel-hand.js、web/feel.js 的挂着的效果）：
// 悬停、选中只在挂着时有 rAF、取消后 0 次；「少」只悬着（画一次就停）、「关」不挂；落子播着时下一手照样能起（最多两下，第三下先把最早的跳到最后）；
// 她的两档节奏按数据选；曲线同一个 t 两次一样、呼吸的幅度在上限里、落子 0.9 秒落定。不用真时钟：rAF、时间都是假的。
import { afterEach, describe, expect, it } from "vitest";
import { createFeel } from "../web/feel.js";
import { setMotionPref } from "../web/motion.js";
import { dropStone, carryPiece, hoverHold, selectHold, useFeel } from "../web/feel-hand.js";
import {
  DOUBT,
  DUR,
  breath,
  carry,
  createSpring,
  doubtDrop,
  goDrop,
  gomokuDrop,
  herDoubts,
  nearKick,
  nearOf,
  selectPose,
} from "../web/feel-moves.js";

function fakeCanvas() {
  const g = new Proxy({} as Record<string, unknown>, {
    get: (t, k) => (k in t ? t[k as string] : () => undefined),
    set: (t, k, v) => ((t[k as string] = v), true),
  });
  return { width: 0, height: 0, style: {} as Record<string, string>, getContext: () => g };
}
function fakeLoop() {
  let t = 0;
  let next: (() => void) | null = null;
  let asked = 0;
  return {
    now: () => t,
    raf: (f: () => void) => {
      asked++;
      next = f;
      return asked;
    },
    caf: () => {
      next = null;
    },
    step(ms: number) {
      t += ms;
      const f = next;
      next = null;
      f?.();
    },
    asked: () => asked,
    pending: () => next !== null,
  };
}
/** 效果层 + 一块假棋盘（adapter）：记下画了几次、哪些格子拿着。 */
function setup(motion: "normal" | "less" | "off" = "normal") {
  setMotionPref(motion);
  const loop = fakeLoop();
  const fx = fakeCanvas();
  const feel = createFeel({ fx, motion: () => motion, raf: loop.raf, caf: loop.caf, now: loop.now, dpr: () => 1 });
  feel.resize(400);
  useFeel(feel);
  const lifted = new Map<number, number>();
  const drawn: { x: number; y: number; v: number; o: Record<string, unknown> }[] = [];
  const cells = new Array(81).fill(0);
  const A = {
    point: (i: number) => ({ x: (i % 9) * 40 + 20, y: Math.floor(i / 9) * 40 + 20, step: 40 }),
    draw: (_g: unknown, x: number, y: number, v: number, o: Record<string, unknown>) => void drawn.push({ x, y, v, o }),
    lift(list: number[], on: boolean) {
      for (const i of list) {
        const k = (lifted.get(i) ?? 0) + (on ? 1 : -1);
        if (k > 0) lifted.set(i, k);
        else lifted.delete(i);
      }
    },
    cells: () => cells,
    size: 9,
    drops: [] as { end(): void }[],
  };
  return { loop, feel, A, lifted, drawn, cells };
}
afterEach(() => {
  useFeel(null);
  setMotionPref(null);
});

describe("动作曲线（web/feel-moves.js）", () => {
  it("同一个 t 两次一样（确定性）", () => {
    for (const t of [0, 37, 120, 299, 300, 451, 777, 900]) {
      expect(gomokuDrop(t)).toEqual(gomokuDrop(t));
      expect(goDrop(t, { dir: -1 })).toEqual(goDrop(t, { dir: -1 }));
      expect(doubtDrop(t, { ax: 1, ay: -1 })).toEqual(doubtDrop(t, { ax: 1, ay: -1 }));
      expect(selectPose(t)).toEqual(selectPose(t));
    }
  });
  it("五子棋：从高处来、先斜着，拍到盘面压扁、接触影变深，0.9 秒前落定摆平", () => {
    const a = gomokuDrop(0);
    expect(a.h).toBeGreaterThan(2.5);
    expect(a.dy).toBeGreaterThan(0.5); // 你那边（下方）来
    expect(gomokuDrop(0, { dir: -1 }).dy).toBeLessThan(-0.5); // 她那边（上方）来
    expect(Math.abs(a.tilt[1])).toBeGreaterThan(0.3); // 空中斜着
    const hit = gomokuDrop(a.impact + 30);
    expect(hit.squash).toBeLessThan(1);
    expect(hit.press).toBeGreaterThan(0.5);
    // 落定前摇两三下：倾斜正负换几次
    let flips = 0;
    let prev = 0;
    for (let t = a.impact + 41; t < DUR.drop; t += 4) {
      const s = Math.sign(gomokuDrop(t).tilt[0]);
      if (s && prev && s !== prev) flips++;
      if (s) prev = s;
    }
    expect(flips).toBeGreaterThanOrEqual(3);
    const end = gomokuDrop(DUR.drop);
    expect(end.h).toBe(0);
    expect(Math.hypot(...end.tilt)).toBeLessThan(0.02);
    expect(end.dy).toBeCloseTo(0, 6);
  });
  it("围棋：先碰到盘面（差半格）、滑过去越滑越慢、停在点上", () => {
    const p = goDrop(0);
    const touch = goDrop(p.touch);
    expect(touch.h).toBe(0);
    expect(Math.hypot(touch.dx, touch.dy)).toBeGreaterThan(0.4);
    const mid = goDrop(p.touch + 60);
    const late = goDrop(p.impact - 30);
    expect(Math.hypot(mid.dx, mid.dy)).toBeGreaterThan(Math.hypot(late.dx, late.dy));
    const end = goDrop(DUR.drop);
    expect([end.dx, end.dy, end.h]).toEqual([0, 0, 0]);
    expect(goDrop(0, { dir: -1 }).dy).toBeLessThan(0);
  });
  it("「少」：不提、不弹、不斜、不摇、接触影不加深", () => {
    for (let t = 0; t <= DUR.dropLess; t += 10) {
      const p = gomokuDrop(t, { motion: "less" });
      expect(p.h).toBeLessThanOrEqual(1.2 + 1e-9);
      expect(p.tilt).toEqual([0, 0]);
      expect(p.press).toBe(0);
      const q = goDrop(t, { motion: "less" });
      expect(q.tilt).toEqual([0, 0]);
    }
    expect(gomokuDrop(DUR.dropLess, { motion: "less" }).h).toBe(0);
  });
  it("她犹豫：先悬在 A 点上方 0.6 秒，再挪到落点落下", () => {
    const hang = doubtDrop(600, { ax: 2, ay: -1 });
    expect(hang.dx).toBeCloseTo(2, 1);
    expect(hang.dy).toBeCloseTo(-1, 6);
    expect(hang.h).toBeGreaterThan(1.4);
    const end = doubtDrop(DUR.doubt, { ax: 2, ay: -1 });
    expect([end.dx, end.dy, end.h]).toEqual([0, 0, 0]);
  });
  it("呼吸：偏移 ≤ 0.1 格、斜 ≤ 0.15、高度起伏 ± 10%", () => {
    for (let t = 0; t < 20000; t += 7) {
      const b = breath(t);
      expect(Math.abs(b.ox)).toBeLessThanOrEqual(0.1);
      expect(Math.abs(b.oy)).toBeLessThanOrEqual(0.1);
      expect(Math.hypot(...b.tilt)).toBeLessThanOrEqual(0.15);
      expect(Math.abs(b.lift - 1)).toBeLessThanOrEqual(0.1 + 1e-9);
    }
  });
  it("象棋选中：抬到 1.8（先冲过一点）；「少」只抬不冲、抬完就静", () => {
    let top = 0;
    for (let t = 0; t <= 180; t += 5) top = Math.max(top, selectPose(t).h);
    expect(top).toBeGreaterThan(1.8);
    expect(selectPose(180).h).toBeCloseTo(1.8, 6);
    for (let t = 0; t <= 400; t += 5) expect(selectPose(t, "less").h).toBeLessThanOrEqual(1.8 + 1e-9);
    expect(selectPose(200, "less").settled).toBe(true);
    expect(selectPose(200).settled).toBe(false);
  });
  it("象棋走子：拿起 → 划弧（弧顶更高）→ 落下压实", () => {
    const o = { fx: 0, fy: 0, tx: 100, ty: 0 };
    const mid = carry(140 + 140, o);
    expect(mid.h).toBeGreaterThan(1.9);
    expect(mid.x).toBeGreaterThan(20);
    const end = carry(800, o);
    expect(end.done).toBe(true);
    expect([end.x, end.h]).toEqual([100, 0]);
    // 选着的子从 1.8 起，不先落回去
    expect(carry(0, { ...o, h0: 1.8 }).h).toBeCloseTo(1.8, 6);
    expect(carry(300, { ...o, motion: "less" }).h).toBeLessThanOrEqual(1.5 + 1e-9);
  });
  it("邻子：紧挨着的被带得一动，越远越轻；nearOf 只要 1.6 格内的子", () => {
    const a = nearKick(400, 300, 1);
    const b = nearKick(400, 300, 1.414);
    expect(a.h).toBeGreaterThan(b.h);
    expect(nearKick(2000, 300, 1).h).toBe(0);
    const cells = new Array(81).fill(0);
    cells[40 - 1] = 1;
    cells[40 + 10] = 2;
    cells[40 + 2] = 1;
    expect(nearOf(cells, 9, 40).map((n) => n.i).sort()).toEqual([39, 50]);
  });
  it("她的两档节奏：想得久、或前两手差不多才犹豫；定了胜负、快棋不犹豫", () => {
    expect(herDoubts({ ms: 200, best: 40, second: 10 })).toBe(false);
    expect(herDoubts({ ms: DOUBT.ms + 1 })).toBe(true);
    expect(herDoubts({ ms: 200, best: 20, second: 18 })).toBe(true);
    expect(herDoubts({ ms: 200, best: 95, second: 94 })).toBe(false);
    expect(herDoubts({ ms: 9000, best: 20, second: 19, fast: true })).toBe(false);
    expect(herDoubts({ ms: 200, best: 20, second: null })).toBe(false);
  });
  it("跟手的弹簧：换点时被带过去、冲过头一点再停；同一串换点同一个 t 一样", () => {
    const mk = () => {
      const s = createSpring();
      s.place(0, 0, 0);
      s.retarget(100, 40, 0);
      return s;
    };
    const s = mk();
    let over = 0;
    for (let t = 100; t < 900; t += 4) over = Math.max(over, s.at(t).x - 40);
    expect(over).toBeGreaterThan(0.5); // 冲过头
    expect(over).toBeLessThan(40 * 0.25);
    expect(s.at(100).x).toBeCloseTo(0, 6); // 不瞬移
    expect(s.at(800).still).toBe(true);
    expect(mk().at(237)).toEqual(s.at(237));
  });
});

describe("挂着的效果（web/feel.js hold / release）", () => {
  it("悬停只在挂着时转 rAF，收起以后 0 次", () => {
    const { loop, feel, A } = setup();
    expect(hoverHold(A, "h", { cell: 10, color: 1 })).toBe(true);
    expect(feel.spinning()).toBe(true);
    for (let k = 0; k < 30; k++) loop.step(16);
    expect(feel.spinning()).toBe(true); // 呼吸：一直在动
    hoverHold(A, "h", { cell: null, color: 1 });
    expect(feel.spinning()).toBe(false);
    const n = loop.asked();
    for (let k = 0; k < 30; k++) loop.step(16);
    expect(loop.asked()).toBe(n);
    expect(feel.ticks()).toBeGreaterThan(0);
  });
  it("「少」：悬停只悬着不漂，淡入完就停 rAF；换点直接过去", () => {
    const { loop, feel, A, drawn } = setup("less");
    hoverHold(A, "h", { cell: 10, color: 1 });
    for (let k = 0; k < 20; k++) loop.step(16);
    expect(feel.spinning()).toBe(false);
    const last = drawn.at(-1)!;
    expect(last.o.h).toBeCloseTo(1.2, 6);
    expect(last.o.alpha).toBeCloseTo(0.5, 6);
    hoverHold(A, "h", { cell: 11, color: 1 });
    expect(drawn.at(-1)!.x).toBe(A.point(11).x);
  });
  it("「关」：不挂（棋盘照旧画虚影），选中也不挂", () => {
    const { feel, A } = setup("off");
    expect(hoverHold(A, "h", { cell: 10, color: 1 })).toBe(false);
    expect(selectHold(A, "s", { cell: 10, piece: 5 }).drawn).toBe(false);
    expect(feel.spinning()).toBe(false);
  });
  it("悬停换点：被弹簧带过去，不是瞬移", () => {
    const { loop, A, drawn } = setup();
    hoverHold(A, "h", { cell: 10, color: 1 });
    for (let k = 0; k < 40; k++) loop.step(16);
    hoverHold(A, "h", { cell: 12, color: 1 });
    loop.step(16);
    const x = drawn.at(-1)!.x;
    expect(x).toBeLessThan(A.point(12).x - 20);
    for (let k = 0; k < 60; k++) loop.step(16);
    expect(Math.abs(drawn.at(-1)!.x - A.point(12).x)).toBeLessThan(5); // 只剩呼吸的偏移
  });
  it("选中：拿着那一格（棋盘不画），放下 0.13 秒落回去、之后 0 帧", () => {
    const { loop, feel, A, lifted } = setup();
    selectHold(A, "s", { cell: 20, piece: 5 });
    expect(lifted.has(20)).toBe(true);
    for (let k = 0; k < 30; k++) loop.step(16);
    expect(feel.spinning()).toBe(true);
    selectHold(A, "s", { cell: null, piece: 0 });
    expect(feel.busy()).toBe(true); // 正在落回去
    for (let k = 0; k < 12; k++) loop.step(16);
    expect(feel.busy()).toBe(false);
    expect(lifted.has(20)).toBe(false);
    expect(feel.spinning()).toBe(false);
    const n = loop.asked();
    loop.step(16);
    loop.step(500);
    expect(loop.asked()).toBe(n);
  });
  it("finish() 不收起挂着的（它们是状态），一下播完以后接着呼吸", () => {
    const { loop, feel, A } = setup();
    hoverHold(A, "h", { cell: 10, color: 1 });
    feel.play({ dur: 500, frame() {} });
    feel.finish();
    expect(feel.holding("h")).toBe(true);
    expect(feel.spinning()).toBe(true);
    loop.step(16);
    expect(feel.spinning()).toBe(true);
  });
});

describe("落子（web/feel-hand.js）", () => {
  it("落下时那一颗和邻子棋盘先不画，落完交回棋盘；播完 rAF 停", () => {
    const { loop, feel, A, lifted, cells } = setup();
    cells[41] = 2;
    cells[40] = 1;
    expect(dropStone(A, { kind: "gomoku", cell: 40, color: 1 })).toBe(true);
    expect([...lifted.keys()].sort()).toEqual([40, 41]);
    for (let t = 0; t <= DUR.drop + 32; t += 16) loop.step(16);
    expect(lifted.size).toBe(0);
    expect(feel.busy()).toBe(false);
    expect(feel.spinning()).toBe(false);
  });
  it("落子播着时下一手照样起；同时最多两下，第三下先把最早的跳到最后", () => {
    const { loop, feel, A, lifted, cells } = setup();
    cells[10] = 1;
    dropStone(A, { kind: "go", cell: 10, color: 1 });
    loop.step(16);
    cells[12] = 2;
    dropStone(A, { kind: "go", cell: 12, color: 2, by: "her" });
    expect(lifted.has(10) && lifted.has(12)).toBe(true);
    cells[60] = 1;
    dropStone(A, { kind: "go", cell: 60, color: 1 });
    expect(lifted.has(10)).toBe(false); // 最早那下跳到最后、交回棋盘了
    expect(lifted.has(12) && lifted.has(60)).toBe(true);
    feel.finish(); // 点了棋盘：都跳到最后
    expect(lifted.size).toBe(0);
  });
  it("「关」不播（棋盘直接画），没有效果层也不播", () => {
    const off = setup("off");
    expect(dropStone(off.A, { kind: "gomoku", cell: 40, color: 1 })).toBe(false);
    expect(off.lifted.size).toBe(0);
    useFeel(null);
    setMotionPref("normal");
    expect(dropStone(off.A, { kind: "gomoku", cell: 40, color: 1 })).toBe(false);
  });
  it("「少」：邻子不动、不颤、0.26 秒落定", () => {
    const { loop, feel, A, lifted, cells } = setup("less");
    cells[41] = 2;
    dropStone(A, { kind: "gomoku", cell: 40, color: 1 });
    expect([...lifted.keys()]).toEqual([40]);
    for (let t = 0; t <= DUR.dropLess + 16; t += 16) loop.step(16);
    expect(feel.busy()).toBe(false);
  });
  it("她犹豫的那一手比干脆的那一手长（悬 0.6 秒再落）", () => {
    const { loop, feel, A } = setup();
    dropStone(A, { kind: "gomoku", cell: 40, color: 2, by: "her" });
    for (let t = 0; t <= DUR.drop + 16; t += 16) loop.step(16);
    expect(feel.busy()).toBe(false);
    dropStone(A, { kind: "gomoku", cell: 40, color: 2, by: "her", doubt: 42 });
    for (let t = 0; t <= DUR.drop + 16; t += 16) loop.step(16);
    expect(feel.busy()).toBe(true);
    for (let t = 0; t <= DUR.doubt - DUR.drop + 16; t += 16) loop.step(16);
    expect(feel.busy()).toBe(false);
  });
  it("象棋走子：落点先不画，划弧落下后交回棋盘", () => {
    const { loop, feel, A, lifted } = setup();
    carryPiece(A, { from: 2, to: 38, piece: 5 });
    expect(lifted.has(38)).toBe(true);
    for (let t = 0; t <= 900; t += 16) loop.step(16);
    expect(lifted.size).toBe(0);
    expect(feel.busy()).toBe(false);
  });
});
