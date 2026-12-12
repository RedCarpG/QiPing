// 光影开着，桌上的罐、杯、壶轮廓外面不起一圈亮边：着色器按 ±e 的高度差算法线，轮廓外 e 那么远的桌面会量到轮廓那一个像素的半高，
// 斜出一个正好反光的面（web/feel-lighting.js 的 Hn 把桌面旁边高出来的东西当作一样高）。深色桌、白天最显眼。
// 读光照画布本身的像素（浮尘、热气在别的画布上，不算）：轮廓外 1.25–3.5 像素里最亮的（再近就量到轮廓那一个像素本身），不比再往外 5–9 像素的桌面亮出一截。
// 光影关着没有这张画布，所以开着测：只在本机跑（test/dom-local.mjs）。实际显示用「细」画质，所以软件渲染时也只带 litsoft、不降画质（慢一点）。
// 要无头 Chromium（Playwright）：装了才跑，没装整组跳过。时间用 Playwright 的假时钟。
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, serveWeb, pw, type Browser } from "./dom-setup.js";

declare const window: any;
declare const document: any;

const PREFS = { lighting: "live", collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal" };
const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const GOMOKU = ["H8", "I9", "I7", "G9"].map(at15);

let server: Server;
let browser: Browser;
let base = "";
let litQuery = "";

/** 每只罐、壶：沿几个方向，轮廓外一圈最亮的和再往外的桌面（亮度 0–255）。 */
function rings() {
  const cv = document.getElementById("lit");
  const r = cv.getBoundingClientRect();
  const wr = document.getElementById("wrap").getBoundingClientRect();
  const sc = cv.width / r.width;
  const c2 = document.createElement("canvas");
  c2.width = cv.width;
  c2.height = cv.height;
  const g = c2.getContext("2d");
  g.drawImage(cv, 0, 0);
  const data = g.getImageData(0, 0, c2.width, c2.height).data;
  const lum = (x: number, y: number) => {
    const px = Math.round((x + wr.left - r.left) * sc);
    const py = Math.round((y + wr.top - r.top) * sc);
    const i = (py * c2.width + px) * 4;
    return 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
  };
  const br = document.getElementById("board").getBoundingClientRect();
  // 棋盘侧沿本身有倒角的亮边：碰到棋盘（四边再放 6 像素）的方向不量
  const onBoard = (x: number, y: number) => x + wr.left > br.left - 6 && x + wr.left < br.right + 6 && y + wr.top > br.top - 6 && y + wr.top < br.bottom + 6;
  const out: { who: string; deg: number; peak: number; table: number }[] = [];
  for (const p of window.__boardGamesProps()) {
    // 杯沿本身是白瓷、一圈亮，和光边分不开，不量
    if (!["bowl", "teapot"].includes(p.type)) continue;
    const rad = p.r ?? p.R;
    for (let deg = 0; deg < 360; deg += 15) {
      const dx = Math.cos((deg * Math.PI) / 180);
      const dy = -Math.sin((deg * Math.PI) / 180);
      if (onBoard(p.x + dx * (rad + 10), p.y + dy * (rad + 10))) continue;
      const at = (d: number) => lum(p.x + dx * (rad + d), p.y + dy * (rad + d));
      let peak = 0;
      for (let d = 1.25; d <= 3.5; d += 0.25) peak = Math.max(peak, at(d));
      const far = [5, 6, 7, 8, 9].map(at).sort((a, b) => a - b);
      out.push({ who: `${p.type}${p.color ?? p.who ?? ""}`, deg, peak, table: far[2] });
    }
  }
  return out;
}

describe.skipIf(!pw)("摆件轮廓外不起亮边（页面，光影开着）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    ({ browser, litQuery } = await launchBrowser(pw!.chromium, { lit: true }));
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  for (const theme of ["dark", "light"])
    it(`1440×900 ${theme === "dark" ? "深色" : "浅色"}、白天：罐、壶轮廓外 3.5 像素以内不比外面的桌面亮`, { timeout: 120_000 }, async () => {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
      await pauseClock(page, new Date("2026-12-08T10:30:01Z"));
      await page.goto(litQuery.includes("litsoft") ? `${base}?litsoft` : base);
      await page.waitForFunction(() => !!window.__deliver);
      if (theme === "dark") await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
      await page.evaluate((p: unknown) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), PREFS);
      await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { you: "black" }), window.__boardGamesHush()), GOMOKU);
      await page.clock.runFor(4000);
      const got = (await page.evaluate(rings)) as ReturnType<typeof rings>;
      expect(got.length).toBeGreaterThan(30);
      const bad = got.filter((q) => q.peak > q.table * 1.3 + 10);
      // 桌面的板缝（一道直的亮线）会正好穿过几个方向：一只最多算 3 个；亮边是迎光那半圈连成一片
      const per = new Map<string, string[]>();
      for (const q of bad) per.set(q.who, [...(per.get(q.who) ?? []), `${q.deg}° ${q.peak.toFixed(0)}/${q.table.toFixed(0)}`]);
      for (const [who, list] of per) expect(list.length, `${who}: ${list.join(", ")}`).toBeLessThanOrEqual(3);
      await page.close();
    });
});
