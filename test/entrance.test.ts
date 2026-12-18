// 入场（web/entrance.js）里不碰真页面的那一半：时辰分段、她那一句、本机日期、要不要停着等你挑；CSS 的淡掉时长和 JS 一致。
// 页面上走一遍在 entrance.dom.test.ts。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BANDS, ENTRANCE_LINES, LEAVE_MS, bandOf, dayOf, entranceLine, shouldWait } from "../web/entrance.js";
import { cleanPrefs } from "../src/prefs.js";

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
