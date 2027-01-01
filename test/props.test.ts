// 桌上的摆件放哪（web/feel-props.js）：棋罐、棋盒在棋盘旁边的桌面上，不压棋盘、不压纸签。
import { describe, expect, it } from "vitest";
import { TOP_CLEAR, extrasFor, leftPropBottom, potTilt, propBox, propsFor, propsKey, rightPropTop, type Box, type Prop } from "../web/feel-props.js";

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

  it("她的壶、杯和竹简在棋盘右边，你的杯在棋盘左边她那只罐底下；都在窗口里（她的壶的右边可以出去一点），不压棋盘、罐，彼此不碰", () => {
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
          // 她的壶右边放不下时可以出窗口（茶具不缩小），最多出去罐的半径的 0.35 那么多；别的整只在窗口里
          expect(b.x1, at).toBeLessThanOrEqual(o.W + (p.type === "teapot" ? 30 : 0));
          expect(b.y0, at).toBeGreaterThanOrEqual(TOP_CLEAR);
        }
        for (const bb of bowlsBox) expect(hit(b, bb), `${at} 压着罐`).toBe(false);
      }
      for (let i = 0; i < extra.length; i++) for (let j = i + 1; j < extra.length; j++) expect(touches(extra[i], extra[j]), name).toBe(false);
      const pot = hersOf(extra).find((p) => p.type === "teapot")!;
      const cup = hersOf(extra).find((p) => p.type === "cup")!;
      // 她的壶就在杯旁边
      expect(Math.hypot(cup.x - pot.x, cup.y - pot.y), name).toBeLessThan(pot.R * 2.9);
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

  it("印和落款挪到棋盘左边（aside）：你的杯挪到它左边，不压它、也不压「对话」那一列", () => {
    const o = SIZES["1200x780"];
    const mineCup = (avoid: any[]) => extrasFor({ kind: "gomoku", ...o, avoid }).find((p) => p.type === "cup" && p.who === "you");
    const b = mineCup([])!;
    const talk = { x0: 0, y0: o.board.y + o.board.s * 0.6, x1: o.board.x, y1: o.H };
    const note = { x0: b.x - 8, y0: o.board.y + o.board.s * 0.2, x1: o.board.x - 4, y1: o.board.y + o.board.s * 0.58 };
    const c = mineCup([{ ...note, aside: true }, talk]);
    expect(c).toBeTruthy();
    expect(hit(propBox(c!), note)).toBe(false);
    expect(hit(propBox(c!), talk)).toBe(false);
    expect(c!.x).toBeLessThan(note.x0);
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

  it("她的杯挨着棋盘右沿（多空出一截，中等窗口壶的右边出窗口一点），壶嘴往左下斜一点（把在右上）：宽窗口壶在杯右上方、对着杯的右上沿，窄的壶在杯右边偏下、壶嘴从杯旁边擦过；整根壶嘴离杯沿留一点空、不伸到杯正上方；三种棋同一个方向", () => {
    // 点到线段的距离
    const seg = (px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
      const vx = bx - ax;
      const vy = by - ay;
      const k = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy)));
      return Math.hypot(px - ax - vx * k, py - ay - vy * k);
    };
    for (const kind of ["gomoku", "go", "xiangqi"]) {
      for (const [size, o] of Object.entries(SIZES)) {
        const name = `${kind} ${size}`;
        const l = extrasFor({ kind, ...o });
        const pot = l.find((p): p is Extract<Prop, { type: "teapot" }> => p.type === "teapot")!;
        const cup = l.find((p): p is Extract<Prop, { type: "cup" }> => p.type === "cup" && p.who === "her")!;
        expect(pot, name).toBeTruthy();
        expect(cup, name).toBeTruthy();
        const right = o.board.x + o.board.s;
        const top = Math.max(o.board.y + 10, TOP_CLEAR);
        expect(propBox(cup).x0 - right, name).toBeGreaterThanOrEqual(0);
        // 离棋盘右沿多空出一截（feel-props.js 的 TEA_CLEAR，最多罐的半径的 0.35）：右边放不下整组时壶的右边出窗口，不少让
        expect(propBox(cup).x0 - right, name).toBeLessThanOrEqual(14 + 30);
        if (size === "1920x1080" || size === "1440x900") expect(propBox(cup).x0 - right, name).toBeGreaterThanOrEqual(30);
        if (size === "1200x780" || size === "900x640") expect(propBox(cup).x0 - right, name).toBeGreaterThanOrEqual(28);
        expect(propBox(cup).x1, name).toBeLessThanOrEqual(o.W);
        const wide = !size.startsWith("900") && !size.startsWith("667") && !(kind === "xiangqi" && size === "844x390");
        expect(propBox(pot).y0, name).toBeGreaterThanOrEqual(top);
        expect(propBox(cup).y0 - top, name).toBeLessThan(pot.R * 2);
        if (wide) {
          // 宽的窗口壶在杯右上方：壶比杯高（壶的上沿挨着桌面上沿），杯往下让
          expect(pot.y, name).toBeLessThan(cup.y);
          expect(propBox(pot).y0, name).toBeLessThanOrEqual(top + 4);
        } else {
          // 窄的放不下：杯照旧挨着桌面上沿，壶在杯右边偏下
          expect(propBox(cup).y0, name).toBe(top);
        }
        // 壶在杯右边；转过以后右边最多出窗口罐的半径的 0.35 那么多（宽窗口整只在窗口里）
        expect(pot.x, name).toBeGreaterThan(cup.x);
        expect(propBox(pot).x1, name).toBeLessThanOrEqual(o.W + 30);
        if (size === "1920x1080" || size === "1440x900") expect(propBox(pot).x1, name).toBeLessThanOrEqual(o.W);
        // 出窗口的只是壶右边一小截，大半在窗口里
        expect(propBox(pot).x1 - o.W, name).toBeLessThan((propBox(pot).x1 - propBox(pot).x0) * 0.15);
        // 壶嘴朝左下、只斜一点（每个窗口都是），把在右上
        const tilt = (Math.atan2(Math.sin(pot.ang), -Math.cos(pot.ang)) * 180) / Math.PI;
        expect(tilt, name).toBeGreaterThanOrEqual(10 - 0.01);
        expect(tilt, name).toBeLessThanOrEqual(20);
        // 整根壶嘴（壶身边到嘴尖）不压杯：离杯沿 8 像素以上；也不伸到杯的正上方（热气从那里冒）
        const dx = Math.cos(pot.ang);
        const dy = Math.sin(pot.ang);
        const near = seg(cup.x, cup.y, pot.x + dx * pot.R, pot.y + dy * pot.R, pot.x + dx * pot.R * 1.8, pot.y + dy * pot.R * 1.8);
        expect(near - cup.r, name).toBeGreaterThanOrEqual(8 - 1e-6);
        for (let k = 0; k <= 8; k++) {
          const x = pot.x + dx * pot.R * (1 + (0.8 * k) / 8);
          const y = pot.y + dy * pot.R * (1 + (0.8 * k) / 8);
          expect(y < cup.y && Math.abs(x - cup.x) < cup.r, `${name} 壶嘴在杯正上方`).toBe(false);
        }
        expect(Math.hypot(pot.x - cup.x, pot.y - cup.y) - pot.R - cup.r, name).toBeGreaterThanOrEqual(8);
        // 宽的窗口壶嘴那条线还落在杯的右上沿
        if (size === "1920x1080" || size === "1440x900") {
          const fx = pot.x - cup.x;
          const fy = pot.y - cup.y;
          const b = fx * dx + fy * dy;
          const disc = b * b - (fx * fx + fy * fy - cup.r * cup.r);
          expect(disc, name).toBeGreaterThan(0);
          const t = -b - Math.sqrt(disc);
          const hit = (Math.atan2(pot.y + dy * t - cup.y, pot.x + dx * t - cup.x) * 180) / Math.PI;
          expect(hit, name).toBeLessThan(0);
          expect(hit, name).toBeGreaterThan(-90);
        }
      }
    }
  });

  it("壶嘴斜多少按 seed 定（同一种棋每次一样），都往下、在 10–18 度之间", () => {
    const pot = (kind: string) => extrasFor({ kind, ...SIZES["1440x900"] }).find((p): p is Extract<Prop, { type: "teapot" }> => p.type === "teapot")!;
    for (const kind of ["gomoku", "go", "xiangqi"]) expect(pot(kind).ang, kind).toBe(pot(kind).ang);
    const tilts = Array.from({ length: 40 }, (_, i) => potTilt(i + 1) * (180 / Math.PI));
    for (const t of tilts) {
      expect(t).toBeGreaterThanOrEqual(10);
      expect(t).toBeLessThanOrEqual(18);
    }
    expect(new Set(tilts.map((t) => Math.round(t))).size).toBeGreaterThan(3);
  });

  it("右上角那一排窗口按钮（avoid）压不着壶、杯", () => {
    for (const [name, o] of Object.entries(SIZES)) {
      const acts = { x0: o.W - 140, y0: 0, x1: o.W, y1: 54 };
      for (const p of extrasFor({ kind: "gomoku", ...o, avoid: [acts] }).filter((q) => q.type !== "bamboo")) expect(hit(propBox(p), acts), `${name} ${p.type}`).toBe(false);
    }
  });

  it("新局页、题签开着时没有另一套摆法：propsFor 里的竹简、茶具就是 extrasFor 只按棋盘和窗口摆的那一套；棋盘没摆不放", () => {
    for (const [name, o] of Object.entries(SIZES)) {
      const l = propsFor({ kind: "gomoku", ...o });
      const extra = l.filter((p) => p.type === "bamboo" || p.type === "cup" || p.type === "teapot");
      expect(propsKey(extra), name).toBe(propsKey(extrasFor({ kind: "gomoku", ...o })));
      expect(hersOf(l).map((p) => p.type).sort(), name).toEqual(["cup", "teapot"]);
    }
    expect(extrasFor({ kind: "gomoku", W: 1200, H: 780, board: null })).toEqual([]);
  });

  it("禁放区（keep）：竹简、壶、杯一样都不进去；照下着时摆得开就照摆，碰上了壶和杯先往右找不更低的地方，再换到右栏字底下那块空桌面，都不行才不摆，不缩小", () => {
    for (const [name, o] of Object.entries(SIZES)) {
      const free = extrasFor({ kind: "gomoku", ...o });
      // 禁放区不碰任何摆件：一样不变
      expect(propsKey(extrasFor({ kind: "gomoku", ...o, keep: [{ x0: -50, y0: -50, x1: -10, y1: -10 }] })), name).toBe(propsKey(free));
      // 右边那一条从棋盘右沿起整条都是禁放区：右边一样都不放，你的杯照旧
      const strip = { x0: o.board.x + o.board.s, y0: 0, x1: o.W, y1: o.H };
      const none = extrasFor({ kind: "gomoku", ...o, keep: [strip] });
      expect(types(none), name).toEqual(["cup"]);
      expect(mineOf(none).length, name).toBe(1);
      // 右上角一块（像右栏的标题和下一行）：壶、杯、竹简都不进去，放了的和原来一样大
      const head = { x0: o.board.x + o.board.s + 10, y0: 40, x1: o.board.x + o.board.s + 240, y1: 200 };
      const got = extrasFor({ kind: "gomoku", ...o, keep: [head] });
      for (const p of got) expect(hit(propBox(p), head), `${name} ${p.type}`).toBe(false);
      for (const p of got) {
        const was = free.find((q) => q.type === p.type && ("who" in q ? q.who : "") === ("who" in p ? p.who : ""));
        if (was && "r" in was && "r" in p) expect(p.r, `${name} ${p.type} 不缩小`).toBe(was.r);
        if (was && "R" in was && "R" in p) expect(p.R, `${name} ${p.type} 不缩小`).toBe(was.R);
      }
      // 换到字底下的：整只在禁放区最下沿以下，留白至少罐半径的 0.3 倍，不压你那只罐
      const u = Math.min(72, Math.max(40, o.board.s * 0.1));
      const yours = bowls(propsFor({ kind: "gomoku", ...o })).find((b) => b.color === 1)!;
      for (const p of got.filter((q) => q.type !== "cup" || q.who === "her")) {
        const b = propBox(p);
        if (b.y0 < head.y1) continue;
        expect(b.y0, `${name} ${p.type}`).toBeGreaterThanOrEqual(head.y1 + 0.3 * u - 1);
        expect(hit(b, propBox(yours)), `${name} ${p.type} 压罐`).toBe(false);
      }
    }
  });

  it("禁放区占满右上（像新局页、题签）：1200×780 宽窗口茶具换到右栏字底下那一块整组摆下，和不禁时一样大", () => {
    const o = { W: 1200, H: 780, board: { x: 92, y: 46, s: 698 } };
    const rows = [60, 115, 170, 230, 290, 350].map((y) => ({ x0: 800, y0: y, x1: 1160, y1: y + 46 }));
    const got = extrasFor({ kind: "go", ...o, keep: rows });
    const free = extrasFor({ kind: "go", ...o });
    const her = hersOf(got);
    expect(her.map((p) => p.type).sort()).toEqual(["cup", "teapot"]);
    for (const p of her) {
      expect(propBox(p).y0).toBeGreaterThan(396);
      const was = hersOf(free).find((q) => q.type === p.type)!;
      expect(propBox(p).x1 - propBox(p).x0).toBeCloseTo(propBox(was).x1 - propBox(was).x0, 5);
    }
  });

  it("她那只罐 / 盒横着压到最左那一列（rail）时挪到那一列底下；不压时不动；你的杯跟着让", () => {
    // 棋盘偏左（新局页）：她那只只能从窗口边上露进来，压着最左那一列
    const o = { W: 1200, H: 780, board: { x: 92, y: 46, s: 698 } };
    const rail = { right: 48, bottom: 262 };
    for (const kind of ["gomoku", "go", "xiangqi"]) {
      const l = propsFor({ kind, ...o, rail });
      const her = l.find((p) => (p.type === "bowl" && p.color === 2) || (p.type === "box" && p.who === "her"))!;
      expect(propBox(her).y0, kind).toBeGreaterThanOrEqual(rail.bottom + 10);
      expect(leftPropBottom(kind, o.board.s, o.board.y, o.board.x, rail), kind).toBeCloseTo(propBox(her).y1, 0);
      const mine = mineOf(l);
      for (const c of mine) expect(hit(propBox(c), propBox(her)), kind).toBe(false);
    }
    // 下着（棋盘居中）：左边放得下整只、不压那一列，照旧和棋盘上沿齐
    const play = SIZES["1200x780"];
    const top = (rl: typeof rail | null) => propBox(propsFor({ kind: "go", ...play, rail: rl }).find((p) => p.type === "bowl" && p.color === 2)!).y0;
    expect(top(rail)).toBe(top(null));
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

