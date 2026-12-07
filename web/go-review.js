// @ts-check
// 围棋复盘（docs/go.md §3.4，G4）：转折点挑选、pv 摆出来、列表里那一行的字。页面和插件共用，纯函数。
// 转折点只用对局记录里存的数（每一手的局势分、9 路的损失）和规则查得出的（go-analysis.js 的 tactics：送吃、该逃没逃、逃征子、
// 填眼、自紧气、大龙；吃掉、救活、征子吃住、杀大龙；一次提了几子、开劫），所以一打开复盘就定了，不等每一手的分析补算完；
// 插件拿同一份记录再挑一遍，对得上才讲（和象棋 web/xiangqi-review.js 一个意思）。
// 13、19 路的胜率只当方向（G2a）：转折点只看战术上准的那些，折线只给方向。

import { GOOD_MIN, LOSS, WINRATE_TRUSTED, tactics } from "./go-analysis.js";
import { Game, PASS, coordName } from "./go-rules.js";

/**
 * 转折点的种类：bad 你大错（朱红）、good 你好棋（石青）；take 一次提了一块、dragon 大龙被杀、ko 开劫（灰）。
 */
export const GO_POINT_KINDS = ["bad", "good", "take", "dragon", "ko"];
/** 一局最多标几个（§3.4：19 路一盘长，最多 8 个）。 */
export const GO_MAX_POINTS = 8;
/** 一次提这么多子算「提了一块」（§3.1：9 路 ≥ 3，13、19 路 ≥ 4）。 */
export const TAKE_MIN = { 9: 3, 13: 4, 19: 4 };

/** 战术错、好棋的事实说成字（和 src/go-guide.ts 的一样）。 */
export const GO_ERROR_WORD = {
  selfAtari: "送吃",
  ignoredAtari: "该逃没逃",
  ladder: "逃征子",
  fillEye: "填了自己的眼",
  selfFill: "自己紧了气",
  missedCapture: "该提不提",
  dragon: "大龙危险",
};
export const GO_GOOD_WORD = { capture: "吃掉", save: "救活", ladder: "征子吃住", kill: "杀掉大龙" };

/** 照这一局的开局（路数、让子、贴目）摆出前 k 手（走不通的停在那里）。 */
export function goGameAt({ size, handicap = 0, komi }, moves, k) {
  const g = new Game({ size, handicap, ...(typeof komi === "number" ? { komi } : {}) });
  for (const c of moves.slice(0, k)) if (!g.play(c)) break;
  return g;
}

/** 一手的战术事实（停一手、走不通是空的）。 */
function factsOf(g, cell) {
  if (cell === PASS || g.whyIllegal(cell) !== null) return { captured: 0, errors: [], good: [] };
  return tactics(g, cell);
}

/**
 * 每一手的事实（转折点、列表那一行都用它）：{ turn, cell, by, errors（不含该提不提）, good, captured（这手提了几子）, ko（这手开劫）}。
 * o：{ size, handicap, komi, moves（格子号，−1 停一手）, you（主人的颜色 1 黑 2 白）}。走不通的那一手停住（后面的不要）。
 */
export function goFacts({ size, handicap = 0, komi, moves, you }) {
  const g = new Game({ size, handicap, ...(typeof komi === "number" ? { komi } : {}) });
  const out = [];
  for (let k = 0; k < moves.length; k++) {
    const cell = moves[k];
    if (g.whyIllegal(cell) !== null) break;
    const by = g.turn === you ? "you" : "her";
    const t = factsOf(g, cell);
    g.play(cell);
    // 刚下过一手，一定有
    const mv = /** @type {NonNullable<ReturnType<typeof g.moves.at>>} */ (g.moves.at(-1));
    out.push({
      turn: k + 1,
      cell,
      by,
      errors: t.errors.filter((e) => e.kind !== "missedCapture"),
      good: t.good,
      captured: mv.captured.length,
      ko: mv.captured.length === 1 && g.koCell !== null,
    });
  }
  return out;
}

/**
 * 挑转折点。o：goFacts 要的那几样，加 scores（第 k 手下完的局势分，主人看；没算是 null）、losses（第 k 手主人损失多少，
 * 胜率的百分点；只有 9 路有，别的是 null）；facts（goFacts 的结果，给了就不重算）。
 * 回 [{ turn（第几手，从 1 起）, kind, weight }]，按手数排，最多 8 个。
 */
