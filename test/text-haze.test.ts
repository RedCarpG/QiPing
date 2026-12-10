// 字压在摆件上时字底下那层雾的形状（web/text-haze.js）：按种子定、同一种子形状不变，窗口变了只跟着挪；盖字的那一团实的那一圈罩住整截字。
import { describe, expect, it } from "vitest";
import { blobsBox, hazeBlobs, hazeMask, hazeSeed } from "../web/text-haze.js";

const R = { x0: 100, y0: 40, x1: 180, y1: 62 };
const shift = (r: typeof R, dx: number, dy: number) => ({ x0: r.x0 + dx, y0: r.y0 + dy, x1: r.x1 + dx, y1: r.y1 + dy });

describe("字底下的雾", () => {
  it("同一样字（同一个种子）每次形状、浓淡都一样", () => {
    const seed = hazeSeed("sheet-col|认真|0");
    expect(hazeSeed("sheet-col|认真|0")).toBe(seed);
    expect(hazeBlobs(R, seed)).toEqual(hazeBlobs(R, seed));
  });

  it("换窗口尺寸、字挪了地方：几团雾一起挪，形状不变，遮罩照这块雾自己的左上角算出来也一样", () => {
    const seed = hazeSeed("prdesk|这一题|0");
    const a = hazeBlobs(R, seed);
    const b = hazeBlobs(shift(R, 137, -23), seed);
    expect(b.length).toBe(a.length);
    b.forEach((o, i) => {
      expect(o.cx - a[i].cx).toBeCloseTo(137, 6);
      expect(o.cy - a[i].cy).toBeCloseTo(-23, 6);
      expect(o.a).toBeCloseTo(a[i].a, 6);
      expect(o.b).toBeCloseTo(a[i].b, 6);
      expect(o.solid).toBe(a[i].solid);
      expect(o.peak).toBe(a[i].peak);
    });
    const ba = blobsBox(a);
    const bb = blobsBox(b);
    expect(hazeMask(b, bb.x0, bb.y0)).toBe(hazeMask(a, ba.x0, ba.y0));
  });

  it("别的字（别的种子）形状不一样，不是一条条一样的横带", () => {
    const a = hazeBlobs(R, hazeSeed("sheet-col|认真|0"));
    const b = hazeBlobs(R, hazeSeed("sheet-col|不限时|0"));
    expect(hazeMask(b, 0, 0)).not.toBe(hazeMask(a, 0, 0));
  });

  it("盖字的那一团：字的四个角都在实的那一圈里，往外还留一大段慢慢淡掉", () => {
    for (const r of [R, { x0: 0, y0: 0, x1: 24, y1: 120 }, { x0: 10, y0: 10, x1: 300, y1: 30 }]) {
      for (const k of ["a", "b", "c"]) {
        const [main] = hazeBlobs(r, hazeSeed(k));
        for (const [x, y] of [
          [r.x0, r.y0],
          [r.x1, r.y0],
          [r.x0, r.y1],
          [r.x1, r.y1],
        ])
          expect(Math.hypot((x - main.cx) / main.a, (y - main.cy) / main.b)).toBeLessThanOrEqual(main.solid + 1e-9);
        expect(main.peak).toBe(1);
        // 实的那一圈往外还有一大段（横竖都二三十像素以上）慢慢淡掉：边上羽化得开
        expect(main.a * (1 - main.solid)).toBeGreaterThan(40);
        expect(main.b * (1 - main.solid)).toBeGreaterThan(20);
      }
    }
  });

  it("遮罩每团一层椭圆渐变，最后淡到透明", () => {
    const blobs = hazeBlobs(R, hazeSeed("herline|认真下哦|0"));
    const m = hazeMask(blobs, 0, 0);
    expect(m.match(/radial-gradient\(/g)?.length).toBe(blobs.length);
    expect(m.match(/transparent\)/g)?.length).toBe(blobs.length);
  });
});
