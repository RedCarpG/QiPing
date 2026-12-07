import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  MARK,
  SHOULD_ALPHA,
  drawCursor,
  drawFlash,
  drawFrom,
  drawHint,
  drawHintMoves,
  drawLast,
  drawLastRing,
  drawPath,
  drawPending,
  drawPicked,
  drawShould,
  drawStrike,
  markColors,
  shouldGeometry,
} from "../web/marks.js";

const web = (f: string) => readFileSync(join(__dirname, "..", "web", f), "utf8");

type Op = { op: string; args: unknown[]; fill?: unknown; stroke?: unknown; dash?: number[]; alpha?: number };

/** 记下画了什么的假 2D 上下文：每次 stroke / fill / fillText 记下当时的颜色、虚线、透明度。 */
function fake() {
  const ops: Op[] = [];
  let dash: number[] = [];
  const g = {
    fillStyle: "" as unknown,
    strokeStyle: "" as unknown,
    lineWidth: 0,
    lineCap: "",
    lineJoin: "",
    globalAlpha: 1,
    font: "",
    textAlign: "",
    textBaseline: "",
    save: () => ops.push({ op: "save", args: [] }),
    restore: () => ops.push({ op: "restore", args: [] }),
    beginPath: () => {},
    closePath: () => {},
    moveTo: (...args: unknown[]) => ops.push({ op: "moveTo", args }),
    lineTo: () => {},
    setLineDash: (d: number[]) => (dash = d),
    arc: (...args: unknown[]) => ops.push({ op: "arc", args }),
    stroke: () => ops.push({ op: "stroke", args: [], stroke: g.strokeStyle, dash, alpha: g.globalAlpha }),
    fill: () => ops.push({ op: "fill", args: [], fill: g.fillStyle, alpha: g.globalAlpha }),
    fillText: (...args: unknown[]) => ops.push({ op: "text", args, fill: g.fillStyle }),
  };
  return { g, ops };
}

const C = { cursor: "#1f4f86", cursorGlow: "rgba(31,79,134,.18)", hint: "#2f6f62", hintGlow: "rgba(47,111,98,.14)", mark: "#c23b22" };
const strokes = (ops: Op[]) => ops.filter((o) => o.op === "stroke");
const fills = (ops: Op[]) => ops.filter((o) => o.op === "fill");
const solid = (o: Op) => !o.dash || o.dash.length === 0;
const balanced = (ops: Op[]) => ops.filter((o) => o.op === "save").length === ops.filter((o) => o.op === "restore").length;