export function goTurningPoints(o) {
  const { size, scores = [], losses = [] } = o;
  const facts = o.facts ?? goFacts(o);
  const trusted = !!WINRATE_TRUSTED[size];
  const blunder = (LOSS[size] ?? LOSS[19]).blunder;
  const take = TAKE_MIN[size] ?? 4;
  const out = [];
  let koSaid = false;
  for (const f of facts) {
    const k = f.turn - 1;
    const loss = trusted ? (losses[k] ?? null) : null;
    const cand = [];
    const big = (list) => Math.max(0, ...list.map((x) => x.size));
    if (f.by === "you") {
      if (f.errors.length) cand.push({ kind: "bad", weight: 600 + 20 * Math.min(20, big(f.errors)) + (f.errors.some((e) => e.kind === "dragon") ? 200 : 0) });
      else if (loss !== null && loss >= blunder) cand.push({ kind: "bad", weight: 400 + Math.min(400, loss * 5) });
      const good = f.good.filter((x) => x.kind !== "capture" || x.size >= GOOD_MIN);
      if (good.length) cand.push({ kind: "good", weight: 300 + 20 * Math.min(20, big(good)) + (good.some((x) => x.kind === "kill") ? 300 : 0) });
    } else if (f.good.some((x) => x.kind === "kill")) cand.push({ kind: "dragon", weight: 800 });
    if (f.captured >= take) cand.push({ kind: "take", weight: (f.by === "her" ? 350 : 250) + 20 * Math.min(20, f.captured) });
    if (f.ko && !koSaid) {
      koSaid = true;
      cand.push({ kind: "ko", weight: 150 });
    }
    if (cand.length) {
      cand.sort((a, b) => b.weight - a.weight);
      out.push({ turn: f.turn, ...cand[0] });
    }
  }
  return out
    .sort((a, b) => b.weight - a.weight || a.turn - b.turn)
    .slice(0, GO_MAX_POINTS)
    .sort((a, b) => a.turn - b.turn);
}

/**
 * 把一串着法（pv）从 game 这个局面接着摆出来：落点标 1 2 3……（半透明），后来被提掉的子不标；停一手、走不通就停。
 * 回 { cells（摆完的样子）, ghosts（摆上去还在的格子号）, labels（[{ s, n }]）, moves（走得通的那几手）}。不改 game。
 */
export function goLineGhosts(game, line) {
  const g = new Game({ size: game.size, handicap: game.handicap, komi: game.komi });
  for (const m of game.moves) g.play(m.cell);
  const ok = [];
  const labels = [];
  for (const c of line) {
    if (c === PASS || !g.play(c)) break;
    ok.push(c);
    const cap = new Set(/** @type {NonNullable<ReturnType<typeof g.moves.at>>} */ (g.moves.at(-1)).captured);
    for (let i = labels.length - 1; i >= 0; i--) if (cap.has(labels[i].s)) labels.splice(i, 1);
    labels.push({ s: c, n: ok.length });
  }
  return { cells: g.cells, ghosts: labels.map((l) => l.s), labels, moves: ok };
}

/**
 * 一步步摆（复盘「该下的」）：从 game 这个局面接着摆 line 的前 k 手，盘面照规则算（提掉的子连号一起没了）。
 * 同 goLineGhosts，labels 多一个 cur（第 k 手，正摆的这一手）。
 */
export function goLineStep(game, line, k) {
  const r = goLineGhosts(game, line.slice(0, Math.max(0, k)));
  return { ...r, labels: r.labels.map((l) => ({ ...l, cur: l.n === r.moves.length })) };
}

/** 一串着法写成坐标：「E3 D4 E4」。 */
export const lineCoords = (line, size) => line.map((c) => coordName(c, size)).join(" ");

const where = (cell, size) => (cell === PASS ? "停一手" : coordName(cell, size));
const errorWords = (list) => list.map((e) => `${GO_ERROR_WORD[e.kind] ?? "战术错"} ${e.size} 子`);

/**
 * 转折点在列表里那一行：「第 23 手 C4 · 大错（送吃 4 子）」「第 40 手她 E2 · 提了你 6 子」。只说档和子数，不说目数。
 * o：{ turn, cell, size, by, kind, errors, good, captured }。
 */
export function goPointLabel(o) {
  const head = `第 ${o.turn} 手${o.by === "her" ? "她" : ""} ${where(o.cell, o.size)}`;
  switch (o.kind) {
    case "bad": {
      const why = errorWords(o.errors ?? []).slice(0, 1)[0];
      return `${head} · 大错${why ? `（${why}）` : ""}`;
    }
    case "good": {
      const g = (o.good ?? []).slice().sort((a, b) => b.size - a.size)[0];
      return `${head} · 好棋${g ? `（${GO_GOOD_WORD[g.kind]} ${g.size} 子）` : ""}`;
    }
    case "take":
      return `${head} · 提了${o.by === "her" ? "你" : "她"} ${o.captured} 子`;
    case "dragon":
      return `${head} · 杀掉了你的大龙`;
    case "ko":
      return `${head} · 开劫`;
    default:
      return head;
  }
}

/** 列表里的点用哪种颜色（bad 朱红、good 石青，别的灰）。 */
export const goDotClass = (kind) => (kind === "bad" || kind === "good" ? kind : "near");

/**
 * 不是转折点的那一手（复盘里那一行）：「第 7 手 E5 · 好」「第 8 手她 C3 · 提 2 子」「第 19 手 D6 · 亏了」。
 * o：{ turn, cell, size, by, grade（9 路的档；13、19 路是 null）, errors, captured }。
 */
export function goPlyLine(o) {
  const head = `第 ${o.turn} 手${o.by === "her" ? "她" : ""} ${where(o.cell, o.size)}`;
  const cap = o.captured ? ` · 提 ${o.captured} 子` : "";
  if (o.by === "her") return head + cap;
  if (o.errors?.length) return `${head}${cap} · 大错（${errorWords(o.errors)[0]}）`;
  const g = o.grade === "blunder" ? "大错" : o.grade === "slack" ? "亏了" : o.grade === "good" || o.grade === "ok" ? "好" : "";
  return `${head}${cap}${g ? ` · ${g}` : ""}`;
}
