// 测试用：从字符画摆棋盘（. 空、x 黑、o 白，一行 15 格；少写的行、列当空），一个可重放的随机数；设计 §3.1 那一局和它每个局面的分析。
import { analyze } from "../web/gomoku-analysis.js";
import { BLACK, SIZE, WHITE } from "../web/gomoku-rules.js";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** web/index.html 引的版式文件（web/css/*.css，B3 从 style.css 拆开），照引的顺序。 */
export function layoutCssFiles(): string[] {
  const html = readFileSync(join(__dirname, "..", "web", "index.html"), "utf8");
  return [...html.matchAll(/href="(css\/[\w-]+\.css)"/g)].map((m) => m[1]);
}
/** 版式文件照引的顺序拼起来（以前的 style.css 全文）。 */
export function layoutCss(): string {
  return layoutCssFiles()
    .map((f) => readFileSync(join(__dirname, "..", "web", f), "utf8"))
    .join("\n");
}

export function boardFrom(rows: string[]): Int8Array {
  const cells = new Int8Array(SIZE * SIZE);
  rows.forEach((row, y) => {
    [...row.replace(/\s+/g, "")].forEach((ch, x) => {
      if (ch === "x") cells[y * SIZE + x] = BLACK;
      else if (ch === "o") cells[y * SIZE + x] = WHITE;
    });
  });
  return cells;
}

export const at = (x: number, y: number) => y * SIZE + x;

export function rng(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const C = "ABCDEFGHIJKLMNO";
/** 坐标 → 格子号（H8 是天元）。 */
export const cell = (n: string) => (15 - Number(n.slice(1))) * 15 + C.indexOf(n[0]);
export const coordOf = (i: number) => `${C[i % 15]}${15 - Math.floor(i / 15)}`;
/** docs/minigames-ai.md §3.1 的那一局（黑先）：第 9 手 F8 没挡白棋的活三，白 J9 成活四。 */
export const GAME = ["H8", "H9", "I7", "G9", "G7", "I9", "J6", "K5", "F8", "J9"].map(cell);

export function cellsAfter(moves: number[], k: number) {
  const cells = new Int8Array(225);
  moves.slice(0, k).forEach((c, j) => (cells[c] = j % 2 ? WHITE : BLACK));
  return cells;
}
/** 每个局面的分析（不限时间，结果固定）。 */
export function analyses(moves: number[]) {
  return Array.from({ length: moves.length + 1 }, (_, k) => analyze(cellsAfter(moves, k), k % 2 ? WHITE : BLACK, { budgetMs: 1e9 }));
}

/**
 * 侧边栏没有了，那几页在 Esc 菜单里：开菜单、点进那一页。
 * go：talk 和她说话（是右边那张「这一局」）· review 复盘 · old 棋录 · bond 棋缘 · settings 设置 · primer 启蒙 / 残局 / 游历 · debug 调试 · new 新局。
 */
export async function openPage(page: { evaluate: (fn: (g: string) => void, arg: string) => Promise<unknown> }, go: string): Promise<void> {
  await page.evaluate((g: string) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const d = (globalThis as any).document;
    // 「和她说话」那一页并进了右边那张「这一局」（窗口右沿竖写的那一条），不在菜单里了
    if (g === "talk") {
      if (d.getElementById("chat-toggle")?.getAttribute("aria-expanded") !== "true") d.getElementById("chat-toggle")?.click();
      // 复盘也在那张笺里（下完了会自动换到复盘）：笺在复盘页时点笺头的「‹ 对话」回对话页
      if (d.getElementById("chat")?.classList.contains("rv")) d.querySelector('#chat-head [data-view="talk"]')?.click();
      return;
    }
    if (d.getElementById("menu")?.hidden) d.getElementById("menubtn")?.click();
    d.querySelector(`#menu [data-go="${g}"]`)?.click();
  }, go);
}

/**
 * 测试里偏好写着 tab: "settings" / "bond" / "primer" / "debug"（以前一开窗侧边栏就在那一页）：开窗是棋桌，
 * 那一页在菜单里——照偏好选中的那一页点进去（没选中别的就不动）。
 */
export async function openSavedTab(page: { evaluate: (fn: () => void) => Promise<unknown> }): Promise<void> {
  await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const d = (globalThis as any).document;
    // 偏好里的那一页（#side 里没藏的那个 #p-…；B3 前读侧边栏页签哪个选中）
    const t = d.querySelector("#side > .page:not([hidden])")?.id.slice(2);
    if (!t || t === "game" || t === "review") return;
    if (d.getElementById("menu")?.hidden) d.getElementById("menubtn")?.click();
    d.querySelector(`#menu [data-go="${t}"]`)?.click();
  });
}

/**
 * 换棋：菜单开着时左上那三枚棋签藏起来（菜单里有大的），点看得见的那一套——菜单里的 [data-mk]，不然左上的 #k-…。
 */
export async function clickKind(page: { evaluate: <T>(fn: (k: string) => T, arg: string) => Promise<T>; click: (sel: string) => Promise<void> }, k: string): Promise<void> {
  const sel = await page.evaluate((kk: string) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const d = (globalThis as any).document;
    const m = d.querySelector(`#menu [data-mk="${kk}"]`);
    return m && m.getClientRects().length ? `#menu [data-mk="${kk}"]` : `#k-${kk}`;
  }, k);
  await page.click(sel);
}
