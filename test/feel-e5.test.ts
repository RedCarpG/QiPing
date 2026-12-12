// 关键时刻（「E5」，web/feel-moments.js、web/feel-key.js、web/feel.js 的 lead / plate / sink、web/feel-end.js 的等「敲」和负的下沉）：
// 关键一手只在赢的那一手、「敲」播完才起大字；四种将军按子选对（她将你也一样）；被拦时亮的就是那几颗、约 1.1 秒回清；
// 好棋和插件里她夸你的那一条同一个标准；「少」「关」降级；三份主题方案都有 --ink-hill。不用真时钟：rAF、时间都是假的。
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createFeel } from "../web/feel.js";
import { setMotionPref } from "../web/motion.js";
import { useFeel } from "../web/feel-hand.js";
import { blockFocus, checkMove, goodMark, keyDrop } from "../web/feel-key.js";
import {
  BLOCK,
  BLOOM,
  arriveAt,
  bloomAt,
  CHECK_DUR,
  CHECK_LESS,
  GOOD_GOMOKU,
  GOOD_XQ,
  KEY,
  checkKind,
  checkersOf,
  dofK,
  goFocus,
  goGood,
  gomokuFocus,
  gomokuGood,
  keyPose,
  knockH,
  knockOrder,
  plateStyle,
  quakeH,
  xiangqiFocus,
  xiangqiGood,
} from "../web/feel-moments.js";
import { END_DUR, LEAD_KEY_MAX, LEAD_MAX, LOSE_SINK, loseSink, playEnd } from "../web/feel-end.js";
import { threats } from "../web/gomoku-analysis.js";
import { BLACK, Game, toOf } from "../web/xiangqi-rules.js";
import { STRONG_LABELS } from "../src/plies.js";
import { THRESHOLDS, freshMoments, judge } from "../src/moments.js";
import { judgeGo } from "../src/go-guide.js";
import { XQ_MOMENT } from "../src/xiangqi-moments.js";