describe("记号：颜色管谁的、线型管真假", () => {
  it("颜色从三个主题变量读：--cursor 墨蓝、--hint 石青、--mark 朱", () => {
    const seen: string[] = [];
    const got = markColors((name, fb) => (seen.push(name), `v(${name})`));
    expect(got.cursor).toBe("v(--cursor)");
    expect(got.hint).toBe("v(--hint)");
    expect(got.mark).toBe("v(--mark)");
    expect(seen).not.toContain("--vermilion");
    expect(seen).not.toContain("--primer-mark");
  });

  it("最后一手：朱色实心点，不带晕", () => {
    const { g, ops } = fake();
    drawLast(g, 50, 50, 40, C);
    expect(fills(ops)).toHaveLength(1);
    expect(fills(ops)[0].fill).toBe(C.mark);
    expect(strokes(ops)).toHaveLength(0);
    expect(balanced(ops)).toBe(true);
  });

  it("象棋的最后一手、复盘正在看的那一手：贴着子的朱色细实线圈", () => {
    const { g, ops } = fake();
    drawLastRing(g, 50, 50, 40, C);
    const [s] = strokes(ops);
    expect(s.stroke).toBe(C.mark);
    expect(solid(s)).toBe(true);
    expect(ops.find((o) => o.op === "arc")!.args[2]).toBe(40 * MARK.ringOn);
  });

  it("来处：空心小点（不填），颜色照给的", () => {
    const { g, ops } = fake();
    drawFrom(g, 50, 50, 40, C.mark);
    expect(fills(ops)).toHaveLength(0);
    expect(strokes(ops)[0].stroke).toBe(C.mark);
    expect(solid(strokes(ops)[0])).toBe(true);
  });

  it("提示：石青虚线圈 + 淡底；一处不标号，两处以上右上角标", () => {
    const one = fake();
    drawHint(one.g, { x: 50, y: 50, step: 40, C, n: 1, count: 1 });
    expect(strokes(one.ops)[0].stroke).toBe(C.hint);
    expect(strokes(one.ops)[0].dash!.length).toBe(2);
    expect(fills(one.ops).map((o) => o.fill)).toEqual([C.hintGlow]);
    expect(one.ops.some((o) => o.op === "text")).toBe(false);
    const two = fake();
    drawHint(two.g, { x: 50, y: 50, step: 40, C, n: 2, count: 2, on: "#fff" });
    expect(two.ops.find((o) => o.op === "text")!.args[0]).toBe("2");
    expect(fills(two.ops).map((o) => o.fill)).toEqual([C.hintGlow, C.hint]);
    expect(balanced(two.ops)).toBe(true);
  });

  it("看这里套在子上：石青虚线圈、贴着子，不垫底", () => {
    const { g, ops } = fake();
    drawHint(g, { x: 50, y: 50, step: 40, C, onStone: true });
    expect(fills(ops)).toHaveLength(0);
    expect(strokes(ops)[0].stroke).toBe(C.hint);
    expect(strokes(ops)[0].dash!.length).toBe(2);
    expect(ops.find((o) => o.op === "arc")!.args[2]).toBe(40 * MARK.ringOn);
  });

  it("你的选择：墨蓝实线圈；空点上再加一颗墨蓝小点", () => {
    const empty = fake();
    drawPicked(empty.g, 50, 50, 40, C, true);
    expect(strokes(empty.ops)[0].stroke).toBe(C.cursor);
    expect(solid(strokes(empty.ops)[0])).toBe(true);
    expect(fills(empty.ops).map((o) => o.fill)).toEqual([C.cursor]);
    const onStone = fake();
    drawPicked(onStone.g, 50, 50, 40, C, false);
    expect(fills(onStone.ops)).toHaveLength(0);
    expect(strokes(onStone.ops)[0].stroke).toBe(C.cursor);
  });

  it("你那一手还没落定：墨蓝虚线圈", () => {
    const { g, ops } = fake();
    drawPending(g, 50, 50, 40, C);
    expect(strokes(ops)[0].stroke).toBe(C.cursor);
    expect(strokes(ops)[0].dash!.length).toBe(2);
  });

  it("光标：墨蓝四角括号（实线）+ 一圈淡光，三种棋一套尺寸", () => {
    const { g, ops } = fake();
    drawCursor(g, 100, 100, 40, C);
    expect(fills(ops).map((o) => o.fill)).toEqual([C.cursorGlow]);
    expect(strokes(ops)).toHaveLength(1);
    expect(strokes(ops)[0].stroke).toBe(C.cursor);
    expect(solid(strokes(ops)[0])).toBe(true);
    // 四只角
    expect(ops.filter((o) => o.op === "moveTo")).toHaveLength(4);
    const r = 40 * MARK.cursor;
    expect(ops.find((o) => o.op === "moveTo")!.args).toEqual([100 - r, 100 - (r - r * MARK.cursorArm)]);
  });

  it("错着：朱色斜划，一笔由粗到细", () => {
    const { g, ops } = fake();
    drawStrike(g, 50, 50, 40, C);
    const s = strokes(ops);
    expect(s.length).toBeGreaterThan(3);
    expect(s.every((o) => o.stroke === C.mark && solid(o))).toBe(true);
    expect(balanced(ops)).toBe(true);
  });

  it("点错：朱 ×，透明度照给的", () => {
    const { g, ops } = fake();
    drawFlash(g, 50, 50, 40, C, 0.4);
    expect(strokes(ops)).toHaveLength(1);
    expect(strokes(ops)[0].stroke).toBe(C.mark);
    expect(strokes(ops)[0].alpha).toBe(0.4);
    expect(ops.filter((o) => o.op === "moveTo")).toHaveLength(2);
  });

  it("演示的路：石青虚线 + 实心箭头", () => {
    const { g, ops } = fake();
    drawPath(
      g,
      [
        [0, 0],
        [40, 0],
        [80, 40],
      ],
      40,
      C,
    );
    expect(strokes(ops)[0].stroke).toBe(C.hint);
    expect(strokes(ops)[0].dash!.length).toBe(2);
    expect(fills(ops)[0].fill).toBe(C.hint);
  });
});

