// @ts-check
// 围棋导出棋谱（docs/go.md §7 G4）：一局写成 SGF（FF[4]，Sabaki、KaTrain、KataGo 都认）：路数、贴目、规则（中国规则数子）、让子（AB 摆在星位、
// HA）、结果（RE：B+5.5、W+R……）、她讲过的复盘（C，挂在那一手上）。还有读 SGF（测试查「导出再读回来一样」，以后导入棋谱也能用）。
// 页面和插件共用，纯函数：只认着法（格子号，−1 停一手）和开局，提子、劫照规则重算。

import { BLACK, Game, PASS, WHITE, handicapPoints } from "./go-rules.js";

const pad = (n) => String(n).padStart(2, "0");
const LEVEL = { easy: "陪你玩", normal: "认真下", hard: "不留手", adaptive: "棋逢对手" };
const A = "a".charCodeAt(0);

/** 格子号 → SGF 坐标（列从左、行从上，a 起）；停一手是空的。 */
export function sgfPoint(cell, n) {
  if (cell === PASS) return "";
  return String.fromCharCode(A + (cell % n)) + String.fromCharCode(A + Math.floor(cell / n));
}
/** SGF 坐标 → 格子号（空的、19 路以内的 tt 是停一手；认不出回 null）。 */
export function sgfCell(s, n) {
  if (s === "" || (s === "tt" && n <= 19)) return PASS;
  if (!/^[a-s]{2}$/.test(s)) return null;
  const x = s.charCodeAt(0) - A;
  const y = s.charCodeAt(1) - A;
  return x < n && y < n ? y * n + x : null;
}

const esc = (v) => String(v).replace(/\\/g, "\\\\").replace(/]/g, "\\]");

/** 一局的开局（路数、让子、贴目）照记录摆好，着法照规则走（走不通的停住，只导出前面走得通的）。 */
function replay(meta, moves) {
  const size = [9, 13, 19].includes(meta.size) ? meta.size : 9;
  const handicap = meta.handicap ?? 0;
  const g = new Game({ size, handicap, ...(typeof meta.komi === "number" ? { komi: meta.komi } : {}) });
  const ok = [];
  for (const c of moves) {
    if (!g.play(c)) break;
    ok.push(c);
  }
  return { g, size, moves: ok };
}

/** 主人执什么（1 黑 2 白）。 */
const youOf = (meta) => (meta.you === "white" ? WHITE : BLACK);

/** RE：B+5.5、W+R、W+T（香烧完了）、0（和）；没下完、没有结果回 null。 */
function resultOf(meta) {
  if (meta.result !== "you" && meta.result !== "her" && meta.result !== "draw") return null;
  if (meta.result === "draw") return "0";
  const youBlack = youOf(meta) === BLACK;
  const blackWon = (meta.result === "you") === youBlack;
  const w = blackWon ? "B" : "W";
  if (meta.timeout) return `${w}+T`;
  if (meta.resigned || meta.herResigned) return `${w}+R`;
  if (typeof meta.margin === "number" && meta.margin !== 0) return `${w}+${Math.abs(meta.margin)}`;
  return `${w}+`;
}

