// 游历地图的舆图画法（web/journey/sheet.js）：格子摆在纸里、互相不压、同一张图每次一样，路分三种画。
import { describe, expect, it } from "vitest";
import { FIXED, makeMap } from "../web/journey/map.js";
import { SEAL, bossSealRem, layoutSheet, sheetHeights, sheetSvg } from "../web/journey/sheet.js";

const REM = 10;
const maps = [FIXED(), ...Array.from({ length: 60 }, (_, k) => makeMap(1000 + k * 37, { odd: k % 2 === 0 }))];
// 宽窗口、760、380、260 宽（地图那一块减去边）
const SIZES = [560, 420, 340, 236];

describe("游历地图：舆图（sheet.js）", () => {
  it("每种格都有一个字的印", () => {
    for (const t of ["start", "puzzle", "game", "defend", "elite", "tea", "stall", "odd"]) expect([...SEAL[t]]).toHaveLength(1);
  });

  it("格子都在纸里，印和下面那行小字互相不压（各种宽度、最矮的高度）", () => {
    for (const name of ["捉弄", "急性子"]) {
      const h = sheetHeights(REM, name).min;
      for (const w of SIZES)
        for (const map of maps) {
          const lay = layoutSheet(map, { w, h, rem: REM, bossName: name });
          // 每格占的框：印 2.5rem 见方（字少的格）+ 下面一行小字；关主的印高
          const box = (id: string) => {
            const p = lay.pos[id];
            const boss = id === map.layers.at(-1)![0].id;
            const sh = boss ? bossSealRem(name) * REM : 2.5 * REM;
            const half = boss ? 1.8 * REM : 1.5 * REM;
            return { l: p.x - half, r: p.x + half, t: p.y - sh / 2, b: p.y + sh / 2 + 1.55 * REM };
          };
          const ids = map.layers.flat().map((n) => n.id);
          for (const id of ids) {
            const b = box(id);
            expect(b.l, `${id} 出了左边（宽 ${w}）`).toBeGreaterThanOrEqual(0);
            expect(b.r, `${id} 出了右边（宽 ${w}）`).toBeLessThanOrEqual(w);
            expect(b.t, `${id} 出了上边`).toBeGreaterThanOrEqual(0);
            expect(b.b, `${id} 出了下边`).toBeLessThanOrEqual(h);
          }
          for (let i = 0; i < ids.length; i++)
            for (let j = i + 1; j < ids.length; j++) {
              const a = box(ids[i]);
              const b = box(ids[j]);
              const hit = a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
              expect(hit, `${ids[i]} 和 ${ids[j]} 压着（宽 ${w}）`).toBe(false);
            }
        }
    }
  });

  it("从下往上：开局最低、关主最高、关主在中间一带", () => {
    for (const map of maps) {
      const lay = layoutSheet(map, { w: 500, h: sheetHeights(REM, "捉弄").best, rem: REM, bossName: "捉弄" });
      const y = (l: number) => map.layers[l].map((n) => lay.pos[n.id].y);
      for (let l = 1; l < map.layers.length; l++) expect(Math.max(...y(l))).toBeLessThan(Math.min(...y(l - 1)));
      expect(Math.abs(lay.pos[map.layers[5][0].id].x - 250)).toBeLessThan(500 * 0.05);
    }
  });

  it("同一张图每次摆得一样，换一张图样子不一样", () => {
    const o = { w: 500, h: 400, rem: REM, bossName: "捉弄" };
    expect(layoutSheet(maps[3], o)).toEqual(layoutSheet(maps[3], o));
    expect(sheetSvg(maps[3], layoutSheet(maps[3], o), { rem: REM })).toBe(sheetSvg(maps[3], layoutSheet(maps[3], o), { rem: REM }));
    expect(layoutSheet(maps[3], o).pos).not.toEqual(layoutSheet(maps[4], o).pos);
  });

  it("路分三种：走过的一笔墨（填出来的形）、能去的淡墨线、别的点线；每条路都画了", () => {
    const map = FIXED();
    const lay = layoutSheet(map, { w: 500, h: sheetHeights(REM, "捉弄").best, rem: REM, bossName: "捉弄" });
    const svg = sheetSvg(map, lay, { rem: REM, walked: [["0-0", "1-1"], ["1-1", "2-1"]], open: [["2-1", "3-1"]], bossName: "捉弄" });
    const group = (cls: string) => svg.match(new RegExp(`<g class="jr-road ${cls}"[^>]*>(.*?)</g>`))![1];
    expect(group("walked").match(/<path/g)).toHaveLength(2);
    expect(group("walked")).toMatch(/Z"/);
    expect(group("open").match(/<path/g)).toHaveLength(1);
    const edges = map.layers.flat().reduce((s, n) => s + n.next.length, 0);
    expect(group("ghost").match(/<path/g)).toHaveLength(edges - 3);
    expect(svg).toContain('aria-hidden="true"');
  });
});
