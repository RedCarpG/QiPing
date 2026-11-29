// 共用场景库（web/debug-scenes.js）：每个场景照规则摆出来合法、摆完轮到的是 next、建议的那一步合法而且真有 effect 说的事。
import { describe, expect, it } from "vitest";
import { REPLAYS, SCENES, replay, sayOf, sceneOf } from "../web/debug-scenes.js";

describe("共用场景库", () => {
  it("名字不重，「播一遍」引的场景都在", () => {
    const names = SCENES.map((s) => s.name);
    expect(new Set(names).size).toBe(names.length);
    for (const [, row] of REPLAYS) for (const [, name] of row) expect(sceneOf(name), name).not.toBeNull();
    expect(sceneOf("没有这个")).toBeNull();
  });

  it("至少有任务里要的那几种", () => {
    for (const n of ["gomoku-five", "gomoku-block", "gomoku-good", "xq-check-che", "xq-check-ma", "xq-check-pao", "xq-check-bing", "xq-her-check", "xq-capture", "xq-jieqi", "go-capture", "go-win"]) expect(sceneOf(n), n).not.toBeNull();
    // 三种棋都有终局（胜、负、和、认输里能有的）
    for (const g of ["gomoku", "xiangqi", "go"]) expect(SCENES.some((s) => s.game === g && (s.effect === "end" || s.effect === "five")), g).toBe(true);
    const ends = SCENES.filter((s) => s.end).map((s) => Object.keys(s.end!)[0]);
    expect(new Set(ends)).toEqual(new Set(["youResigned", "herResigned", "agreed"]));
  });

  for (const s of SCENES)
    it(`${s.name}：摆得出来、轮到 ${s.next}、${s.move === undefined ? "终局" : s.effect}`, () => {
      const r = replay(s);
      expect(r.ok, "每一步都合法").toBe(true);
      expect(r.over, "摆完还没分出胜负").toBe(false);
      expect(r.next).toBe(s.next);
      if (s.end) {
        expect(s.move).toBeUndefined();
        return;
      }
      expect(r.legal, "建议的那一步合法").toBe(true);
      // 被拦、好棋是页面上的分析定的（规则管不到）；别的照规则核对
      if (s.effect === "five" || s.effect === "check" || s.effect === "capture" || s.effect === "flip") expect(r.did).toContain(s.effect);
      if (s.effect === "check") expect(r.did).not.toContain("capture");
      expect(sayOf(s)).not.toContain("{move}");
      if (s.reply !== undefined) expect(r.did, "她接的那一手合法、走完不被将").toContain("reply");
    });

  it("那一行字用的是棋盘上的记法", () => {
    expect(sayOf(sceneOf("xq-check-pao")!)).toBe("你走 炮八平五 看炮将军。");
    expect(sayOf(sceneOf("gomoku-five")!)).toContain("K8");
    expect(sayOf(sceneOf("go-capture")!)).toContain("D9");
  });
});