describe("象棋的提示：从起点到落点一支箭头", () => {
  const draw = (moves: Parameters<typeof drawHintMoves>[1]) => {
    const f = fake();
    drawHintMoves(f.g, moves, 40, C, "#fff", "serif");
    return f.ops;
  };
  const texts = (ops: Op[]) => ops.filter((o) => o.op === "text").map((o) => o.args);
  const badges = (ops: Op[]) => ops.filter((o) => o.op === "arc" && o.args[2] === shouldGeometry(40).badge).map((o) => o.args.slice(0, 2));
  const { dx, dy } = shouldGeometry(40);

  it("起点、落点石青虚线圈，之间虚线直箭头；一步不标号", () => {
    const ops = draw([{ from: [0, 200], to: [0, 0], onStone: false }]);
    expect(ops.filter((o) => o.op === "arc").map((o) => o.args.slice(0, 3))).toEqual([
      [0, 200, 40 * MARK.ringOn],
      [0, 0, 40 * MARK.ring],
      [0, 0, 40 * MARK.ring],
    ]);
    expect(strokes(ops)).toHaveLength(3);
    expect(strokes(ops).every((o) => o.stroke === C.hint && o.dash!.length === 2)).toBe(true);
    expect(ops.filter((o) => o.op === "moveTo")[0].args).toEqual([0, 200 - 40 * MARK.arrowFrom]);
    expect(texts(ops)).toHaveLength(0);
    expect(balanced(ops)).toBe(true);
  });

  it("只走一格：箭头靠里起", () => {
    const ops = draw([{ from: [0, 40], to: [0, 0], onStone: false }]);
    expect(ops.filter((o) => o.op === "moveTo")[0].args).toEqual([0, 40 - 40 * MARK.arrowFromShort]);
  });

  it("两步：号标在各自起点子上", () => {
    const ops = draw([
      { from: [0, 200], to: [0, 0], onStone: false },
      { from: [80, 200], to: [120, 120], onStone: true },
    ]);
    expect(texts(ops).map((a) => a[0])).toEqual(["1", "2"]);
    expect(badges(ops)).toEqual([
      [dx, 200 + dy],
      [80 + dx, 200 + dy],
    ]);
  });

  it("两步出自同一颗子：号标在各自落点上", () => {
    const ops = draw([
      { from: [0, 200], to: [0, 0], onStone: false },
      { from: [0, 200], to: [120, 200], onStone: false },
    ]);
    expect(badges(ops)).toEqual([
      [dx, dy],
      [120 + dx, 200 + dy],
    ]);
  });

  it("象棋棋盘的提示走这里", () => {
    expect(web("xiangqi-board-view.js")).toContain("drawHintMoves(g, ");
  });
});

