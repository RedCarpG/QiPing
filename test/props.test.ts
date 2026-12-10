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

// 几种窗口里棋盘摆在哪（#wrap 里的 CSS 像素，和页面量出来的一样）：很宽、默认窗口、宽、中、两种手机横屏
const SIZES = {
  "1920x1080": { W: 1920, H: 1080, board: { x: 478, y: 46, s: 998 } },
  "1440x900": { W: 1440, H: 900, board: { x: 329, y: 46, s: 818 } },
  "1200x780": { W: 1200, H: 780, board: { x: 267, y: 46, s: 698 } },
  "900x640": { W: 900, H: 640, board: { x: 182, y: 46, s: 558 } },
  "844x390": { W: 844, H: 390, board: { x: 238, y: 0, s: 390 } },
  "667x375": { W: 667, H: 375, board: { x: 164, y: 0, s: 375 } },
} as const;
const hit = (a: Box, b: Box, pad = 0) => a.x0 < b.x1 + pad && b.x0 < a.x1 + pad && a.y0 < b.y1 + pad && b.y0 < a.y1 + pad;
const types = (l: Prop[]) => l.map((p) => p.type).sort();

describe("竹简、茶杯、茶壶", () => {
  const mineOf = (l: Prop[]) => l.filter((p) => (p.type === "cup" || p.type === "teapot") && p.who === "you");
  const hersOf = (l: Prop[]) => l.filter((p) => (p.type === "cup" || p.type === "teapot") && p.who === "her");
  // 壶身是圆的：壶嘴伸向杯时两个外框会叠一角，按壶身的圆和杯的圆算碰不碰
  const touches = (a: Prop, b: Prop) => {
    if ((a.type === "teapot" && b.type === "cup") || (a.type === "cup" && b.type === "teapot")) {
      const pot = a.type === "teapot" ? a : (b as Extract<Prop, { type: "teapot" }>);
      const cup = a.type === "cup" ? a : (b as Extract<Prop, { type: "cup" }>);
      return Math.hypot(pot.x - cup.x, pot.y - cup.y) < pot.R + cup.r;
    }
    return hit(propBox(a), propBox(b));
  };

  it("右边那一条靠下一卷竹简（中等窗口、小的手机横屏放不下）；右上角她的壶和杯；棋盘左下角你的杯", () => {
    for (const [name, o] of Object.entries(SIZES)) {
      const narrow = name === "900x640" || name === "667x375";
      const l = extrasFor({ kind: "gomoku", ...o });
      expect(types(l), name).toEqual(narrow ? ["cup", "cup", "teapot"] : ["bamboo", "cup", "cup", "teapot"]);
      expect(hersOf(l).map((p) => p.type).sort(), name).toEqual(["cup", "teapot"]);
      expect(mineOf(l).map((p) => p.type), name).toEqual(["cup"]);
    }
  });

  it("她的壶、杯和竹简在棋盘右边，你的杯在棋盘左边她那只罐底下；都在窗口里，不压棋盘、罐，彼此不碰", () => {
    for (const [name, o] of Object.entries(SIZES)) {
      const all = propsFor({ kind: "gomoku", ...o, you: 1 });
      const bowlsBox = all.filter((p) => p.type === "bowl").map(propBox);
      const extra = all.filter((p) => p.type === "bamboo" || p.type === "cup" || p.type === "teapot");
      const mine = mineOf(extra);
      const her = propBox(all.find((p) => p.type === "bowl" && p.color === 2)!);
      for (const p of extra) {
        const b = propBox(p);
        const at = `${name} ${p.type} ${"who" in p ? p.who : ""}`;
        if (mine.includes(p)) {
          expect(b.x1, at).toBeLessThan(o.board.x);
          expect(b.x0, at).toBeGreaterThanOrEqual(0);
          expect(b.y0, at).toBeGreaterThan(her.y1);
          expect(b.y1, at).toBeLessThanOrEqual(Math.min(o.H, o.board.y + o.board.s));
        } else {
          expect(b.x0, at).toBeGreaterThan(o.board.x + o.board.s);
          expect(b.x1, at).toBeLessThanOrEqual(o.W);
          expect(b.y0, at).toBeGreaterThanOrEqual(TOP_CLEAR);
        }
        for (const bb of bowlsBox) expect(hit(b, bb), `${at} 压着罐`).toBe(false);
      }
      for (let i = 0; i < extra.length; i++) for (let j = i + 1; j < extra.length; j++) expect(touches(extra[i], extra[j]), name).toBe(false);
      const pot = hersOf(extra).find((p) => p.type === "teapot")!;
      const cup = hersOf(extra).find((p) => p.type === "cup")!;
      // 她的杯就在壶旁边
      expect(Math.hypot(cup.x - pot.x, cup.y - pot.y), name).toBeLessThan(pot.R * 2.6);
      expect(mineOf(extra).find((p) => p.type === "cup"), name).toBeTruthy();
    }
  });

  it("两只杯是一套：一样大小，茶剩得不一样多、茶渍（seed）不一样", () => {
    const l = extrasFor({ kind: "go", ...SIZES["1200x780"] });
    const [a, b] = l.filter((p): p is Extract<Prop, { type: "cup" }> => p.type === "cup");
    expect(a.r).toBe(b.r);
    expect(a.tea).not.toBe(b.tea);
    expect(a.seed).not.toBe(b.seed);
    expect(propsKey([a])).not.toBe(propsKey([{ ...a, tea: b.tea }]));
  });

  it("不压 avoid：圆的一块（按圆算）在她的杯默认的地方，杯换到壶的另一边；「对话」在你的杯那里，杯往上挪", () => {
    const o = SIZES["1200x780"];
    const herCup = (l: Prop[]) => l.find((p): p is Extract<Prop, { type: "cup" }> => p.type === "cup" && p.who === "her")!;
    const base = herCup(extrasFor({ kind: "gomoku", ...o }));
    const moon = { x0: base.x - 30, y0: base.y - 30, x1: base.x + 30, y1: base.y + 30, round: true };
    const l = extrasFor({ kind: "gomoku", ...o, avoid: [moon] });
    const moved = herCup(l);
    expect(moved).toBeTruthy();
    expect(Math.hypot(moved.x - base.x, moved.y - base.y)).toBeGreaterThan(30 * 0.84 + moved.r);
    const myBase = extrasFor({ kind: "gomoku", ...o }).find((p) => p.type === "cup" && p.who === "you")!;
    const chat = { x0: myBase.x - 50, y0: myBase.y - 10, x1: myBase.x + 50, y1: myBase.y + 40 };
    const mine = extrasFor({ kind: "gomoku", ...o, avoid: [chat] }).find((p) => p.type === "cup" && p.who === "you");
    expect(mine).toBeTruthy();
    expect(hit(propBox(mine!), chat)).toBe(false);
  });

  it("同一局、同样的窗口：每次摆得一样（不跳）；三种棋各一套样子", () => {
    const o = SIZES["1200x780"];
    expect(propsKey(extrasFor({ kind: "go", ...o }))).toBe(propsKey(extrasFor({ kind: "go", ...o })));
    expect(propsKey(extrasFor({ kind: "go", ...o }))).not.toBe(propsKey(extrasFor({ kind: "gomoku", ...o })));
  });

  it("限时（香盒占着右边那一条）：竹简挪到香盒右边（宽窗口照放，窄了少几根、小一号，中等窗口放不下）；不压香盒、壶、杯；你的杯照旧在棋盘左下角", () => {
    const kept: string[] = [];
    for (const [name, o] of Object.entries(SIZES)) {
      const all = propsFor({ kind: "gomoku", ...o, incense: true });
      const inc = all.find((p) => p.type === "incense");
      if (!inc || inc.type !== "incense") continue;
      const ib = { ...propBox(inc), x1: inc.x + inc.w / 2 + 30 };
      const bam = all.find((p) => p.type === "bamboo");
      if (bam) {
        kept.push(name);
        const b = propBox(bam);
        expect(b.x0, name).toBeGreaterThanOrEqual(ib.x1);
        expect(b.x1, name).toBeLessThanOrEqual(o.W - 34);
        for (const p of hersOf(all)) expect(touches(p, bam), `${name} ${p.type}`).toBe(false);
      }
      for (const p of hersOf(all)) expect(hit(propBox(p), ib), `${name} ${p.type}`).toBe(false);
      expect(mineOf(all).length, name).toBe(1);
    }
    expect(kept).toEqual(expect.arrayContaining(["1920x1080", "1440x900", "1200x780"]));
    expect(kept).not.toContain("900x640");
  });

  it("她的壶挨着棋盘右上角（贴着棋盘右沿、在桌面上沿），杯就在壶旁边；背景画上的月不让", () => {
    for (const [name, o] of Object.entries(SIZES)) {
      const l = extrasFor({ kind: "gomoku", ...o });
      const pot = l.find((p) => p.type === "teapot")!;
      const cup = l.find((p) => p.type === "cup" && p.who === "her")!;
      expect(pot, name).toBeTruthy();
      expect(cup, name).toBeTruthy();
      const right = o.board.x + o.board.s;
      expect(propBox(pot).x0 - right, name).toBeGreaterThanOrEqual(0);
      expect(propBox(pot).x0 - right, name).toBeLessThanOrEqual(14);
      expect(propBox(pot).y0, name).toBeLessThanOrEqual(Math.max(o.board.y + 10, TOP_CLEAR) + 4);
      expect(Math.hypot(cup.x - pot.x, cup.y - pot.y), name).toBeLessThan(pot.R * 2.6);
    }
  });

  it("右上角那一排窗口按钮（avoid）压不着壶、杯", () => {
    for (const [name, o] of Object.entries(SIZES)) {
      const acts = { x0: o.W - 140, y0: 0, x1: o.W, y1: 54 };
      for (const p of extrasFor({ kind: "gomoku", ...o, avoid: [acts] }).filter((q) => q.type !== "bamboo")) expect(hit(propBox(p), acts), `${name} ${p.type}`).toBe(false);
    }
  });

  it("题签、新局页占着右边那一条（extras: false）：右边、右上角的不放，左下角你的杯照放；棋盘没摆不放", () => {
    for (const [name, o] of Object.entries(SIZES)) {
      const l = propsFor({ kind: "gomoku", ...o, extras: false });
      expect(types(l), name).toEqual(["bowl", "bowl", "cup"]);
      const mine = mineOf(l)[0];
      expect(mine && propsKey([mine]), name).toBe(propsKey(mineOf(propsFor({ kind: "gomoku", ...o }))));
    }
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

