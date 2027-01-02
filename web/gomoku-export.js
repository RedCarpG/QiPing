// @ts-check
// 五子棋导出棋谱（docs/board-games/bond.md §3.4 棋谱本的导出）：一局写成文本，头几行写日期、谁执黑、结果，下面按手数写坐标
// （列 A–O、行从下往上 1–15，天元是 H8；和对局里、她说的坐标一个写法）。还有读回来（测试查「导出再读回来一样」）。
// 页面和插件共用，纯函数：只认着法（格子号）。

import { SIZE, coordName } from "./gomoku-rules.js";

const pad = (n) => String(n).padStart(2, "0");
const LEVEL = { easy: "陪你玩", normal: "认真下", hard: "不留手", adaptive: "棋逢对手" };

/** 文本：头几行（# 开头）+ 一行十手「1. H8 2. I9 ……」。 */
export function toText(meta, moves) {
  const d = new Date(typeof meta.startedAt === "number" ? meta.startedAt : Date.now());
  const youBlack = meta.you !== "white";
  const res =
    meta.result == null ? "没下完" : meta.result === "draw" ? "和棋" : `${(meta.result === "you") === youBlack ? "黑" : "白"}胜${meta.timeout ? "（香尽）" : meta.resigned || meta.herResigned ? "（认输）" : ""}`;
  const head = [
    "# 五子棋（15 路，无禁手）",
    `# 日期 ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`,
    `# 黑 ${youBlack ? "你" : "她"} · 白 ${youBlack ? "她" : "你"}${meta.mode === "guide" ? " · 指点" : meta.level ? ` · ${LEVEL[meta.level] ?? meta.level}` : ""}`,
    `# 结果 ${res} · 一共 ${moves.length} 手`,
  ];
  const lines = [];
  for (let k = 0; k < moves.length; k += 10)
    lines.push(
      moves
        .slice(k, k + 10)
        .map((c, j) => `${k + j + 1}. ${coordName(c)}`)
        .join(" "),
    );
  return [...head, "", ...lines, ""].join("\n");
}

/** 读回来：{ moves（格子号）, result（黑胜 / 白胜 / 和棋 / 没下完 / null）}。坐标认不出、重复落子丢错（带第几手）。 */
export function parseText(text) {
  const s = String(text);
  const r = /^#\s*结果\s+(\S+?)(?:（|\s|$)/m.exec(s);
  const body = s.replace(/^#.*$/gm, " ");
  const moves = [];
  const seen = new Set();
  for (const m of body.matchAll(/(\d+)\.\s*([A-Oa-o])(\d{1,2})/g)) {
    const x = m[2].toUpperCase().charCodeAt(0) - 65;
    const row = Number(m[3]);
    if (row < 1 || row > SIZE) throw new Error(`第 ${m[1]} 手认不出：${m[2]}${m[3]}`);
    const cell = (SIZE - row) * SIZE + x;
    if (seen.has(cell)) throw new Error(`第 ${m[1]} 手下在已经有子的地方：${m[2]}${m[3]}`);
    if (Number(m[1]) !== moves.length + 1) throw new Error(`手数接不上：第 ${m[1]} 手`);
    seen.add(cell);
    moves.push(cell);
  }
  return { moves, result: r ? r[1] : null };
}

/** 导出的文件名（不带后缀）：gomoku-20261117-2140。 */
export function exportName(meta) {
  const d = new Date(typeof meta.startedAt === "number" ? meta.startedAt : Date.now());
  return `gomoku-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}
