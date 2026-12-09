// 桌上的摆件放哪（web/feel-props.js）：棋罐、棋盒在棋盘旁边的桌面上，不压棋盘、不压纸签。
import { describe, expect, it } from "vitest";
import { TOP_CLEAR, extrasFor, leftPropBottom, propBox, propsFor, propsKey, rightPropTop, type Box, type Prop } from "../web/feel-props.js";

const bowls = (l: Prop[]) => l.filter((p): p is Extract<Prop, { type: "bowl" }> => p.type === "bowl");

describe("桌上的摆件", () => {
  // 两边各一只棋罐：你那只（你执的那一色）在窗口右下角，她那只在左上角（左上那一簇下面）
  it("五子棋、围棋宽窗口：你那只罐在窗口右下角、她那只在左上角（让开左上那一簇）；都不伸进盘", () => {
    for (const kind of ["gomoku", "go"]) {
      const board = { x: 52, y: 20, s: 660 };
      const W = 900;
      const H = 700;
      for (const you of [1, 2] as const) {
        const l = bowls(propsFor({ kind, W, H, board, you }));
        const mine = l.find((p) => p.color === you)!;
        const hers = l.find((p) => p.color !== you)!;
        expect(hers.x + hers.r).toBeLessThanOrEqual(board.x);
        expect(hers.y - hers.r).toBeGreaterThanOrEqual(50);
        expect(mine.x - mine.r).toBeGreaterThanOrEqual(board.x + board.s);
        expect(mine.x - mine.r).toBeLessThan(W);
        expect(mine.y + mine.r).toBeLessThanOrEqual(H);
        expect(mine.y).toBeGreaterThan(H / 2);
      }
    }
  });

  it("两边桌面宽：整只都在画面里，挨着棋盘", () => {
    const board = { x: 230, y: 20, s: 660 };
    const W = 1120;
    const l = bowls(propsFor({ kind: "go", W, H: 700, board, you: 1 }));
    const b = l.find((p) => p.color === 2)!;
    const w = l.find((p) => p.color === 1)!;
    expect(b.x - b.r).toBeGreaterThanOrEqual(0);
    expect(board.x - (b.x + b.r)).toBeLessThanOrEqual(40);
    expect(w.x + w.r).toBeLessThanOrEqual(W);
    expect(w.x - w.r - (board.x + board.s)).toBeLessThanOrEqual(40);
  });

  // 两只棋盒：
  // 你那只装你吃的、在窗口右下角；她那只装她吃的、在左上角
  it("象棋：两只棋盒，你那只（装你吃的）在窗口右下角、她那只（装她吃的）在左上角；吃了子 key 就变（光照层重新合成）", () => {
    const board = { x: 60, y: 20, s: 640 };
    const H = 700;
    const none = propsFor({ kind: "xiangqi", W: 900, H, board }).filter((p) => p.type === "box");
    expect(none.map((p) => p.type === "box" && p.who)).toEqual(["her", "you"]);
    expect(none[0].x).toBeLessThan(board.x);
    expect(none[0].y).toBeLessThan(H / 2);
    expect(none[1].x).toBeGreaterThan(board.x + board.s);
    expect(none[1].y).toBeGreaterThan(H / 2);
    const caps = [
      { face: "炮", red: false, dark: false, by: "you" as const },
      { face: "马", red: true, dark: false, by: "her" as const },
      { face: "卒", red: false, dark: false, by: "you" as const },
    ];
    const two = propsFor({ kind: "xiangqi", W: 900, H, board, caps }).filter((p) => p.type === "box");
    expect(two.map((p) => (p.type === "box" ? p.pieces.map((q) => q.face).join("") : ""))).toEqual(["马", "炮卒"]);
    expect(propsKey(two)).not.toBe(propsKey(none));
  });

  it("棋盘没摆（课表、地图）不放", () => {
    expect(propsFor({ kind: "go", W: 766, H: 700, board: null })).toEqual([]);
  });
});

// 四种窗口里棋盘摆在哪（#wrap 里的 CSS 像素，和页面量出来的一样）：默认窗口、宽、中、手机横屏
const SIZES = {
  "1440x900": { W: 1440, H: 900, board: { x: 329, y: 46, s: 818 } },
  "1200x780": { W: 1200, H: 780, board: { x: 267, y: 46, s: 698 } },
  "900x640": { W: 900, H: 640, board: { x: 182, y: 46, s: 558 } },
  "844x390": { W: 844, H: 390, board: { x: 238, y: 0, s: 390 } },
} as const;
const hit = (a: Box, b: Box, pad = 0) => a.x0 < b.x1 + pad && b.x0 < a.x1 + pad && a.y0 < b.y1 + pad && b.y0 < a.y1 + pad;
const types = (l: Prop[]) => l.map((p) => p.type).sort();

