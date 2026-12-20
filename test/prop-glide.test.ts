// 开局滑的那一下哪些摆件另挪（web/prop-glide.js 的 planGlide）：照棋盘摆的跟着棋盘滑就对，不另挪；
// 照窗口摆的（壶、杯）离棋盘远近变了的另挪；这一下才摆上的淡进来、收走的淡出去。
import { describe, expect, it } from "vitest";
import { planGlide, propId, splitFar } from "../web/prop-glide.js";

const np = { x: 295, y: 46, s: 818 };
const play = { x: 406, y: 46, s: 818 };

describe("planGlide", () => {
  it("照棋盘摆的（罐、你那只杯）跟着棋盘挪了一样远：不另挪", () => {
    const prev = { board: np, props: [{ type: "cup", x: 214, y: 797 }] };
    const next = { board: play, props: [{ type: "cup", x: 325, y: 797 }] };
    expect(planGlide(prev, next)).toEqual([]);
  });

  it("壶、杯在窗口里几乎没动、离棋盘近了：另挪，从开局前的位置到开局后的位置", () => {
    const pot0 = { type: "teapot", x: 1435, y: 104 };
    const pot1 = { type: "teapot", x: 1415, y: 104 };
    const moves = planGlide({ board: np, props: [pot0] }, { board: play, props: [pot1] });
    expect(moves).toEqual([{ from: pot0, to: pot1 }]);
  });

  it("这一下才摆上的淡进来，收走的淡出去", () => {
    const bamboo = { type: "bamboo", x: 1405, y: 600 };
    const incense = { type: "incense", x: 1200, y: 500 };
    const moves = planGlide({ board: np, props: [incense] }, { board: play, props: [bamboo] });
    expect(moves).toEqual([
      { from: null, to: bamboo },
      { from: incense, to: null },
    ]);
  });

  it("同一种有两样（她的杯、你的杯）：按离得近的配对", () => {
    const her0 = { type: "cup", x: 1284, y: 108 };
    const you0 = { type: "cup", x: 214, y: 797 };
    const her1 = { type: "cup", x: 1259, y: 108 };
    const you1 = { type: "cup", x: 325, y: 797 };
    const moves = planGlide({ board: np, props: [her0, you0] }, { board: play, props: [you1, her1] });
    expect(moves).toEqual([{ from: her0, to: her1 }]);
  });

  it("棋盘还变了大小：照棋盘左上角、按边长折算", () => {
    const small = { x: 300, y: 100, s: 400 };
    const big = { x: 200, y: 50, s: 800 };
    // 开局后在棋盘左上角往左 100、往下 200（棋盘边长的 1/8、1/4），开局前就该在 300 - 50、100 + 100
    const prev = { board: small, props: [{ type: "cup", x: 250, y: 200 }] };
    const next = { board: big, props: [{ type: "cup", x: 100, y: 250 }] };
    expect(planGlide(prev, next)).toEqual([]);
  });

  it("propId 照种类和取整的位置认", () => {
    expect(propId({ type: "cup", x: 10.4, y: 20.6 })).toBe("cup:10,21");
  });
});

describe("挪得远的淡出淡入", () => {
  it("超过 max 的拆成原处淡掉、新处淡出来，近的照旧平移", () => {
    const near = { from: { type: "cup", x: 10, y: 10 }, to: { type: "cup", x: 30, y: 10 } };
    const far = { from: { type: "cup", x: 10, y: 800 }, to: { type: "cup", x: 10, y: 300 } };
    const fresh = { from: null, to: { type: "bamboo", x: 5, y: 5 } };
    expect(splitFar([near, far, fresh], 100)).toEqual([near, { from: far.from, to: null }, { from: null, to: far.to }, fresh]);
  });
});
