// @ts-check
// 象棋导出棋谱（docs/xiangqi.md §7 X3）：一局写成中文记谱的文本，和 ICCS 格式的 PGN（象棋软件常用的那种：
// [Format "ICCS"]，着法写成 H2-E2），能拿去别的象棋软件看。还有读 PGN（测试查「导出再读回来一样」，以后导入棋谱也能用）。
// 页面和插件共用，纯函数：只认着法（ICCS 整数）和开局 FEN，记谱按规则重算。

import { openingName } from "./xiangqi-book.js";
import { rounds, toChinese } from "./xiangqi-notation.js";
import { BLACK, Game, START_FEN, iccs, parseIccs } from "./xiangqi-rules.js";
import { jieqiText, jieqiXr } from "./jieqi.js";
import { JIEQI_KEYS, jieqiOfRecord } from "./games/xiangqi/variants.js";

// 揭棋（R5）：PGN 里 [Variant "Jieqi"]、[JieqiRules "free,dark,legless,pawn"]，FEN 用棋枰自己的写法（扣着的子写「*」+ 真身份），
// 正文前一段注释说明——一般的象棋软件读不了（暗子按位置走、走完才翻），只有棋枰自己读得回来。

const pad = (n) => String(n).padStart(2, "0");
const RESULT_PGN = { red: "1-0", black: "0-1", draw: "1/2-1/2" };
const REASON = { mate: "将死", stalemate: "困毙", resign: "认输", rule60: "60 回合没吃子", repetition: "三次重复", agreed: "双方同意", material: "双方都没有进攻的子" };
const HC = { first: "让先", knight: "让单马", knights: "让双马", rook: "让单车", rookKnight: "让车马" };
const LEVEL = { easy: "陪你玩", normal: "认真下", hard: "不留手", adaptive: "棋逢对手" };

/**
 * meta：对局记录的 meta（game: "xiangqi"、fen、you: red / black、result: you / her / draw / null、reason、resigned、herResigned、
 * mode、level、xqHandicap、giver、startedAt）。moves：ICCS 整数。走不通的着法停在那里（只导出前面走得通的）。
 */
function replay(meta, moves) {
  const fen = typeof meta.fen === "string" ? meta.fen : START_FEN;
  const jq = jieqiOfRecord(meta);
  const g = new Game({ fen, xr: jq ? jieqiXr(jq) : null });
  const texts = [];
  const ok = [];
  for (const m of moves) {
    const t = jq ? jieqiText(g.pos.cells, m) : toChinese(g.pos.cells, m);
    if (!g.play(m)) break;
    texts.push(t);
    ok.push(m);
  }
  return { fen, jq, texts, moves: ok, blackFirst: new Game({ fen }).turn === BLACK };
}

/** 赢的是哪一方的颜色（red / black / draw；没下完 null）。 */
function winnerSide(meta) {
  if (meta.result === "draw") return "draw";
  if (meta.result !== "you" && meta.result !== "her") return null;
  const youRed = meta.you !== "black";
  return (meta.result === "you") === youRed ? "red" : "black";
}