describe("竹简、茶杯、茶壶", () => {
  it("宽窗口、默认窗口、手机横屏：棋盘右边那一条靠下一卷竹简、一只杯，右上角一把壶；中等窗口竹简放不下，只放杯和壶", () => {
    for (const [name, o] of Object.entries(SIZES)) {
      const l = extrasFor({ kind: "gomoku", ...o });
      expect(types(l), name).toEqual(name === "900x640" ? ["cup", "teapot"] : ["bamboo", "cup", "teapot"]);
    }
  });

  it("都在棋盘右边、窗口里，不压棋盘、不压你那只罐，彼此不叠；壶在上头，竹简、杯在下半截挨着罐", () => {
    for (const [name, o] of Object.entries(SIZES)) {
      const all = propsFor({ kind: "gomoku", ...o, you: 1 });
      const mine = propBox(all.find((p) => p.type === "bowl" && p.color === 1)!);
      const extra = all.filter((p) => p.type === "bamboo" || p.type === "cup" || p.type === "teapot");
      const boardBox = { x0: o.board.x, y0: o.board.y, x1: o.board.x + o.board.s, y1: o.board.y + o.board.s };
      for (const p of extra) {
        const b = propBox(p);
        expect(b.x0, `${name} ${p.type}`).toBeGreaterThan(boardBox.x1);
        expect(b.x1, `${name} ${p.type}`).toBeLessThanOrEqual(o.W);
        expect(b.y0, `${name} ${p.type}`).toBeGreaterThanOrEqual(TOP_CLEAR);
        expect(hit(b, mine), `${name} ${p.type} 压着罐`).toBe(false);
      }
      for (let i = 0; i < extra.length; i++) for (let j = i + 1; j < extra.length; j++) expect(hit(propBox(extra[i]), propBox(extra[j])), name).toBe(false);
      const pot = extra.find((p) => p.type === "teapot")!;
      const cup = extra.find((p) => p.type === "cup")!;
      expect(pot.y).toBeLessThan(cup.y);
      expect(cup.y).toBeGreaterThan(o.H / 2);
      expect(propBox(cup).y1).toBeLessThan(rightPropTop("gomoku", o.board.s, o.H));
    }
  });

  it("同一局、同样的窗口：每次摆得一样（不跳）；三种棋各一套样子", () => {
    const o = SIZES["1200x780"];
    expect(propsKey(extrasFor({ kind: "go", ...o }))).toBe(propsKey(extrasFor({ kind: "go", ...o })));
    expect(propsKey(extrasFor({ kind: "go", ...o }))).not.toBe(propsKey(extrasFor({ kind: "gomoku", ...o })));
  });

  it("限时（香盒占着右边那一条）：竹简让开不放，杯挪到香盒和刻度数字右边、放不下就不放；壶不压香盒", () => {
    for (const [name, o] of Object.entries(SIZES)) {
      const all = propsFor({ kind: "gomoku", ...o, incense: true });
      const inc = all.find((p) => p.type === "incense");
      if (!inc || inc.type !== "incense") continue;
      expect(all.some((p) => p.type === "bamboo"), name).toBe(false);
      const ib = { ...propBox(inc), x1: inc.x + inc.w / 2 + 30 };
      for (const p of all.filter((q) => q.type === "cup" || q.type === "teapot")) expect(hit(propBox(p), ib), `${name} ${p.type}`).toBe(false);
      const cup = all.find((p) => p.type === "cup");
      if (cup) expect(propBox(cup).x0).toBeGreaterThan(ib.x1);
    }
    // 宽窗口香盒右边还放得下杯；中等窗口放不下
    expect(propsFor({ kind: "gomoku", ...SIZES["1200x780"], incense: true }).some((p) => p.type === "cup")).toBe(true);
    expect(propsFor({ kind: "gomoku", ...SIZES["900x640"], incense: true }).some((p) => p.type === "cup")).toBe(false);
  });

  it("题签、新局页占着右边那一条（extras: false）不放；棋盘没摆不放", () => {
    const l = propsFor({ kind: "gomoku", ...SIZES["1200x780"], extras: false });
    expect(types(l)).toEqual(["bowl", "bowl"]);
    expect(extrasFor({ kind: "gomoku", W: 1200, H: 780, board: null })).toEqual([]);
  });
});

describe("罐、盒不给字让路", () => {
  it("她那只罐 / 盒的位置只看棋盘：上沿和棋盘齐、最高到左上「枰」下面，窗口窄了也不往下挪", () => {
    for (const kind of ["gomoku", "go", "xiangqi"]) {
      for (const [name, o] of Object.entries(SIZES)) {
        const her = propsFor({ kind, ...o, you: 1 }).find((p) => (p.type === "bowl" && p.color === 2) || (p.type === "box" && p.who === "her"))!;
        const top = propBox(her).y0;
        expect(top, `${kind} ${name}`).toBe(Math.max(o.board.y, TOP_CLEAR));
        expect(propBox(her).y1, `${kind} ${name}`).toBe(leftPropBottom(kind, o.board.s, o.board.y));
      }
    }
  });

  it("旧的 topClear（按最左那一列、状态的字往下挪）不再起作用", () => {
    const o = SIZES["900x640"];
    const a = propsFor({ kind: "gomoku", ...o });
    const b = propsFor({ kind: "gomoku", ...o, topClear: 300 } as Parameters<typeof propsFor>[0]);
    expect(propsKey(b)).toBe(propsKey(a));
  });
});

