// 象棋盘在方画布里怎么排（web/xq-geometry.js）：上下居中。
import { describe, expect, it } from "vitest";
import { PIECE_R, xqGeometry } from "../web/xq-geometry.js";
import { coordBand, coordPx } from "../web/coord-label.js";

const SIZES = [200, 240, 275, 296, 320, 360, 480, 640];
const EDGES = [0, 29, 36, 42];

describe("象棋盘的排法", () => {
  it("上下居中：河界正中就是画布正中", () => {
    for (const px of SIZES)
      for (const edge of EDGES) {
        const g = xqGeometry(px, edge);
        expect(g.y0 + 4.5 * g.step).toBeCloseTo(px / 2, 6);
        expect(g.x0 + 4 * g.step).toBeCloseTo(px / 2, 6);
      }
  });

  it("格距和原来的算法一样", () => {
    // 原来写在 xiangqi-board-view.js 的 geometry 里的那一段，照抄一份对着比
    const old = (px: number, edge: number) => {
      let step = px / 11;
      const fs = coordPx(step, 0.33, 99);
      step = Math.min(step, (px - 2 * (coordBand(fs, 1.6) + 1)) / (9 + 2 * PIECE_R));
      const bottom = (s: number) => {
        const y0 = (px - s * 9) / 2;
        return y0 + s * 9 + Math.min(s * 0.78, (y0 + s * PIECE_R + 1) / 2) + fs * 0.6;
      };
      for (let k = 0; edge && k < 12 && px - bottom(step) < edge; k++) step *= 0.97;
      return step;
    };
    for (const px of SIZES) for (const edge of EDGES) expect(xqGeometry(px, edge).step).toBe(old(px, edge));
  });
});