function dateOf(ts) {
  const d = new Date(typeof ts === "number" ? ts : Date.now());
  return { day: `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
}

function resultWords(meta, n) {
  if (meta.result == null) return `没下完 · ${n} 步`;
  const why = meta.timeout ? "香尽" : meta.resigned ? "你认输" : meta.herResigned ? "她认输" : (REASON[meta.reason] ?? "");
  const who = meta.result === "draw" ? "和棋" : meta.result === "you" ? "你胜" : "她胜";
  return `${who}${why ? `（${why}）` : ""} · 一共 ${n} 步`;
}

function handicapWords(meta) {
  if (!meta.xqHandicap || !HC[meta.xqHandicap]) return "";
  return `${meta.giver === "you" ? "你让她" : "她让你"}${HC[meta.xqHandicap].slice(1)}`;
}

/** 中文记谱的文本（一回合一行，红在前；让先局第一回合红方写「……」）。 */
export function toText(meta, moves) {
  const r = replay(meta, moves);
  const { day, time } = dateOf(meta.startedAt);
  const mode = meta.mode === "guide" ? "指点" : `对弈（${LEVEL[meta.level] ?? "认真下"}）`;
  const jqWords = r.jq ? [r.jq.free ? "士象自由" : "", r.jq.legless ? "马不蹩腿" : "", r.jq.pawn ? "过河兵" : "", r.jq.dark ? "暗着吃" : ""].filter(Boolean).join("、") : "";
  const head = [`${r.jq ? "揭棋" : "象棋"} · ${day.replace(/\./g, "-")} ${time}`, [mode, `你执${meta.you === "black" ? "黑" : "红"}`, handicapWords(meta), jqWords].filter(Boolean).join(" · ")];
  const name = r.fen === START_FEN ? openingName(r.moves) : null;
  if (name) head.push(`开局：${name}`);
  head.push(`结果：${resultWords(meta, r.moves.length)}`);
  const lines = rounds(r.texts, r.blackFirst).map((l) => l.replace(/^(\d+)\. /, (_, n) => `${n.padStart(3, " ")}. `));
  return `${head.join("\n")}\n\n${lines.join("\n")}\n`;
}

const tag = (k, v) => `[${k} "${String(v).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"]`;

/** ICCS 格式的 PGN。 */
export function toPgn(meta, moves) {
  const r = replay(meta, moves);
  const { day } = dateOf(meta.startedAt);
  const win = winnerSide(meta);
  const result = win ? RESULT_PGN[win] : "*";
  const you = "我";
  const her = "Cirra";
  const tags = [
    tag("Game", "Chinese Chess"),
    tag("Event", meta.mode === "guide" ? "棋枰 · 指点" : `棋枰 · ${LEVEL[meta.level] ?? "认真下"}`),
    tag("Date", day),
    tag("Red", meta.you === "black" ? her : you),
    tag("Black", meta.you === "black" ? you : her),
    tag("Result", result),
  ];
  const name = r.fen === START_FEN ? openingName(r.moves) : null;
  if (name) tags.push(tag("Opening", name));
  const jq = r.jq;
  if (jq) tags.push(tag("Variant", "Jieqi"), tag("JieqiRules", JIEQI_KEYS.filter((k) => /** @type {Record<string, unknown>} */ (jq)[k] === true).join(",") || "plain"));
  if (r.fen !== START_FEN) tags.push(tag("FEN", r.fen));
  tags.push(tag("Format", "ICCS"));
  const words = [];
  const up = (m) => {
    const s = iccs(m).toUpperCase();
    return `${s.slice(0, 2)}-${s.slice(2)}`;
  };
  let k = 0;
  if (r.blackFirst && r.moves.length) {
    words.push(`1. ...`, up(r.moves[0]));
    k = 1;
  }
  for (; k < r.moves.length; k++) {
    const ply = k + (r.blackFirst ? 1 : 0);
    if (ply % 2 === 0) words.push(`${ply / 2 + 1}.`);
    words.push(up(r.moves[k]));
  }
  words.push(result);
  // 一行不超过 80 个字符
  const body = [];
  let line = "";
  for (const w of words) {
    if (line && line.length + 1 + w.length > 80) {
      body.push(line);
      line = w;
    } else line = line ? `${line} ${w}` : w;
  }
  if (line) body.push(line);
  const note = r.jq ? "{揭棋：FEN 里「*」后面的字母是扣着的子的真身份；扣着的子按它站的位置走一步就翻开。一般的象棋软件读不了这一份。}\n" : "";
  return `${tags.join("\n")}\n\n${note}${body.join("\n")}\n`;
}

/**
 * 读 PGN（ICCS 格式）：{ tags, fen, moves（ICCS 整数）, result }。着法逐步照规则走，走不通丢错（带第几步）。
 * 认 H2-E2、h2e2 两种写法；跳过回合号、注释（{…}、;…）、变着（(…)）。
 */
export function parsePgn(text) {
  const tags = {};
  const s = String(text);
  for (const m of s.matchAll(/^\s*\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]\s*$/gm)) tags[m[1]] = m[2].replace(/\\(.)/g, "$1");
  let body = s.replace(/^\s*\[.*\]\s*$/gm, " ");
  body = body.replace(/\{[^}]*\}/g, " ").replace(/;[^\n]*/g, " ");
  // 变着可以套着写
  for (let k = 0; k < 8 && /\([^()]*\)/.test(body); k++) body = body.replace(/\([^()]*\)/g, " ");
  const fen = tags.FEN || START_FEN;
  const jr = tags.Variant === "Jieqi" ? String(tags.JieqiRules ?? "") : null;
  const g = new Game({ fen, xr: jr !== null ? jieqiXr(Object.fromEntries(JIEQI_KEYS.map((k) => [k, jr.split(",").includes(k)]))) : null });
  const moves = [];
  let result = "*";
  for (const raw of body.split(/\s+/)) {
    let w = raw.replace(/^\d+\.(\.\.)?/, "");
    if (!w || /^\.+$/.test(w)) continue;
    if (/^(1-0|0-1|1\/2-1\/2|\*)$/.test(w)) {
      result = w;
      continue;
    }
    const m = parseIccs(w);
    if (m < 0) throw new Error(`第 ${moves.length + 1} 步认不出：${w}`);
    if (!g.play(m)) throw new Error(`第 ${moves.length + 1} 步走不通：${w}`);
    moves.push(m);
  }
  return { tags, fen, moves, result };
}

/** 导出的文件名（不带后缀）：xiangqi-20261117-2140。 */
export function exportName(meta) {
  const d = new Date(typeof meta.startedAt === "number" ? meta.startedAt : Date.now());
  return `xiangqi-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}