/* eslint-disable @typescript-eslint/no-explicit-any */
/** strokes：每次 stroke() 时的 strokeStyle（看线画成什么颜色）。 */
function fakeCanvas(strokes: string[] = []) {
  const grad = { addColorStop() {} };
  const g = new Proxy({} as Record<string, unknown>, {
    get: (t, k) =>
      k in t
        ? t[k as string]
        : k === "createRadialGradient" || k === "createLinearGradient"
          ? () => grad
          : k === "stroke"
            ? () => void strokes.push(String(t.strokeStyle))
            : () => undefined,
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
/** 效果层 + 一块假棋盘：15 路（五子棋）或 9 × 10（象棋），格距 40。 */
function setup(motion: "normal" | "less" | "off" = "normal", { cols = 15, n = 225, big = true } = {}) {
  setMotionPref(motion);
  const loop = fakeLoop();
  const board = { style: {} as Record<string, string> };
  const fxEl = { style: {} as Record<string, string> };
  const strokes: string[] = [];
  const feel = createFeel({ fx: fakeCanvas(strokes), big: big ? fakeCanvas() : null, shake: [board, fxEl], plate: [board], motion: () => motion, raf: loop.raf, caf: loop.caf, now: loop.now, dpr: () => 1 });
  feel.resize(600);
  useFeel(feel);
  const lifted = new Map<number, number>();
  const drawn: { x: number; y: number; v: number; o: Record<string, unknown> }[] = [];
  const cells = new Array(n).fill(0);
  const A = {
    point: (i: number) => ({ x: (i % cols) * 40 + 20, y: Math.floor(i / cols) * 40 + 20, step: 40 }),
    draw: (_g: unknown, x: number, y: number, v: number, o: Record<string, unknown>) => void drawn.push({ x, y, v, o }),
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
  return { loop, feel, A, lifted, drawn, cells, board, strokes };
}
const C15 = "ABCDEFGHIJKLMNO";
const at15 = (s: string) => (15 - Number(s.slice(1))) * 15 + C15.indexOf(s[0]);
const mv = (t: string) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7);
function xqAfter(line: string) {
  const g = new Game({});
  for (const m of line.split(" ").map(mv)) expect(g.play(m)).toBeTruthy();
  return g;
}

describe("关键一手 +「敲」（五子棋赢的那一手）", () => {
  it("曲线：举到 3.6、屏气 0.22 秒、0.56 秒拍到盘面；同一个 t 两次一样", () => {
    expect(keyPose(KEY.up + 10).h).toBeCloseTo(3.6, 1);
    expect(keyPose(KEY.up + KEY.hold - 5).h).toBeGreaterThan(3.5);
    expect(keyPose(KEY.impact + 1).landed).toBe(true);
    expect(keyPose(KEY.impact + 1).squash).toBeLessThan(1);
    expect(keyPose(333)).toEqual(keyPose(333));
    // 四周的子：越远越晚、越轻；「敲」一颗接一颗
    expect(quakeH(KEY.impact + 115, 1)).toBeGreaterThan(quakeH(KEY.impact + 115 + 80, 3));
    expect(knockH(KEY.knock + 110, 0)).toBeCloseTo(1, 1);
    expect(knockH(KEY.knock + 110, 2)).toBe(0);
    // 从离赢的那一颗最远的一头敲到它
    expect(knockOrder([1, 2, 3, 4, 5], 1)).toEqual([5, 4, 3, 2, 1]);
    expect(knockOrder([1, 2, 3, 4, 5], 5)).toEqual([1, 2, 3, 4, 5]);
  });

  it("只在赢的那一手播（line 里有它）；拿着五颗和四周的子，播完交回、rAF 停", () => {
    const s = setup();
    const line = ["G8", "H8", "I8", "J8", "K8"].map(at15);
    for (const c of line) s.cells[c] = 1;
    s.cells[at15("K7")] = 2;
    s.cells[at15("A1")] = 2;
    expect(keyDrop(s.A, { cell: at15("A2"), color: 1, line })).toBe(false);
    expect(keyDrop(s.A, { cell: at15("K8"), color: 1, line })).toBe(true);
    expect([...s.lifted.keys()].sort()).toEqual([...line, at15("K7")].sort());
    expect(s.feel.remaining("lead")).toBe(KEY.dur);
    s.loop.step(KEY.dur + 20);
    expect(s.lifted.size).toBe(0);
    expect(s.loop.pending()).toBe(false);
  });

  it("「敲」播完才起大字：大字等 lead 的那一下整段播完；平常的落子还是最多等 0.45 秒", () => {
    // 没有大字层（这里只看时间；大字的画法在 feel-e4 的页面测试里）
    const s = setup("normal", { big: false });
    const line = ["G8", "H8", "I8", "J8", "K8"].map(at15);
    for (const c of line) s.cells[c] = 1;
    keyDrop(s.A, { cell: at15("K8"), color: 1, line });
    s.loop.step(300);
    playEnd(s.feel, { scene: "win" });
    // 大字这一下 = 等「敲」剩下的 + 胜本身
    expect(s.feel.remaining()).toBe(KEY.dur - 300 + END_DUR.win);
    expect(LEAD_KEY_MAX).toBeGreaterThanOrEqual(KEY.dur);
    expect(LEAD_MAX).toBe(450);
    s.feel.finish();
    // 没有 lead 的（平常的落子）：不算进 remaining("lead")
    s.feel.play({ dur: 900, frame() {} });
    expect(s.feel.remaining("lead")).toBe(0);
    playEnd(s.feel, { scene: "win" });
    expect(s.feel.remaining()).toBe(LEAD_MAX + END_DUR.win);
  });

  it("「少」不震不敲（四周的子不拿）、0.7 秒；「关」不播", () => {
    const s = setup("less");
    const line = ["G8", "H8", "I8", "J8", "K8"].map(at15);
    for (const c of line) s.cells[c] = 1;
    s.cells[at15("K7")] = 2;
    expect(keyDrop(s.A, { cell: at15("K8"), color: 1, line })).toBe(true);
    expect(s.lifted.has(at15("K7"))).toBe(false);
    expect(s.feel.remaining()).toBe(KEY.lessDur);
    s.loop.step(KEY.knock + 100);
    expect(s.drawn.filter((d) => (d.o.h as number) > 0.01 && d.y === s.A.point(at15("G8")).y && d.x < s.A.point(at15("K8")).x)).toHaveLength(0);
    const o = setup("off");
    for (const c of line) o.cells[c] = 1;
    expect(keyDrop(o.A, { cell: at15("K8"), color: 1, line })).toBe(false);
  });
});

describe("将军，按棋子", () => {
  const LINES: Record<string, string> = {
    che: "d0e1 a6a5 e3e4 e6e5 e4e5 i6i5 e5d5 a5a4 b2b1 i5i4 a0a2 a9a8 a2e2",
    ma: "g3g4 a6a5 h0g2 i6i5 g2f4 a5a4 f4d5 i5i4 d5f6 a9a8 f6g8",
    pao: "a0a1 a6a5 b2b4 i6i5 b4e4",
    bing: "e3e4 a6a5 e4e5 i6i5 e5e6 a5a4 e6e7 i5i4 e7e8",
  };
  it("你将她：车、马、炮、兵各自认对（炮带炮架那一格）", () => {
    for (const [kind, line] of Object.entries(LINES)) {
      const g = xqAfter(line);
      const last = line.split(" ").at(-1)!;
      const ck = checkKind(g.pos.cells, g.pos.kings[BLACK], toOf(mv(last)));
      expect(ck?.kind, kind).toBe(kind);
      expect(ck?.mover).toBe(true);
    }
    const g = xqAfter(LINES.pao);
    expect(checkKind(g.pos.cells, g.pos.kings[BLACK], toOf(mv("b4e4")))?.screen).toBe(6 * 9 + 4);
  });

  it("她将你也认：黑车直将红帅", () => {
    // 红帅 e0，黑车从 e9 一路下来（中间清空）
    const cells = new Array(90).fill(0);
    cells[4] = (0 << 3) | 1; // 红帅 e0
    cells[9 * 9 + 3] = (1 << 3) | 1; // 黑将 d9
    cells[5 * 9 + 4] = (1 << 3) | 5; // 黑车 e5
    expect(checkKind(cells, 4, 5 * 9 + 4)).toMatchObject({ kind: "che", mover: true });
    // 卒过了河在帅旁边：顶一下
    const c2 = new Array(90).fill(0);
    c2[4] = 1;
    c2[9 * 9 + 3] = (1 << 3) | 1;
    c2[1 * 9 + 4] = (1 << 3) | 7; // 黑卒 e1（在帅前面）
    expect(checkKind(c2, 4, 1 * 9 + 4)?.kind).toBe("bing");
  });

  it("双将、闪将按最主要的那颗：走的那颗在将就按它，不然车 > 炮 > 马 > 兵", () => {
    const cells = new Array(90).fill(0);
    cells[9 * 9 + 4] = (1 << 3) | 1; // 黑将 e9
    cells[4 * 9 + 4] = 5; // 红车 e4
    cells[7 * 9 + 5] = 4; // 红马 f7（别腿 f8 空）
    expect(checkersOf(cells, 9 * 9 + 4).map((c) => c.kind).sort()).toEqual(["che", "ma"]);
    expect(checkKind(cells, 9 * 9 + 4, 7 * 9 + 5)).toMatchObject({ kind: "ma", mover: true });
    // 走的是别的子（闪将）：按车
    expect(checkKind(cells, 9 * 9 + 4, 2 * 9 + 2)).toMatchObject({ kind: "che", mover: false });
    // 马别腿：不算将
    cells[8 * 9 + 5] = (1 << 3) | 2;
    expect(checkersOf(cells, 9 * 9 + 4).map((c) => c.kind)).toEqual(["che"]);
  });

  it("朱晕：力到了才洇开，0.26 秒到最浓，播完正好退到棋盘静着画的那一层（接得上、不跳）；「少」只淡入", () => {
    for (const kind of ["che", "ma", "pao", "bing"] as const) {
      const arr = arriveAt(kind);
      expect(bloomAt(arr - 1, arr, CHECK_DUR).a).toBe(0);
      const top = bloomAt(arr + BLOOM.grow, arr, CHECK_DUR);
      expect(top.a).toBeCloseTo(BLOOM.peak, 2);
      expect(top.r).toBeCloseTo(BLOOM.r1, 5);
      const end = bloomAt(CHECK_DUR, arr, CHECK_DUR);
      expect(end.a).toBeCloseTo(BLOOM.rest, 5);
      expect(end.r).toBeCloseTo(BLOOM.r1, 5);
      expect(bloomAt(arr + 300, arr, CHECK_DUR)).toEqual(bloomAt(arr + 300, arr, CHECK_DUR));
    }
    const la = arriveAt("pao", "less");
    expect(bloomAt(la + 40, la, CHECK_LESS, "less").r).toBe(BLOOM.r1);
    expect(bloomAt(CHECK_LESS, la, CHECK_LESS, "less").a).toBeCloseTo(BLOOM.rest, 5);
  });

  it("车将军：那根弦是朱红的（和将上的朱圈同一个颜色），不用格线的颜色", () => {
    const LINE = "d0e1 a6a5 e3e4 e6e5 e4e5 i6i5 e5d5 a5a4 b2b1 i5i4 a0a2 a9a8 a2e2";
    const g = xqAfter(LINE);
    const s = setup("normal", { cols: 9, n: 90 });
    g.pos.cells.forEach((v: number, i: number) => (s.cells[i] = v));
    const king = g.pos.kings[BLACK];
    const to = toOf(mv("a2e2"));
    const A = { ...s.A, check: () => "#c23b22", grid: () => "#333333" };
    checkMove(A, { from: mv("a2e2") & 127, to, piece: s.cells[to], king, check: checkKind(s.cells, king, to) });
    // 落下（560 毫秒）以后弦在抖：这一帧画的线（头一帧照常一帧以后来，不然将军那一下从头一帧算起）
    s.loop.step(16);
    s.loop.step(684);
    s.strokes.length = 0;
    s.loop.step(16);
    expect(s.strokes.length).toBeGreaterThanOrEqual(2);
    expect(new Set(s.strokes)).toEqual(new Set(["#c23b22"]));
    s.loop.step(CHECK_DUR);
    expect(s.lifted.size).toBe(0);
  });

  it("将军播 1.5 秒（lead），将和四周的子拿着、炮架拿着；「少」0.52 秒不推；「关」不播", () => {
    const g = xqAfter(LINES.pao);
    const s = setup("normal", { cols: 9, n: 90 });
    g.pos.cells.forEach((v: number, i: number) => (s.cells[i] = v));
    const king = g.pos.kings[BLACK];
    const ck = checkKind(s.cells, king, toOf(mv("b4e4")));
    expect(checkMove(s.A, { from: mv("b4e4") & 127, to: toOf(mv("b4e4")), piece: s.cells[toOf(mv("b4e4"))], king, check: ck })).toBe(true);
    expect(s.lifted.has(king)).toBe(true);
    expect(s.lifted.has(ck!.screen!)).toBe(true);
    expect(s.feel.remaining("lead")).toBe(CHECK_DUR);
    s.loop.step(16);
    s.loop.step(CHECK_DUR);
    expect(s.lifted.size).toBe(0);
    const l = setup("less", { cols: 9, n: 90 });
    g.pos.cells.forEach((v: number, i: number) => (l.cells[i] = v));
    checkMove(l.A, { from: mv("b4e4") & 127, to: toOf(mv("b4e4")), piece: 6, king, check: ck });
    expect(l.feel.remaining()).toBe(CHECK_LESS);
    expect([...l.lifted.keys()].sort()).toEqual([king, ck!.screen!, toOf(mv("b4e4"))].sort());
    const o = setup("off", { cols: 9, n: 90 });
    expect(checkMove(o.A, { from: 0, to: 1, piece: 5, king, check: ck })).toBe(false);
  });
});

describe("大错被拦：景深", () => {
  it("包络：0.25 秒糊开，停到 0.65 秒，1.1 秒回清", () => {
    expect(dofK(0)).toBe(0);
    expect(dofK(BLOCK.in)).toBeCloseTo(1, 5);
    expect(dofK(600)).toBeCloseTo(1, 5);
    expect(dofK(BLOCK.dur)).toBeCloseTo(0, 5);
    expect(plateStyle(1).filter).toContain("blur(2.40px)");
    expect(plateStyle(1, "less").filter).toBe("");
    expect(Number(plateStyle(1, "less").opacity)).toBeCloseTo(0.7, 5);
    expect(plateStyle(0)).toEqual({ filter: "", opacity: "" });
  });

  it("五子棋：亮的是她那条线上的三颗和她能连的两点", () => {
    const cells = new Array(225).fill(0);
    for (const c of ["H8", "H7", "I6"].map(at15)) cells[c] = 1;
    for (const c of ["F8", "F7", "F9"].map(at15)) cells[c] = 2;
    const f = gomokuFocus(cells, at15("H6"), 1, 2, null, threats);
    expect(f.keys.sort()).toEqual(["F7", "F8", "F9"].map(at15).sort());
    expect(f.points.sort()).toEqual(["F6", "F10"].map(at15).sort());
  });

  it("围棋：贴着出事那块的她的子、那块的气；象棋：她最好那一着的子、要吃的子、两着的落点", () => {
    // 9 路：你的子 40 被白 31、39 围着，气 41、49
    const cells = new Array(81).fill(0);
    cells[40] = 1;
    cells[31] = 2;
    cells[39] = 2;
    const f = goFocus(cells, 9, 40, 1, [{ stones: [40] }]);
    expect(f.keys.sort()).toEqual([31, 39]);
    expect(f.points.sort()).toEqual([41, 49]);
    const xc = new Array(90).fill(0);
    xc[10] = 5;
    xc[19] = 13;
    expect(xiangqiFocus(xc, { best: [{ move: 10 | (19 << 7) }, { move: 30 | (31 << 7) }] })).toEqual({ keys: [10, 19], points: [19, 31] });
  });

  it("棋盘那一层糊开变淡、要紧的几颗拿着；约 1.1 秒回清、样式复原；「少」只变淡；「关」不播", () => {
    const s = setup();
    s.cells[1] = 2;
    s.cells[2] = 2;
    const h = blockFocus(s.A, { keys: [1, 2], points: [3, 4] });
    expect(h).not.toBeNull();
    expect([...s.lifted.keys()].sort()).toEqual([1, 2]);
    s.loop.step(400);
    expect(s.board.style.filter).toContain("blur(");
    expect(Number(s.board.style.opacity)).toBeLessThan(1);
    s.loop.step(BLOCK.dur);
    expect(s.board.style.filter).toBe("");
    expect(s.board.style.opacity).toBe("");
    expect(s.lifted.size).toBe(0);
    expect(s.loop.pending()).toBe(false);
    const l = setup("less");
    blockFocus(l.A, { keys: [], points: [] });
    l.loop.step(400);
    expect(l.board.style.filter).toBe("");
    expect(Number(l.board.style.opacity)).toBeLessThan(1);
    // 小笺收起（选了哪个都一样）：直接回清
    const s2 = setup();
    const h2 = blockFocus(s2.A, { keys: [], points: [] });
    s2.loop.step(300);
    h2!.end();
    expect(s2.board.style.filter).toBe("");
    expect(blockFocus(setup("off").A, { keys: [], points: [] })).toBeNull();
  });
});

describe("好棋", () => {
  it("和插件里她夸你的那一条同一个标准（五子棋、象棋的阈值，五子棋、围棋逐条对）", () => {
    expect(GOOD_GOMOKU.quiet).toBe(THRESHOLDS.quietTurns);
    expect(GOOD_GOMOKU.diff).toBe(THRESHOLDS.goodDiff);
    expect(GOOD_GOMOKU.gain).toBe(THRESHOLDS.goodGain);
    expect([...GOOD_GOMOKU.labels].sort()).toEqual([...STRONG_LABELS].sort());
    expect(GOOD_XQ).toEqual({ quietRounds: XQ_MOMENT.quietRounds, loss: XQ_MOMENT.goodLoss, gain: XQ_MOMENT.goodGain });
    const base = { by: "you", turn: 9, diff: 1, score: 30, before: 0, label: "none", note: "none" };
    for (const p of [base, { ...base, turn: 3 }, { ...base, diff: 6 }, { ...base, score: 10 }, { ...base, score: 10, label: "open4" }, { ...base, by: "her" }]) {
      const said = judge(p as any, [], freshMoments(), { guide: true, aided: false })?.id === "you-good";
      expect(gomokuGood(p), JSON.stringify(p)).toBe(said);
    }
    // 用了帮助（被拦一下不算）：她换成老师的口气，这里不夸
    expect(gomokuGood(base, ["followed"])).toBe(false);
    expect(gomokuGood(base, ["confirm"])).toBe(true);
    const gp = { by: "you", turn: 12, errors: [], good: [{ kind: "capture", size: 4, stones: [] }], score: 0, before: 0 };
    for (const [p, size] of [[gp, 9], [{ ...gp, turn: 3 }, 9], [{ ...gp, turn: 8 }, 19], [{ ...gp, good: [] }, 9]] as [any, number][]) {
      const st = { lastAt: -99, mustAt: -99, losingSaid: true, winningSaid: true } as any;
      expect(goGood(p, size), JSON.stringify(p)).toBe(judgeGo(p, size, st, { guide: true, aided: false })?.id === "good");
    }
    const xp = { by: "you", loss: 5, move: 7, best: [{ move: 7 }], score: 40, before: 10, mate: 0, mateBefore: 0, labels: [] };
    expect(xiangqiGood(xp, { round: 12 })).toBe(true);
    expect(xiangqiGood(xp, { round: 4 })).toBe(false);
    expect(xiangqiGood({ ...xp, best: [{ move: 8 }] }, { round: 12 })).toBe(false);
  });

  it("落定那一刻起：圆相、字往上漂、淡掉，1.3 秒后 rAF 停；「关」不播", () => {
    const s = setup();
    expect(goodMark(s.A, { cell: 5, at: 300 })).toBe(true);
    s.loop.step(1700);
    expect(s.loop.pending()).toBe(false);
    expect(goodMark(setup("off").A, { cell: 5 })).toBe(false);
  });
});

describe("「负」的终局：棋盘往下沉 1.5 像素再慢慢回来", () => {
  it("曲线：最深 1.5 像素，播完回到 0", () => {
    let max = 0;
    for (let t = 0; t <= END_DUR.lose; t += 10) max = Math.max(max, loseSink(t));
    expect(max).toBeCloseTo(LOSE_SINK.px, 1);
    expect(loseSink(0)).toBe(0);
    expect(loseSink(END_DUR.lose)).toBe(0);
  });

  it("只动棋盘层（#board、#fx），「少」「关」没有", () => {
    for (const m of ["normal", "less"] as const) {
      const s = setup(m);
      s.feel.play({ dur: 1000, frame: (c: any) => c.sink(1.5) });
      s.loop.step(500);
      if (m === "normal") expect(s.board.style.translate).toBe("0.00px 1.50px");
      else expect(s.board.style.translate ?? "").toBe("");
      s.loop.step(600);
      expect(s.board.style.translate ?? "").toBe("");
    }
  });
});

describe("主题方案", () => {
  it("三份方案浅色、深色都有 --ink-hill（负、认输的大字和墨烟）", () => {
    for (const f of ["theme-ink", "theme-tianshu", "theme-wood"]) {
      const css = readFileSync(new URL(`../docs/minigames/board-games/options/${f}.css`, import.meta.url), "utf8");
      const dark = css.indexOf(':root[data-theme="dark"] {');
      expect(dark, f).toBeGreaterThan(0);
      expect(css.slice(0, dark), f).toMatch(/--ink-hill:\s*#[0-9a-f]{6}/i);
      expect(css.slice(dark), f).toMatch(/--ink-hill:\s*#[0-9a-f]{6}/i);
    }
  });
});
