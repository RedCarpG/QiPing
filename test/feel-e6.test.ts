// 材质（「E6」，web/feel-material.js）：木纹角度是纯函数、碎子顺着给的角度裂；小图按 key 缓存（同一张只画一次）；
// 三份主题方案、围棋、象棋的主题都给了材质变量；黑方子面写「車」「砲」，记谱的名字不变。
// 页面里的（静着不画、rAF 0、木纹跟着子走、碎子拿的是同一个角度、抬起的子同一张图）在 feel-e6.dom.test.ts。
/* eslint-disable @typescript-eslint/no-explicit-any */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { GRAIN_SPAN, QUANT, clearMaterial, grainOf, matOf, materialStats, quant, rgba, sprite } from "../web/feel-material.js";
import { shardsOf } from "../web/feel-capture.js";
import { BLACK, RED, faceOf, nameOf, piece } from "../web/xiangqi-rules.js";

const ROOT = join(__dirname, "..");
const read = (f: string) => readFileSync(join(ROOT, f), "utf8");

describe("木纹角度", () => {
  it("同一格同一子同一个角度；在 ±GRAIN_SPAN/2 里；不同的子大多不一样", () => {
    const seen = new Set<string>();
    for (let s = 0; s < 90; s++) {
      for (const p of [piece(RED, 5), piece(BLACK, 6), piece(RED, 7)]) {
        const a = grainOf(s, p);
        expect(grainOf(s, p)).toBe(a);
        expect(Math.abs(a)).toBeLessThanOrEqual(GRAIN_SPAN / 2);
        seen.add(a.toFixed(4));
      }
    }
    expect(seen.size).toBeGreaterThan(200);
  });

  it("碎子顺着给的角度裂：换一个角度，碎块整组跟着转过去（形状一样）", () => {
    const p = piece(BLACK, 6);
    const a = shardsOf(p, 77, 0);
    const b = shardsOf(p, 77, 0.4);
    expect(a.length).toBe(b.length);
    for (let i = 0; i < a.length; i++) {
      // 质心转了 0.4 弧度
      const ra = Math.atan2(a[i].cy, a[i].cx);
      const rb = Math.atan2(b[i].cy, b[i].cx);
      let d = rb - ra;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      expect(d).toBeCloseTo(0.4, 6);
      expect(Math.hypot(b[i].cx, b[i].cy)).toBeCloseTo(Math.hypot(a[i].cx, a[i].cy), 6);
    }
  });

  it("裂成几条的边界顺着木纹：每块的点在「横过木纹」那个方向上落在一段里（条带）", () => {
    const ang = 0.3;
    const shards = shardsOf(piece(RED, 5), 5, ang);
    // u = 横过木纹的坐标；同一条的两块（上、下）u 的范围一样宽、互不重叠
    const across = (x: number, y: number) => -x * Math.sin(ang) + y * Math.cos(ang);
    const spans = shards.map((s) => {
      const us = s.poly.map(([x, y]) => across(x, y));
      return [Math.min(...us), Math.max(...us)];
    });
    for (const [lo, hi] of spans) expect(hi - lo).toBeLessThan(1.25);
  });

  it("不给角度时照旧（老的调用、按种子随机）", () => {
    expect(shardsOf(piece(RED, 7), 3)).toEqual(shardsOf(piece(RED, 7), 3, null));
  });
});

describe("小图缓存", () => {
  const g: any = globalThis;
  const had = g.document;
  afterEach(() => {
    g.document = had;
    clearMaterial();
  });
  it("同一个 key 只画一次；换大小、换主题（key）才再画", () => {
    // 一个够用的假画布：getContext 回一个什么都接的对象
    const ctx: any = new Proxy({}, { get: (_t, k) => (k === "createRadialGradient" ? () => ({ addColorStop() {} }) : () => {}), set: () => true });
    g.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
    clearMaterial();
    const before = materialStats().renders;
    let built = 0;
    const build = () => void built++;
    for (let i = 0; i < 5; i++) sprite("stone|1|ink", 40, 2, build);
    expect(built).toBe(1);
    sprite("stone|1|ink", 44, 2, build);
    sprite("stone|1|wood", 40, 2, build);
    expect(built).toBe(3);
    expect(materialStats().renders - before).toBe(3);
    expect(materialStats().cached).toBe(3);
  });
  it("小图的大小按档取（往下取）：拖着改窗口大小时，一档里的大小共用一张图", () => {
    expect(quant(26.1)).toBe(24);
    expect(quant(26.9)).toBe(24);
    expect(quant(27)).toBe(27);
    expect(quant(1)).toBe(QUANT);
    expect(quant(701, 16)).toBe(688);
    // 往下取：画的时候只会放大（字不会小于画小图时的 13 像素下限）
    for (let v = 10; v < 60; v += 0.37) expect(quant(v)).toBeLessThanOrEqual(Math.max(QUANT, v));
  });
  it("没有 document（单元测试、老环境）回 null，画的人退回直接画", () => {
    g.document = undefined;
    expect(sprite("x", 10, 1, () => {})).toBeNull();
  });
});

