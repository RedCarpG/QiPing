// 侧边栏分页（对局里「对话 · 复盘 · 棋录」、她的神色、下着时的势）、关主登场（竖写「关主」）里纯算的那一半。
// 页面上的在 ux-audit2-13-29.dom.test.ts。
import { describe, expect, it } from "vitest";
import { BIG_TEXT, BOSS_MARK, bossMarkAt, bossMarkDur } from "../web/feel-end.js";
import { BIG_CHARS, SPEECH_CHARS } from "../web/fonts/charset.js";
import * as J from "../src/journey.js";

describe("关主登场的大字（第 29 条，web/feel-end.js）", () => {
  it("正常：0.25 秒从 1.3 倍砸下（还淡）、停到 1.0 秒（盘面暗一点）、到 1.6 秒化开淡掉", () => {
    expect(bossMarkDur("normal")).toBe(1600);
    const a = bossMarkAt(0)!;
    expect(a.scale).toBeCloseTo(1.3);
    expect(a.alpha).toBeCloseTo(0.55);
    expect(a.bleed).toBe(0);
    const hold = bossMarkAt(600)!;
    expect(hold).toEqual({ scale: 1, alpha: 0.95, bleed: 0, dim: BOSS_MARK.dim });
    const late = bossMarkAt(1500)!;
    expect(late.alpha).toBeLessThan(0.2);
    expect(late.bleed).toBeGreaterThan(0.8);
    expect(late.scale).toBeGreaterThan(1);
    expect(bossMarkAt(1600)).toBeNull();
    // 印按在停住以后、化开以前
    expect(BOSS_MARK.seal).toBeGreaterThan(BOSS_MARK.pop);
    expect(BOSS_MARK.seal).toBeLessThan(BOSS_MARK.pop + BOSS_MARK.hold);
  });
  it("少：不砸、不化开、盘面不暗，淡入淡出；关：不出", () => {
    expect(bossMarkDur("less")).toBe(BOSS_MARK.less.in + BOSS_MARK.less.hold + BOSS_MARK.less.fade);
    for (const t of [0, 100, 400, 800]) {
      const st = bossMarkAt(t, "less");
      expect(st?.scale).toBe(1);
      expect(st?.bleed).toBe(0);
      expect(st?.dim).toBe(0);
    }
    expect(bossMarkDur("off")).toBe(0);
    expect(bossMarkAt(0, "off")).toBeNull();
  });
  it("「关主」两个字在大字的子集里；关主的名字（印上）、神色的字在书法字的子集里", () => {
    expect(BIG_TEXT.boss).toBe("关主");
    for (const c of BIG_TEXT.boss) expect(BIG_CHARS).toContain(c);
    const names = [J.GOMOKU_KIT, J.XIANGQI_KIT, J.GO_KIT].flatMap((k) => k.bosses.map((b: { name: string }) => b.name)).join("");
    expect(names.length).toBeGreaterThan(4);
    for (const c of names + "静思疑喜急") expect(SPEECH_CHARS, c).toContain(c);
  });
});