function dateOf(ts) {
  const d = new Date(typeof ts === "number" ? ts : Date.now());
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * SGF。meta：对局记录的 meta（game: "go"、size、handicap、komi、you: black / white、result: you / her / draw / null、margin、
 * resigned、herResigned、mode、level、startedAt）。moves：格子号（−1 停一手）。comments：{ 第几手: 她讲的 }（0 是总评，挂在开头）。
 */
export function toSgf(meta, moves, comments = {}) {
  const { g, size, moves: ok } = replay(meta, moves);
  const you = "我";
  const her = "Cirra";
  const youBlack = youOf(meta) === BLACK;
  const mode = meta.mode === "guide" ? "指点" : (LEVEL[meta.level] ?? "认真下");
  const hc = g.handicap;
  const head = [
    "GM[1]",
    "FF[4]",
    "CA[UTF-8]",
    "AP[Cirra:board-games]",
    `SZ[${size}]`,
    "RU[Chinese]",
    `KM[${g.komi}]`,
    ...(hc ? [`HA[${hc}]`, `AB${handicapPoints(size, hc).map((c) => `[${sgfPoint(c, size)}]`).join("")}`] : []),
    `PB[${esc(youBlack ? you : her)}]`,
    `PW[${esc(youBlack ? her : you)}]`,
    `DT[${dateOf(meta.startedAt)}]`,
    `EV[${esc(`棋枰 · ${mode}`)}]`,
  ];
  const re = resultOf(meta);
  if (re) head.push(`RE[${re}]`);
  const notes = [`中国规则数子，贴 ${g.komi} 目`];
  if (hc) notes.push(`让 ${hc} 子（${youBlack ? "她让你" : "你让她"}），黑还白 ${hc / 2} 子`);
  if (meta.timeout) notes.push("你这炷香烧完了");
  else if (meta.resigned) notes.push("你认输");
  if (meta.herResigned) notes.push("她认输");
  head.push(`GC[${esc(notes.join("；"))}]`);
  if (comments[0]) head.push(`C[${esc(comments[0])}]`);
  const nodes = [`;${head.join("")}`];
  const color = (k) => {
    // 让子局白先
    const first = hc ? WHITE : BLACK;
    return (k % 2 === 0) === (first === BLACK) ? "B" : "W";
  };
  ok.forEach((c, k) => {
    const say = comments[k + 1];
    nodes.push(`;${color(k)}[${sgfPoint(c, size)}]${say ? `C[${esc(say)}]` : ""}`);
  });
  // 一行不超过 80 个字符左右（SGF 不在乎换行，看着方便）
  const lines = [];
  let line = "(";
  for (const n of nodes) {
    if (line.length > 1 && line.length + n.length > 78) {
      lines.push(line);
      line = n;
    } else line += n;
  }
  lines.push(`${line})`);
  return `${lines.join("\n")}\n`;
}

/** 读 SGF 的属性值（处理 \\ 转义）：回 [值, 读到哪]。 */
function readValue(s, i) {
  let out = "";
  for (i++; i < s.length; i++) {
    const ch = s[i];
    if (ch === "\\") {
      i++;
      // 软换行（\ 加换行）不算字
      if (s[i] === "\n" || s[i] === "\r") continue;
      out += s[i] ?? "";
    } else if (ch === "]") return [out, i + 1];
    else out += ch;
  }
  throw new Error("SGF 里一个 [ 没有配对的 ]");
}

/**
 * 读 SGF（只读主线：每处分支取第一支）。回 { props（根节点的属性）, size, komi, handicap, black / white（摆好的子）, moves（格子号，−1 停一手）,
 * colors（每一手是 B 还是 W）, result, comments（{ 第几手: C }，0 是根节点）}。着法照规则逐手走（含提子、劫），走不通、轮错了丢错（带第几手）。
 */
export function parseSgf(text) {
  const s = String(text);
  const start = s.indexOf("(");
  if (start < 0) throw new Error("不是 SGF：没有 (");
  /** @type {Record<string, string[]>[]} */
  const nodes = [];
  let i = start + 1;
  let depth = 1;
  let cur = null;
  // 主线：碰到第一个分支的 ( 进去，它的 ) 之后同一层的别的分支跳过
  while (i < s.length && depth > 0) {
    const ch = s[i];
    if (ch === ";") {
      cur = {};
      nodes.push(cur);
      i++;
    } else if (ch === "(") {
      depth++;
      i++;
    } else if (ch === ")") {
      // 主线走完了（第一支的末尾）：后面的分支不要
      break;
    } else if (/[A-Za-z]/.test(ch)) {
      let id = "";
      while (i < s.length && /[A-Za-z]/.test(s[i])) id += s[i++];
      id = id.replace(/[a-z]/g, "");
      const vals = [];
      while (i < s.length) {
        while (/\s/.test(s[i] ?? "")) i++;
        if (s[i] !== "[") break;
        const [v, j] = readValue(s, i);
        vals.push(v);
        i = j;
      }
      if (cur) (cur[id] ??= []).push(...vals);
    } else i++;
  }
  if (!nodes.length) throw new Error("SGF 里没有节点");
  const root = nodes[0];
  const one = (k) => root[k]?.[0];
  const size = Number(one("SZ") ?? 19);
  if (![9, 13, 19].includes(size)) throw new Error(`没有 ${size} 路`);
  const komi = Number(one("KM") ?? 7.5);
  const pts = (list) =>
    (list ?? []).map((v) => {
      const c = sgfCell(v, size);
      if (c === null || c < 0) throw new Error(`认不出的点：${v}`);
      return c;
    });
  const black = pts(root.AB);
  const white = pts(root.AW);
  const ha = Number(one("HA") ?? 0);
  // 让子摆在星位、和 HA 对得上：照让子开局；别的照「摆好的局面」
  const std = handicapPoints(size, ha);
  const asHandicap = ha >= 2 && !white.length && black.length === std.length && std.every((c) => black.includes(c));
  const g = asHandicap ? new Game({ size, handicap: ha, komi }) : new Game({ size, komi, ...(black.length || white.length ? { setup: { black, white, turn: one("PL") === "W" ? WHITE : BLACK } } : {}) });
  const moves = [];
  const colors = [];
  const comments = {};
  if (one("C")) comments[0] = one("C");
  for (const n of nodes.slice(1)) {
    const who = n.B ? "B" : n.W ? "W" : null;
    if (!who) continue;
    const v = n[who][0] ?? "";
    const c = sgfCell(v, size);
    if (c === null) throw new Error(`第 ${moves.length + 1} 手认不出：${v}`);
    if ((who === "B" ? BLACK : WHITE) !== g.turn) throw new Error(`第 ${moves.length + 1} 手轮错了：${who}`);
    if (!g.play(c)) throw new Error(`第 ${moves.length + 1} 手走不通：${v}`);
    moves.push(c);
    colors.push(who);
    if (n.C?.[0]) comments[moves.length] = n.C[0];
  }
  return { props: root, size, komi, handicap: asHandicap ? ha : 0, black, white, moves, colors, result: one("RE") ?? null, comments, game: g };
}

/** 导出的文件名（不带后缀）：go-9-20261117-2140。 */
export function exportName(meta) {
  const d = new Date(typeof meta.startedAt === "number" ? meta.startedAt : Date.now());
  const size = [9, 13, 19].includes(meta.size) ? meta.size : 9;
  return `go-${size}-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}