describe("主题给了材质变量", () => {
  const OPT = join(ROOT, "docs", "minigames", "board-games", "options");
  const MAT = ["--mat-surface", "--mat-fiber", "--mat-fiber-ink", "--mat-sheen", "--mat-bleed", "--mat-bleed-ink", "--mat-gloss", "--mat-warm", "--mat-deep"];
  const block = (css: string, sel: string) => {
    const k = css.indexOf(`${sel} {`);
    return k < 0 ? "" : css.slice(k, css.indexOf("\n}", k));
  };
  const has = (text: string, v: string) => new RegExp(`${v}\\s*:`).test(text);
  it.each(readdirSync(OPT).filter((f) => f.endsWith(".css")))("%s：浅色全给、深色给了浓淡和颜色", (f) => {
    const css = readFileSync(join(OPT, f), "utf8");
    const light = block(css, ":root");
    const dark = block(css, ':root[data-theme="dark"]');
    for (const v of MAT) expect(has(light, v), `${f} 浅色 ${v}`).toBe(true);
    for (const v of ["--mat-fiber", "--mat-fiber-ink", "--mat-sheen", "--mat-warm", "--mat-deep"]) expect(has(dark, v), `${f} 深色 ${v}`).toBe(true);
  });
  it("宣纸水墨洇、榧木不洇；纸是 paper、榧木是 wood", () => {
    const val = (f: string, v: string) => new RegExp(`${v}:\\s*([^;]+);`).exec(block(readFileSync(join(OPT, f), "utf8"), ":root"))?.[1].trim();
    expect(Number(val("theme-ink.css", "--mat-bleed"))).toBeGreaterThan(0);
    expect(Number(val("theme-wood.css", "--mat-bleed"))).toBe(0);
    expect(val("theme-ink.css", "--mat-surface")).toBe("paper");
    expect(val("theme-wood.css", "--mat-surface")).toBe("wood");
  });
  it("围棋是榧木盘、不洇；象棋给了木纹、清漆、刻字（深浅两套）", () => {
    const go = read("web/go-theme.css");
    const gl = block(go, ':root[data-game="go"]');
    expect(/--mat-surface:\s*wood/.test(gl)).toBe(true);
    expect(/--mat-bleed:\s*0;/.test(gl)).toBe(true);
    expect(has(block(go, ':root[data-game="go"][data-theme="dark"]'), "--mat-fiber")).toBe(true);
    const xq = read("web/xiangqi-theme.css");
    for (const sel of [':root[data-game="xiangqi"]', ':root[data-game="xiangqi"][data-theme="dark"]'])
      for (const v of ["--xq-grain", "--xq-grain-alpha", "--xq-face"]) expect(has(block(xq, sel), v), `${sel} ${v}`).toBe(true);
    for (const v of ["--xq-lacquer", "--xq-carve", "--xq-lip"]) expect(has(block(xq, ':root[data-game="xiangqi"]'), v)).toBe(true);
  });
  it("象棋木面换深以后，子上的字对比度还 ≥ 4.5（红字、黑字，深浅两套）", () => {
    const xq = read("web/xiangqi-theme.css");
    const lum = (c: string) => {
      const p = rgba(c)!;
      const f = (x: number) => (x / 255 <= 0.03928 ? x / 255 / 12.92 : ((x / 255 + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(p[0]) + 0.7152 * f(p[1]) + 0.0722 * f(p[2]);
    };
    const cr = (a: string, b: string) => {
      const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
      return (x + 0.05) / (y + 0.05);
    };
    for (const sel of [':root[data-game="xiangqi"]', ':root[data-game="xiangqi"][data-theme="dark"]']) {
      const b = block(xq, sel);
      const get = (v: string) => new RegExp(`${v}:\\s*(#[0-9a-f]{6})`, "i").exec(b)?.[1] ?? "";
      expect(cr(get("--xq-red"), get("--xq-face"))).toBeGreaterThanOrEqual(4.5);
      expect(cr(get("--xq-black"), get("--xq-face"))).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("matOf 读不出数时给 0、surface 默认 none", () => {
    const m = matOf({ fiber: "abc" });
    expect(m.fiber).toBe(0);
    expect(m.surface).toBe("none");
    expect(matOf({ surface: " paper ", bleed: "0.4" })).toMatchObject({ surface: "paper", bleed: 0.4 });
  });
});

describe("黑方的车、炮写「車」「砲」", () => {
  it("子面：红车 车、黑车 車、红炮 炮、黑炮 砲；别的不变", () => {
    expect(faceOf(piece(RED, 5))).toBe("车");
    expect(faceOf(piece(BLACK, 5))).toBe("車");
    expect(faceOf(piece(RED, 6))).toBe("炮");
    expect(faceOf(piece(BLACK, 6))).toBe("砲");
    for (const t of [1, 2, 3, 4, 7]) {
      expect(faceOf(piece(RED, t))).toBe(nameOf(piece(RED, t)));
      expect(faceOf(piece(BLACK, t))).toBe(nameOf(piece(BLACK, t)));
    }
  });
  it("记谱、读屏用的名字不变（黑车还是「车」）", () => {
    expect(nameOf(piece(BLACK, 5))).toBe("车");
    expect(nameOf(piece(BLACK, 6))).toBe("炮");
  });
});