describe("复盘「该下」三种棋一个画法", () => {
  const base = { x: 100, y: 80, step: 40, hint: "#2f7d74", on: "#fff", font: "serif" };

  it("一串几手：石青虚线圈 + 右上角石青小圆写第几手", () => {
    const { g, ops } = fake();
    drawShould(g, { ...base, n: 3, count: 6 });
    const k = shouldGeometry(40);
    const ring = strokes(ops)[0];
    expect(ring.stroke).toBe("#2f7d74");
    expect(ring.dash!.length).toBe(2);
    expect(ops.filter((o) => o.op === "arc")[0].args.slice(0, 3)).toEqual([100, 80, k.ring]);
    expect(ops.filter((o) => o.op === "arc")[1].args.slice(0, 3)).toEqual([100 + k.dx, 80 + k.dy, k.badge]);
    expect(fills(ops)[0].fill).toBe("#2f7d74");
    const text = ops.find((o) => o.op === "text")!;
    expect(text.args[0]).toBe("3");
    expect(text.fill).toBe("#fff");
    expect(balanced(ops)).toBe(true);
  });

  it("只有一手：只画圈，不写号", () => {
    const { g, ops } = fake();
    drawShould(g, { ...base, n: 1, count: 1 });
    expect(strokes(ops)).toHaveLength(1);
    expect(ops.some((o) => o.op === "text" || o.op === "fill")).toBe(false);
  });

  it("小棋盘上小圆不小于 7.5 像素；子半透明", () => {
    expect(shouldGeometry(20).badge).toBe(7.5);
    expect(shouldGeometry(60).badge).toBeCloseTo(11.4);
    expect(SHOULD_ALPHA).toBeGreaterThan(0.4);
    expect(SHOULD_ALPHA).toBeLessThan(0.75);
  });
});

describe("三块棋盘都调 marks.js，不各画各的", () => {
  const boards = ["board-view.js", "go-board-view.js", "xiangqi-board-view.js"];
  /** 一块棋盘的源码；五子棋、围棋连同它们共用的底子 stone-board.js（光标、两遍画在那里）。 */
  const boardSrc = (f: string) => (f === "xiangqi-board-view.js" ? web(f) : web(f) + web("stone-board.js"));

  it("都从 marks.js 引，都不再引 should-mark.js", () => {
    for (const f of boards) {
      const src = boardSrc(f);
      expect(src, f).toMatch(/from "\.\/marks\.js"/);
      expect(src, f).not.toContain("should-mark");
      expect(src, f).toContain("markColors(v)");
      expect(src, f).toMatch(/drawCursor\((B\.)?g, /);
      expect(src, f).toMatch(/drawShould\(g, \{[^}]*hint: colors\.hint/);
      expect(src, f).toMatch(/alpha: (shouldAt\.has\(s\) \? (\(stepped \? LINE_STEP\.alpha : )?|typeof should\.get\(i\)\.cur === "boolean" \? LINE_STEP\.alpha : )?SHOULD_ALPHA/);
      // 一步步摆的线（复盘「该下的」）也交给 marks.js 画
      expect(src, f).toMatch(/drawLineStep\(g, \{[^}]*hint: colors\.hint/);
      // 斜划、光标只在 marks.js 里有一份
      expect(src, f).not.toMatch(/Math\.sin\(t \* Math\.PI\)/);
      expect(src, f).not.toContain("cursorGlow: v(");
    }
  });

  it("围棋：做错也画斜划；点错打 ×；「看这里」、数气照石青", () => {
    const src = web("go-board-view.js");
    expect(src).toMatch(/drawStrike\(g, /);
    expect(src).toMatch(/drawFlash\(g, /);
    const css = readFileSync(join(__dirname, "..", "web", "go-theme.css"), "utf8");
    for (const m of css.matchAll(/--primer-mark:\s*([^;]+);/g)) expect(m[1].trim()).toBe("var(--hint)");
    expect(css).not.toContain("--primer-pick");
  });

  it("象棋：最后一手朱细圈 + 来处朱空心小点，去掉淡朱底和虚线方", () => {
    const src = web("xiangqi-board-view.js");
    expect(src).toMatch(/drawLastRing\(g, /);
    expect(src).toMatch(/drawFrom\(g, [^)]*colors\.mark\)/);
    expect(src).not.toContain("colors.lastEdge");
    expect(src).not.toMatch(/strokeRect\(fx - a/);
    const css = readFileSync(join(__dirname, "..", "web", "xiangqi-theme.css"), "utf8");
    expect(css).not.toContain("--xq-last");
  });

  it("光影的记号层还在：三块棋盘都还有 paintPass(\"marks\")", () => {
    for (const f of boards) expect(boardSrc(f), f).toContain('paintPass("marks")');
  });
});
