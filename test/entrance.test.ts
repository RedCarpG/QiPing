// 入场（web/entrance.js）里不碰真页面的那一半：时辰分段、她那一句、本机日期、要不要停着等你挑；CSS 的淡掉时长和 JS 一致。
// 页面上走一遍在 entrance.dom.test.ts。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AWAY_MS, BANDS, ENTRANCE_LINES, LEAVE_MS, ORCHIDS, SEASONS, bandOf, dayOf, entranceLine, seasonOf, shouldWait } from "../web/entrance.js";
import { cleanPrefs } from "../src/prefs.js";

describe("入场：季节的影子", () => {
  it("春兰、夏竹、秋菊、冬梅按月份", () => {
    expect(SEASONS).toHaveLength(12);
    expect(seasonOf(new Date(2027, 0, 10)).season).toBe("plum");
    expect(seasonOf(new Date(2027, 2, 1)).season).toBe("orchid");
    expect(seasonOf(new Date(2027, 6, 1)).season).toBe("bamboo");
    expect(seasonOf(new Date(2027, 9, 31)).season).toBe("chrys");
    expect(seasonOf(new Date(2026, 11, 1)).season).toBe("plum");
  });
  it("兰每天换一种，同一天里不变，几天轮一圈", () => {
    const morning = seasonOf(new Date(2027, 3, 5, 0, 10)).orchid;
    expect(seasonOf(new Date(2027, 3, 5, 23, 50)).orchid).toBe(morning);
    const days = [5, 6, 7].map((d) => seasonOf(new Date(2027, 3, d, 12)).orchid);
    expect(new Set(days).size).toBe(ORCHIDS);
    for (const o of days) expect(o).toBeGreaterThanOrEqual(1);
    expect(seasonOf(new Date(2027, 3, 8, 12)).orchid).toBe(days[0]);
  });
  it("每种兰、每季的剪影样式里都有", () => {
    const css = readFileSync(join(__dirname, "../web/css/base.css"), "utf8");
    for (let k = 1; k <= ORCHIDS; k++) expect(css).toContain(`.boot[data-orchid="${k}"]`);
    for (const s of new Set(SEASONS)) expect(css).toContain(`.boot[data-season="${s}"] .boot-shade`);
  });
});

describe("入场：她那一句", () => {
  it("六段时辰接得上、盖满一天", () => {
    expect(BANDS[0][1]).toBe(0);
    expect(BANDS.at(-1)![2]).toBe(24);
    for (let k = 1; k < BANDS.length; k++) expect(BANDS[k][1]).toBe(BANDS[k - 1][2]);
    expect(bandOf(0)).toBe("late");
    expect(bandOf(4)).toBe("late");
    expect(bandOf(5)).toBe("dawn");
    expect(bandOf(13)).toBe("noon");
    expect(bandOf(19)).toBe("dusk");
    expect(bandOf(23)).toBe("evening");
  });
  it("按时辰挑，每段都有，最多两列、一列不过七个字", () => {
    for (const [band] of BANDS) {
      const pool = ENTRANCE_LINES[band];
      expect(pool.length).toBeGreaterThan(0);
      for (const t of pool) {
        const cols = t.split("\n");
        expect(cols.length).toBeLessThanOrEqual(2);
        for (const c of cols) expect([...c].length).toBeLessThanOrEqual(7);
      }
    }
    expect(entranceLine(new Date(2026, 11, 18, 21, 0), () => 0)).toBe(ENTRANCE_LINES.evening[0]);
    expect(entranceLine(new Date(2026, 11, 18, 21, 0), () => 0.999)).toBe(ENTRANCE_LINES.evening.at(-1));
  });
  it("本机日期写成 YYYY-MM-DD，偏好里存得下", () => {
    expect(dayOf(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
    expect(cleanPrefs({ entranceDay: "2026-01-05" }).entranceDay).toBe("2026-01-05");
    expect(cleanPrefs({ entranceDay: "昨天" }).entranceDay).toBeUndefined();
  });
});

describe("入场：要不要停着等你挑", () => {
  const base = { today: "2026-12-18", automated: false, forced: false, late: false };
  it("每天第一次停着，同一天再打开不停", () => {
    expect(shouldWait({ ...base })).toBe(true);
    expect(shouldWait({ ...base, seenDay: "2026-12-17" })).toBe(true);
    expect(shouldWait({ ...base, seenDay: "2026-12-18" })).toBe(false);
  });
  it("记过关掉的时刻：隔 30 分钟以上再打开才停，刚关又开不停（不看今天挑过没有）", () => {
    const now = Date.parse("2026-12-18T21:00:00");
    expect(shouldWait({ ...base, seenDay: "2026-12-18", now, leftAt: now - AWAY_MS - 1000 })).toBe(true);
    expect(shouldWait({ ...base, now, leftAt: now - 5 * 60_000 })).toBe(false);
    expect(shouldWait({ ...base, now, leftAt: now - AWAY_MS - 1000, automated: true })).toBe(false);
    expect(cleanPrefs({ leftAt: now }).leftAt).toBe(now);
    expect(cleanPrefs({ leftAt: "昨天" }).leftAt).toBeUndefined();
  });
  it("自动化的浏览器、太晚才好的不停；地址上 ?entrance 一定停", () => {
    expect(shouldWait({ ...base, automated: true })).toBe(false);
    expect(shouldWait({ ...base, late: true })).toBe(false);
    expect(shouldWait({ ...base, automated: true, seenDay: "2026-12-18", forced: true })).toBe(true);
  });
  it("CSS 里淡掉的时长和 LEAVE_MS 一致", () => {
    const css = readFileSync(join(__dirname, "..", "web", "css", "base.css"), "utf8");
    const boot = /\n\.boot \{[^}]*transition: opacity ([0-9.]+)s/.exec(css);
    expect(Number(boot?.[1]) * 1000).toBe(LEAVE_MS);
  });
});
