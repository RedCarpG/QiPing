// @ts-check
// 围棋启蒙的判题（docs/primer.md §3.0）：一道题怎么摆、你点的 / 下的对不对、错在哪、她怎么应、三级提示，全用规则（go-rules.js）、
// 战术（go-tactics.js 的气、叫吃、征子、Benson）和局部死活（go-life.js）判，不靠模型。
// 页面（web/go-primer.js）、插件（src/primer.ts 按同一套判法再核一次）、构建时的检查（checkGoBank，bench/check-primer.mjs 和单测跑）都用这一份。
// 不碰 DOM。题库在 primer-go-bank.js。
//
// 题的几种（kind）：
//   points  点出一组点，「好了」提交，集合一样才对。答案由 rule 算：libs（一块棋的气）· illegal（color 不能下的点，自杀点）·
//           eyes（color 的真眼，eyeStatus 证）· given（题里写的点，verify 说构建时怎么证：dead 死子 / falseEye 假眼那颗子）。
//           one: true 时点一下就判（点的那一点在答案里就对）。
//   move    下子：goal 写「要做到什么」（提掉、叫吃、逃出来、征子、做活、杀、气变多），做到了就对，不写死哪一点；
//           steps > 1 时她每步应（reply：life 照 go-life 挑最顽强的 · ladder 被征的一方往外长 · save 被叫吃的那块往外长）；
//           goals 给了就每一步一个 goal。
//   choice  选择题：答案由 rule 算（canPlay 能不能下 · eyes 几只真眼 · alive 无条件活了没有 · canKill 先下能不能杀 · winner 谁赢 ·
//           area 一方的子 + 地 · result 谁赢多少），选项的 value 对上算出来的那个就是答案，题里不写死哪一项对。
//   game    第八课那一盘指点局（页面交给对局那一套）

import { FINAL_EXAM, LESSONS, PUZZLES } from "./primer-go-bank.js";
import { ALIVE, DEAD, KO, UNKNOWN, eyeStatus, solveLife } from "./go-life.js";
import { bensonAlive, groupAt, inAtari, ladderCaptured } from "./go-tactics.js";
import { BLACK, EMPTY, Game, ILLEGAL_TEXT, PASS, WHITE, cellOf, coordName, marginText } from "./go-rules.js";

export const N = 9;
const COLOR = { x: BLACK, o: WHITE };
export const colorName = (c) => (c === BLACK ? "黑" : "白");

// ── 坐标 ─────────────────────────────

/** "E5" → 格子号（9 路）。 */
export const cell = (name) => {
  const c = cellOf(name, N);
  if (c === null) throw new Error(`点看不懂：${name}`);
  return c;
};
export const cellName = (c) => coordName(c, N);
const list = (v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const cells = (v) => list(v).map(cell);
const sameSet = (a, b) => a.length === b.length && new Set(a).size === new Set([...a, ...b]).size;
const sorted = (a) => [...a].sort((x, y) => x - y);

/** 题面的局面：board 是从上往下的 9 行（x 黑、o 白、. 空），turn 轮到谁（x / o，默认 x），ko 简单劫禁着的点。 */
export function gameOf(p) {
  const rows = p.board ?? [];
  if (rows.length !== N || rows.some((r) => r.length !== N)) throw new Error(`${p.id}：棋盘要 9 行、每行 9 个字`);
  const black = [];
  const white = [];
  rows.forEach((r, y) =>
    [...r].forEach((ch, x) => {
      if (ch === "x") black.push(y * N + x);
      else if (ch === "o") white.push(y * N + x);
      else if (ch !== ".") throw new Error(`${p.id}：棋盘上不认得的字 ${ch}`);
    }),
  );
  return new Game({ size: N, setup: { black, white, turn: COLOR[p.turn ?? "x"], ...(p.ko ? { ko: p.ko } : {}) } });
}

/** 题里你执哪一方（轮到的那一方）。 */
export const youOf = (p) => COLOR[p.turn ?? "x"];

/** 只亮的那一块（两个角的矩形）→ 格子号的集合；没给就是整个棋盘。 */
export function focusOf(p) {
  if (!p.focus) return null;
  const [a, b] = cells(p.focus);
  const [x0, x1] = [Math.min(a % N, b % N), Math.max(a % N, b % N)];
  const [y0, y1] = [Math.min(Math.floor(a / N), Math.floor(b / N)), Math.max(Math.floor(a / N), Math.floor(b / N))];
  const out = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push(y * N + x);
  return out;
}
const inFocus = (p, c) => {
  const f = focusOf(p);
  return !f || f.includes(c);
};

// ── 小工具（都是格子号）─────────────────────────────

const colorAt = (g, c) => g.board.c[g.board.pt(c)];
/** c 那一块棋：子、气（格子号）。 */
export function groupOf(g, c) {
  const b = g.board;
  const grp = groupAt(b, b.pt(c));
  return { color: grp.color, stones: sorted(grp.stones.map((q) => b.cell(q))), libs: sorted(grp.libs.map((q) => b.cell(q))) };
}
/** color 被叫吃的块（每块的子，格子号）。 */
function ataris(g, color) {
  const b = g.board;
  return inAtari(b, color).map((h) => sorted(b.stones(h).map((q) => b.cell(q))));
}
const key = (stones) => stones.join(",");
/** 无条件活（Benson）：c 那一块在不在里面。 */
export function aliveAt(g, c) {
  const b = g.board;
  const p = b.pt(c);
  return bensonAlive(b, b.c[p]).has(b.head[p]);
}
/** 一个点四周（上下左右）。 */
function around(c) {
  const x = c % N;
  const y = Math.floor(c / N);
  const out = [];
  if (x > 0) out.push(c - 1);
  if (x < N - 1) out.push(c + 1);
  if (y > 0) out.push(c - N);
  if (y < N - 1) out.push(c + N);
  return out;
}
/** 斜角。 */
function diagonals(c) {
  const x = c % N;
  const y = Math.floor(c / N);
  const out = [];
  for (const [dx, dy] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ])
    if (x + dx >= 0 && x + dx < N && y + dy >= 0 && y + dy < N) out.push(c + dx + dy * N);
  return out;
}

/** 一块被叫吃的棋能不能逃出来：逃完 ≥ 3 口气，或者 2 口气、她从哪边叫吃都征不死。 */
export function escaped(g, c) {
  if (colorAt(g, c) === EMPTY) return false;
  const grp = groupOf(g, c);
  if (grp.libs.length >= 3) return true;
  if (grp.libs.length <= 1) return false;
  const attacker = 3 - grp.color;
  for (const L of grp.libs) {
    const t = cloneGame(g);
    t.turn = attacker;
    if (t.whyIllegal(L) !== null) continue;
    t.play(L);
    if (colorAt(t, c) !== grp.color) return false;
    const b = t.board;
    if (b.liberties(b.head[b.pt(c)], 2) === 1 && ladderCaptured(b, b.head[b.pt(c)])) return false;
  }
  return true;
}

/** 照 Game 复制一份（局面、轮到谁、劫；不带走过的历史）。 */
function cloneGame(g) {
  const t = new Game({ size: N, setup: { black: [], white: [], turn: g.turn } });
  t.board = g.board.clone();
  t.turn = g.turn;
  t.seen = new Set(g.seen);
  t.keys = [...g.keys];
  t.moves = [...g.moves];
  return t;
}

// ── 判法：走子题 ─────────────────────────────

/**
 * 一步下完（after 是下完的局面，before 是下之前的）goal 做到了没有。回 null 是做到了，不然回一句「为什么不对」（规则查的）。
 * 死活（life）不在这里（要看她怎么应），在 Puzzle 里。
 */
function goalMiss(goal, p, before, after, c, you) {
  const her = 3 - you;
  if (goal.capture) {
    const want = cells(goal.capture);
    const left = want.filter((s) => colorAt(after, s) === her);
    if (left.length) {
      const grp = groupOf(after, left[0]);
      const touched = around(c).some((s) => grp.stones.includes(s));
      return p.miss ?? (touched ? `它还有 ${grp.libs.length} 口气，堵一口不够。` : `这一手没堵它的气：它还有 ${grp.libs.length} 口气。`);
    }
  }
  if (goal.minCaptured) {
    const n = after.moves.at(-1)?.captured.length ?? 0;
    if (n < goal.minCaptured) return p.miss ?? (n ? `只提了 ${n} 子；还有一块更大的也被叫吃了。` : "这一手没提到子。");
  }
  if (goal.moreLibs) {
    const s = cell(goal.moreLibs);
    const was = groupOf(before, s).libs.length;
    const now = colorAt(after, s) === you ? groupOf(after, s).libs.length : 0;
    if (now <= was)
      return p.miss ?? (around(c).some((q) => groupOf(before, s).stones.includes(q)) ? `气还是 ${now} 口，没变多。` : "这一手没挨着它，它的气没变。");
  }
  if (goal.newAtari) {
    const old = new Set(ataris(before, her).map(key));
    if (!ataris(after, her).some((s) => !old.has(key(s)))) return p.miss ?? "这一手没叫吃她的子：叫吃是让她的一块只剩一口气。";
  }
  if (goal.escape) {
    const s = cell(goal.escape);
    if (colorAt(after, s) !== you) return "被提了。";
    const grp = groupOf(after, s);
    if (grp.libs.length <= 1) return p.miss ?? "还是只剩一口气，她下一手就提。";
    if (!escaped(after, s)) return p.miss ?? "这样她还能一路叫吃下去（征子），跑不掉。";
  }
  return null;
}

/** 死活：下完以后（轮到她）这块棋的结论（从守的一方看）。目标被提了就是死。 */
export function lifeAfter(p, g) {
  const goal = p.goal;
  const target = cells(goal.target);
  const defender = colorAt(g, target[0]) || COLOR[goal.defender];
  if (target.some((s) => colorAt(g, s) !== COLOR[goal.defender])) return { status: DEAD, moves: [], best: [] };
  return solveLife(g, { region: cells(goal.region), target, defender: COLOR[goal.defender] ?? defender, toPlay: g.turn });
}

/** 她（轮到的一方）怎么应死活：挑对她最好的结论里格子号最小的一手（页面、插件一样）。 */
export function lifeReply(p, g) {
  const r = lifeAfter(p, g);
  if (!r.moves.length) return PASS;
  const herDefends = COLOR[p.goal.defender] === g.turn;
  const order = herDefends ? [ALIVE, KO, UNKNOWN, DEAD] : [DEAD, KO, UNKNOWN, ALIVE];
  for (const s of order) {
    const ms = r.moves.filter((m) => m.status === s && m.cell >= 0 && g.whyIllegal(m.cell) === null).map((m) => m.cell);
    if (ms.length) return Math.min(...ms);
  }
  return PASS;
}

/** 被征的那块往外长（能提掉旁边叫吃着它的子就提）；被叫吃的一块往外长（save）。 */
function runReply(g, c) {
  if (colorAt(g, c) === EMPTY) return PASS;
  const grp = groupOf(g, c);
  const b = g.board;
  for (const s of grp.stones)
    for (const q of around(s))
      if (colorAt(g, q) === 3 - grp.color) {
        const o = groupOf(g, q);
        if (o.libs.length === 1 && g.whyIllegal(o.libs[0]) === null) return o.libs[0];
      }
  void b;
  const L = grp.libs.find((s) => g.whyIllegal(s) === null);
  return L ?? PASS;
}

// ── 一道题的过程 ─────────────────────────────

/**
 * 一道题做的过程（页面一道题一个；插件核对时照你做的那几下重放一遍）。played 是你下的格子号（她的应不在里面），picked 是点了的点。
 */
/** @typedef {import("./primer-go.js").Puzzle} PZ */
export class Puzzle {
  constructor(p) {
    this.p = p;
    this.you = youOf(p);
    /** @type {PZ["game"]} */ this.game;
    /** @type {number[]} */ this.played;
    /** @type {number[]} */ this.replies;
    /** @type {number[]} */ this.picked;
    this.reset();
  }

  reset() {
    this.game = gameOf(this.p);
    this.played = [];
    this.replies = [];
    this.picked = [];
    this.done = false;
  }

  get cells() {
    return this.game.cells;
  }

  get steps() {
    const p = this.p;
    if (p.goal?.ladder) return p.steps ?? 8;
    return p.steps ?? (p.goals ? p.goals.length : 1);
  }

  yourMoves() {
    return this.played.length;
  }

  goalAt(k) {
    const p = this.p;
    return p.goals ? p.goals[Math.min(k, p.goals.length - 1)] : (p.goal ?? {});
  }

  /** 你下在 c。回 { ok: false, why, illegal? } 或 { ok: true, done, reply? }。 */
  move(c) {
    const p = this.p;
    if (p.kind !== "move" || this.done) return { ok: false, why: "这题不用下子。" };
    if (!inFocus(p, c)) return { ok: false, why: "这道题只在亮着的那一块里下。", outside: true };
    const why = this.game.whyIllegal(c);
    if (why) return { ok: false, why: `${ILLEGAL_TEXT[why]}。`, illegal: true, key: why };
    const k = this.played.length;
    const goal = this.goalAt(k);
    const before = cloneGame(this.game);
    this.game.play(c);
    this.played.push(c);
    const after = this.game;
    const last = k + 1 >= this.steps;
    if (goal.ladder) {
      const t = cell(goal.ladder);
      if (colorAt(after, t) !== 3 - this.you) return this.finish();
      const b = after.board;
      const h = b.head[b.pt(t)];
      if (b.liberties(h, 2) >= 2) return this.fail(p.miss ?? "这一手没叫吃它：它还有两口气，跑掉了。");
      if (!ladderCaptured(b, h)) return this.fail(p.missDir ?? "这样叫吃，它往外一长就有三口气了，跑得掉。换一边叫吃。");
      if (last) return this.fail("步数用完了。");
      return this.answer(runReply(after, t));
    }
    if (goal.life) {
      const r = lifeAfter(p, after);
      const want = goal.life;
      if (r.status !== want) {
        const her = lifeReply(p, after);
        const at = her >= 0 ? cellName(her) : "";
        if (want === DEAD) return this.fail(p.miss ?? (r.status === KO ? "这样会变成劫。" : `她下${at ? ` ${at}` : "一手"}，就有两只眼了。`));
        return this.fail(p.miss ?? (r.status === KO ? "这样会变成劫。" : `她下${at ? ` ${at}` : "一手"}，这块就做不出两只眼了。`));
      }
      // 杀的一方：提光了、或者守的一方已经做不出眼（结论是死）；活的一方：结论是活
      if (last) return this.finish();
      return this.answer(lifeReply(p, after));
    }
    const miss = goalMiss(goal, p, before, after, c, this.you);
    if (miss) return this.fail(miss);
    if (last) return this.finish();
    if (p.reply === "save") {
      const her = 3 - this.you;
      const old = new Set(ataris(before, her).map(key));
      const fresh = ataris(after, her).find((s) => !old.has(key(s)));
      return this.answer(fresh ? runReply(after, fresh[0]) : PASS);
    }
    return { ok: true, done: false };
  }

  /** 她应一手（PASS 就是她不应，还是轮到你）。 */
  answer(r) {
    if (r === PASS) {
      this.game.turn = this.you;
      this.replies.push(PASS);
      return { ok: true, done: false, reply: PASS };
    }
    this.game.play(r);
    this.replies.push(r);
    return { ok: true, done: false, reply: r };
  }

  fail(why) {
    return { ok: false, why };
  }

  finish() {
    this.done = true;
    return { ok: true, done: true };
  }

  /** 点一个点（多选的切换；one 的点一下就判）。 */
  pick(c) {
    const p = this.p;
    if (this.done) return { ok: false, why: "" };
    if (p.kind !== "points") return { ok: false, why: "这题不用点。" };
    if (!inFocus(p, c)) return { ok: false, why: "这道题只看亮着的那一块。", outside: true };
    if (p.one) return this.judgeSet([c]);
    const k = this.picked.indexOf(c);
    if (k >= 0) this.picked.splice(k, 1);
    else this.picked.push(c);
    return { toggled: true };
  }

  submit() {
    return this.judgeSet([...this.picked]);
  }

  choose(i) {
    const p = this.p;
    if (this.done) return { ok: false, why: "" };
    const opts = p.options ?? [];
    if (!(i >= 0 && i < opts.length)) return { ok: false, why: "" };
    if (i === answerOf(p)) {
      this.done = true;
      return { ok: true, done: true };
    }
    return { ok: false, why: opts[i].wrong ?? p.miss ?? choiceWhy(p) };
  }

  judgeSet(chosen) {
    const p = this.p;
    const want = answerOf(p);
    if (p.one) {
      const s = chosen[0];
      if (want.includes(s)) {
        this.done = true;
        return { ok: true, done: true };
      }
      return { ok: false, why: (p.wrongAt && p.wrongAt[cellName(s)]) ?? p.miss ?? "不是这一点。", at: s };
    }
    if (sameSet(chosen, want)) {
      this.done = true;
      return { ok: true, done: true };
    }
    const extra = chosen.filter((s) => !want.includes(s));
    const lack = want.filter((s) => !chosen.includes(s));
    return { ok: false, why: setWhy(p, this.game, extra, lack), extra, lack };
  }
}

/** 多选错了说什么：数气点了斜角、点了有子的点、多了、少了。 */
function setWhy(p, g, extra, lack) {
  if (p.rule === "libs" && extra.length) {
    const grp = groupOf(g, cell(p.of));
    const s = extra[0];
    if (colorAt(g, s) !== EMPTY) return colorAt(g, s) === grp.color ? "点到自己的子了：气是旁边的空点。" : `${colorName(colorAt(g, s))}子占着的点不算气。`;
    if (grp.stones.some((q) => diagonals(q).includes(s)) && !grp.stones.some((q) => around(q).includes(s))) return "斜着的不算气：上下左右挨着的空点才是。";
    return "这一点不挨着这块棋。";
  }
  if (p.rule === "illegal" && extra.length) {
    const s = extra[0];
    const col = COLOR[p.color ?? p.turn ?? "x"];
    if (colorAt(g, s) !== EMPTY) return "有子的点本来就下不了，这题只看空点。";
    const t = cloneGame(g);
    t.turn = col;
    const capt = t.play(s) && /** @type {NonNullable<ReturnType<typeof t.moves.at>>} 刚下了一手 */ (t.moves.at(-1)).captured.length;
    return capt ? `${cellName(s)} 能下：下下去能提掉对方的子。` : `${cellName(s)} 能下：下下去还有气。`;
  }
  if (p.rule === "eyes" && extra.length) {
    const s = extra[0];
    const st = colorAt(g, s) === EMPTY ? eyeStatus(g, s, COLOR[p.color ?? "x"]) : "none";
    if (st === "false") return `${cellName(s)} 是假眼：斜角被占了，四周的子连不起来。`;
    return `${cellName(s)} 不是眼。`;
  }
  if (extra.length) return `有 ${extra.length} 个点不对。`;
  return `还少 ${lack.length} 个点。`;
}

/** 选择题错了说什么（规则查的那一句）。 */
function choiceWhy(p) {
  const g = gameOf(p);
  if (p.rule === "canPlay") {
    const t = cloneGame(g);
    t.turn = COLOR[p.color ?? p.turn ?? "x"];
    const why = t.whyIllegal(cell(p.at));
    return why
      ? `${ILLEGAL_TEXT[why]}。`
      : t.play(cell(p.at)) && /** @type {NonNullable<ReturnType<typeof t.moves.at>>} 刚下了一手 */ (t.moves.at(-1)).captured.length
        ? "下下去能提掉对方的子，提了就有气了，所以能下。"
        : "下下去还有气，能下。";
  }
  return "不是这个。";
}

// ── 答案（规则算的）─────────────────────────────

/**
 * 正确答案：points → 格子号的集合（one 也是集合，点到其中一个就对）；choice → 第几项（value 对上规则算出来的那个）。
 */
export function answerOf(p) {
  const g = gameOf(p);
  if (p.kind === "points") {
    const area = focusOf(p) ?? [...Array(N * N).keys()];
    if (p.rule === "libs") return groupOf(g, cell(p.of)).libs;
    if (p.rule === "illegal") {
      const col = COLOR[p.color ?? p.turn ?? "x"];
      return area.filter((s) => {
        if (colorAt(g, s) !== EMPTY) return false;
        const t = cloneGame(g);
        t.turn = col;
        return t.whyIllegal(s) === "suicide";
      });
    }
    if (p.rule === "eyes") return area.filter((s) => colorAt(g, s) === EMPTY && eyeStatus(g, s, COLOR[p.color ?? "x"]) === "real");
    return sorted(cells(p.squares));
  }
  if (p.kind === "choice") {
    const v = valueOf(p, g);
    return (p.options ?? []).findIndex((o) => o.value === v);
  }
  return null;
}

/** 选择题的规则算出来的值。 */
export function valueOf(p, g = gameOf(p)) {
  if (p.rule === "canPlay") {
    const t = cloneGame(g);
    t.turn = COLOR[p.color ?? p.turn ?? "x"];
    return t.whyIllegal(cell(p.at)) === null;
  }
  if (p.rule === "eyes") {
    const grp = groupOf(g, cell(p.of));
    const near = new Set(grp.stones.flatMap(around));
    return [...near].filter((s) => colorAt(g, s) === EMPTY && eyeStatus(g, s, grp.color) === "real").length;
  }
  if (p.rule === "alive") return aliveAt(g, cell(p.of));
  if (p.rule === "canKill") {
    const t = cloneGame(g);
    t.turn = COLOR[p.toPlay ?? "o"];
    const r = solveLife(t, { region: cells(p.region), target: cells(p.target), defender: colorAt(g, cell(p.target[0])), toPlay: t.turn });
    return r.status === DEAD;
  }
  const dead = cells(p.dead);
  const s = g.score(dead);
  if (p.rule === "winner") return s.winner === BLACK ? "x" : s.winner === WHITE ? "o" : "draw";
  if (p.rule === "area") {
    // 一方的子 + 地（单官不算）
    const a = s.owner;
    let n = 0;
    for (let i = 0; i < N * N; i++) if (a[i] === COLOR[p.color ?? "x"]) n++;
    return n;
  }
  if (p.rule === "result") return s.margin;
  throw new Error(`${p.id}：不认得的 rule ${p.rule}`);
}

/** 「黑胜 1.5 目（¾ 子）」：result 题的选项字。启蒙先教目（一个点一目），子放在括号里（两目算一子，对局结果写的是子）。 */
export const resultText = (margin) => {
  if (margin === 0) return "和棋";
  const zi = marginText(margin).split(" 子")[0];
  return `${margin > 0 ? "黑" : "白"}胜 ${num(Math.abs(margin))} 目（${zi} 子）`;
};

// ── 提示 ─────────────────────────────

/** 第 level 级提示（1 说方向、2 标点 / 标一片、3 演示）。 */
export function hintOf(p, level) {
  const h = p.hints ?? [];
  if (level <= 1) return { text: h[0] ?? "再想想。" };
  if (level === 2) {
    // 数气的题：框出这一块，再圈出它上下左右挨着的每一点（空的、被占的、都圈），你自己挑哪些空着——只圈一口气看不出要找什么
    if (p.kind === "points" && p.rule === "libs" && p.of) {
      const stones = groupOf(gameOf(p), cell(p.of)).stones;
      const near = new Set();
      for (const s of stones) for (const q of around(s)) if (!stones.includes(q)) near.add(q);
      return { mark: sorted([...near]), area: stones, text: "看这一块上下左右挨着的这几点：空着的才是气，被对方占了的不算。" };
    }
    return { mark: cells(h[1]?.mark ?? []), area: cells(h[1]?.area ?? []) };
  }
  return demoOf(p);
}

/** 演示：下子题是一串格子号（她的应也在里面，按顺序）；点的题一个个标；选择题指着那一项。 */
export function demoOf(p) {
  const d = p.hints?.[2]?.demo;
  if (d) return { demo: cells(d) };
  // 数子的题（谁赢、一方多少、赢多少）：她一行行数给你看（countFrames），数完指着那个答案
  if (p.kind === "choice" && (p.rule === "winner" || p.rule === "area" || p.rule === "result")) return { choose: answerOf(p), count: true };
  if (p.kind === "choice") return { choose: answerOf(p) };
  if (p.kind === "points") return { points: answerOf(p) };
  return {};
}

/** 照演示摆出每一帧的局面（页面画、检查用）：回 [{ cells, numbers: [{ s, n }], links?: [{ from, to }] }]（links：数气的题每口气连到哪颗子）。 */
export function demoFrames(p) {
  const d = demoOf(p);
  const g = gameOf(p);
  /** @type {{ cells: Int8Array, numbers: { s: number, n: number }[], links?: { from: number, to: number }[] }[]} */
  const frames = [{ cells: Int8Array.from(g.cells), numbers: [] }];
  if (d.demo) {
    const nums = [];
    d.demo.forEach((c, k) => {
      if (g.whyIllegal(c) !== null) g.turn = 3 - g.turn; // 只练一方的题：她不应，接着轮到你
      g.play(c);
      for (let j = nums.length - 1; j >= 0; j--) if (g.cells[nums[j].s] === EMPTY) nums.splice(j, 1);
      nums.push({ s: c, n: k + 1 });
      frames.push({ cells: Int8Array.from(g.cells), numbers: nums.map((x) => ({ ...x })) });
    });
  } else if (d.points) {
    // 数气的题：每一口气连一笔到挨着它的那颗子（看得出是谁的气）
    const stones = p.rule === "libs" && p.of ? groupOf(g, cell(p.of)).stones : [];
    const linkOf = (s) => {
      const from = around(s).find((q) => stones.includes(q));
      return from === undefined ? null : { from, to: s };
    };
    d.points.forEach((s, k) => {
      const shown = d.points.slice(0, k + 1);
      frames.push({
        cells: frames[0].cells,
        numbers: shown.map((x, j) => ({ s: x, n: j + 1 })),
        links: shown.map(linkOf).filter((x) => x !== null),
      });
    });
  }
  return frames;
}

/** 小数照写，整数不带「.0」。 */
const num = (v) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

/**
 * 数子的演示（第七课 · 数，docs/primer.md §9.5）：先拿掉死子；黑一行一行数（子和它围住的空点，标 1、2、3……，空点铺上黑的小方块），
 * 再数白；白加贴目；最后比一比、说赢几目、几子。回 [{ cells, owner, numbers, say, hold }]：
 * owner 已经数到的地（1 黑、2 白，棋盘画小方块）；numbers 标的数；say 这一帧她说的（没有就不换）；hold 这一帧停多久（毫秒）。
 * 单官（两边都不是的空点）不数。
 */
export function countFrames(p) {
  const g = gameOf(p);
  const dead = cells(p.dead);
  const s = g.score(dead);
  const own = s.owner;
  const base = Int8Array.from(g.cells);
  for (const c of dead) base[c] = EMPTY;
  /** @type {{ cells: Int8Array, owner: Int8Array | null, numbers: { s: number, n: number }[], say: string | null, hold: number }[]} */
  const frames = [{ cells: Int8Array.from(g.cells), owner: null, numbers: [], say: "我数一遍：先黑，后白。", hold: 1400 }];
  if (dead.length) frames.push({ cells: base, owner: null, numbers: [], say: `先拿掉死子 ${dead.map(cellName).join("、")}：那一点算对方的。`, hold: 1800 });
  // 地的小方块：一方数完才铺上（数着的时候数字写在点上，方块会盖住数字）
  const shown = new Int8Array(N * N);
  const counted = { [BLACK]: 0, [WHITE]: 0 };
  for (const color of [BLACK, WHITE]) {
    let k = 0;
    const nums = [];
    const before = Int8Array.from(shown);
    for (let y = 0; y < N; y++) {
      let any = false;
      for (let x = 0; x < N; x++) {
        const i = y * N + x;
        if (own[i] !== color) continue;
        any = true;
        nums.push({ s: i, n: ++k });
        if (!base[i]) shown[i] = color;
      }
      if (any) frames.push({ cells: base, owner: before.some(Boolean) ? before : null, numbers: nums.map((x) => ({ ...x })), say: null, hold: 450 });
    }
    counted[color] = k;
    const last = frames[frames.length - 1];
    last.say = color === BLACK ? `黑：子加它围住的空点，一共 ${k}。一个点算一目。` : `白：一共 ${k}。`;
    last.hold = 2000;
  }
  const komi = s.komi + s.bonus;
  const nb = counted[BLACK];
  const nw = counted[WHITE] + komi;
  const tail = frames[frames.length - 1];
  frames.push({ ...tail, say: `黑先下，占了便宜，所以白再加 ${num(komi)} 目（叫贴目）：${counted[WHITE]} + ${num(komi)} = ${num(nw)}。`, hold: 2400 });
  const m = nb - nw;
  const who = m > 0 ? "黑" : "白";
  const zi = marginText(m).split(" 子")[0];
  frames.push({
    ...tail,
    // 最后：两边的地都铺上，数字收起来
    owner: Int8Array.from(shown),
    numbers: [],
    say: m === 0 ? `黑 ${num(nb)}，白 ${num(nw)}：一样多，和棋。` : `黑 ${num(nb)}，白 ${num(nw)}：${who}多 ${num(Math.abs(m))}，${who}胜 ${num(Math.abs(m))} 目。按子说，两目算一子：${who}胜 ${zi} 子。`,
    hold: 0,
  });
  return frames;
}

/** 数子的题（谁赢、一方多少、赢多少）：题上一直标着数（同 countFrames 数完的样子），你看着数比一比、算贴目。 */
export const isCountChoice = (p) => p.kind === "choice" && (p.rule === "winner" || p.rule === "area" || p.rule === "result");

/**
 * 数子的题棋盘上标的数：死子算对方的（标对方的数），黑的子和地标 1、2、3……（一行一行往下），白的也从 1 标起；单官不标。
 * 回 { cells, numbers, tint }：cells 拿掉死子以后的局面；tint 每个点归谁（1 黑、-1 白，棋盘画淡淡一层底色）。
 */
export function countLabels(p) {
  const g = gameOf(p);
  const dead = cells(p.dead);
  const own = g.score(dead).owner;
  const base = Int8Array.from(g.cells);
  for (const c of dead) base[c] = EMPTY;
  const numbers = [];
  for (const color of [BLACK, WHITE]) {
    let k = 0;
    for (let i = 0; i < N * N; i++) if (own[i] === color) numbers.push({ s: i, n: ++k });
  }
  // 地上淡淡一层底色（黑方墨色、白方米白，同复盘的形势图）：看得出哪片空点是谁的，不盖住数
  const tint = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) tint[i] = own[i] === BLACK ? 1 : own[i] === WHITE ? -1 : 0;
  return { cells: base, numbers, tint };
}

/** 做过的那几下（插件核对用）：{ moves } / { picks } / { choose }。 */
export function replay(p, trace) {
  const z = new Puzzle(p);
  if (p.kind === "move") {
    for (const c of trace.moves ?? []) {
      if (typeof c !== "number") return false;
      const r = z.move(c);
      if (!r.ok) return false;
      if (r.done) return true;
    }
    return false;
  }
  if (p.kind === "choice") return !!z.choose(trace.choose).ok;
  if (p.kind === "points") {
    if (p.one) return !!z.pick(trace.picks?.[0]).ok;
    for (const s of trace.picks ?? []) z.pick(s);
    return !!z.submit().ok;
  }
  return p.kind === "game";
}

/** 一步的走子题：所有做得到的点。 */
export function solutions(p) {
  const g = gameOf(p);
  const out = [];
  const area = focusOf(p) ?? [...Array(N * N).keys()];
  for (const c of area) {
    if (g.whyIllegal(c) !== null) continue;
    const z = new Puzzle(p);
    const r = z.move(c);
    if (r.ok && r.done) out.push(c);
  }
  return out;
}

/** 多手的题：第一手不算错的点（征子题看从哪边叫吃）。 */
export function firstMoves(p) {
  const g = gameOf(p);
  const area = focusOf(p) ?? [...Array(N * N).keys()];
  return area.filter((c) => g.whyIllegal(c) === null && new Puzzle(p).move(c).ok);
}

/** 演示自动摆一遍（写题时用）：每一手挑第一个不算错的点，她照判法应。回格子名的列表。 */
export function autoDemo(p, prefer = []) {
  const z = new Puzzle(p);
  const out = [];
  const area = focusOf(p) ?? [...Array(N * N).keys()];
  for (let k = 0; k < 20 && !z.done; k++) {
    // 先挑一手就做完的（提掉、杀掉），再照 prefer、格子号
    const finishing = area.filter((c) => {
      if (z.game.whyIllegal(c) !== null) return false;
      const t = new Puzzle(p);
      for (const m of z.played) t.move(m);
      return t.move(c).done;
    });
    const order = [...finishing, ...cells(prefer), ...area];
    let moved = false;
    for (const c of order) {
      if (z.game.whyIllegal(c) !== null) continue;
      const save = { game: cloneGame(z.game), played: [...z.played], replies: [...z.replies] };
      const r = z.move(c);
      if (r.ok) {
        out.push(cellName(c));
        if (r.reply !== undefined && r.reply !== PASS) out.push(cellName(r.reply));
        moved = true;
        break;
      }
      z.game = save.game;
      z.played = save.played;
      z.replies = save.replies;
    }
    if (!moved) break;
  }
  return { demo: out, done: z.done };
}

// ── 构建时的检查（docs/primer.md §2.2）─────────────────────────────

/**
 * 查一道题：摆得出来、有题面和三级提示；答案算得出、不空、点都在亮着的那一块里；演示真能做到（她的应和演示里写的一样）；
 * 标的点在答案、演示、题里说的那几块上；「一手」的题做得到的点不多于 max；死活题用 go-life 证；死子、假眼照 verify 证。
 */
export function checkPuzzle(p) {
  const bad = [];
  const say = (t) => bad.push(`${p.id}：${t}`);
  if (p.kind === "game") return bad;
  let g;
  try {
    g = gameOf(p);
  } catch (e) {
    return [`${p.id}：${/** @type {Error} */ (e).message}`];
  }
  if (!p.ask) say("没有题面");
  if (!Array.isArray(p.hints) || p.hints.length < 3 || typeof p.hints[0] !== "string") say("提示要三级（字、标点、演示）");
  const area = focusOf(p);
  let want = null;
  try {
    want = answerOf(p);
  } catch (e) {
    say(/** @type {Error} */ (e).message);
  }
  if (p.kind === "points") {
    if (!want?.length) say("答案是空的");
    if (p.expect !== undefined && want && want.length !== p.expect) say(`答案 ${want.length} 个点，题里写的 ${p.expect} 个`);
    if (area && want) for (const s of want) if (!area.includes(s)) say(`答案 ${cellName(s)} 不在亮着的那一块里`);
    if (p.verify === "dead") {
      // 死子：拿掉以后那一点是对方的地（被对方围着）；不在答案里的子，拿掉它那一块以后那一点不会变成对方的地
      const ownerWithout = (dead) => g.score(dead).owner;
      const own = ownerWithout(want ?? []);
      for (const s of want ?? []) {
        if (colorAt(g, s) === EMPTY) say(`死子 ${cellName(s)} 那里没有子`);
        else if (own[s] !== 3 - colorAt(g, s)) say(`死子 ${cellName(s)} 拿掉以后不是对方的地`);
      }
      for (let s = 0; s < N * N; s++) {
        if (colorAt(g, s) === EMPTY || (want ?? []).includes(s)) continue;
        const grp = groupOf(g, s).stones;
        if (ownerWithout([...(want ?? []), ...grp])[s] === 3 - colorAt(g, s)) say(`${cellName(s)} 也像死子`);
      }
    }
    if (p.verify === "falseEye") {
      // 点的那颗子：它让 eye 变成假眼（拿掉它就是真眼）
      const eye = cell(p.eye);
      const col = COLOR[p.color ?? "x"];
      if (eyeStatus(g, eye, col) !== "false") say(`${p.eye} 不是假眼`);
      for (const s of want ?? []) {
        // 那一点换成自己的子，就是真眼
        const rows = p.board.map((r) => [...r]);
        rows[Math.floor(s / N)][s % N] = p.color ?? "x";
        const g2 = gameOf({ ...p, board: rows.map((r) => r.join("")) });
        if (eyeStatus(g2, eye, col) !== "real") say(`${cellName(s)} 换成自己的子以后 ${p.eye} 还不是真眼`);
      }
    }
  }
  if (p.kind === "choice") {
    if (want === null || want < 0) say("规则算不出的答案不在选项里");
    const vals = (p.options ?? []).map((o) => JSON.stringify(o.value));
    if (new Set(vals).size !== vals.length) say("选项的值有重复");
    if (p.rule === "result")
      for (const o of p.options) if (o.text !== resultText(o.value)) say(`选项「${o.text}」和它的值对不上（应是「${resultText(o.value)}」）`);
  }
  // 标的点：在答案里、演示里、题里说的那块（of、at、goal 里的点）上，或者挨着它们
  const demo = cells(p.hints?.[2]?.demo ?? []);
  const near = new Set([...(Array.isArray(want) ? want : []), ...demo, ...cells(p.of), ...cells(p.at), ...cells(p.eye), ...cells(p.show)]);
  for (const k of ["capture", "target", "escape", "ladder", "moreLibs", "region"]) for (const s of cells(p.goal?.[k] ?? [])) near.add(s);
  for (const s of [...near]) {
    if (colorAt(g, s) !== EMPTY) for (const q of groupOf(g, s).stones) near.add(q);
    else for (const r of around(s)) if (colorAt(g, r) !== EMPTY) for (const q of groupOf(g, r).stones) near.add(q);
  }
  const marks = [...cells(p.hints?.[1]?.mark ?? []), ...cells(p.hints?.[1]?.area ?? [])];
  if (!marks.length && p.kind !== "choice") say("第二级提示没标点");
  for (const s of marks) if (!near.has(s) && !around(s).some((q) => near.has(q))) say(`标的点 ${cellName(s)} 不在答案、演示、题说的那块旁边`);
  if (area) for (const s of marks) if (!area.includes(s)) say(`标的点 ${cellName(s)} 不在亮着的那一块里`);
  if (p.kind === "move") {
    if (!demo.length) say("下子题要演示的着法");
    if (area) for (const s of demo) if (!area.includes(s)) say(`演示的 ${cellName(s)} 不在亮着的那一块里`);
    // 演示真能做到：你的那几手照下，她的应要和演示里写的一样
    const z = new Puzzle(p);
    let ok = false;
    for (let k = 0; k < demo.length; k++) {
      const r = z.move(demo[k]);
      if (!r.ok) {
        say(`演示第 ${k + 1} 手不对：${r.why}`);
        break;
      }
      if (r.done) {
        ok = true;
        if (k !== demo.length - 1) say("演示比要的手数长");
        break;
      }
      if (r.reply !== undefined && r.reply !== PASS) {
        if (demo[k + 1] !== r.reply) {
          say(`演示里她应 ${demo[k + 1] !== undefined ? cellName(demo[k + 1]) : "（没写）"}，她实际挑 ${cellName(r.reply)}`);
          break;
        }
        k++;
      }
    }
    if (!ok && demo.length) say("演示走完了还没做到");
    if (z.steps === 1 || p.goal?.ladder) {
      const sols = p.goal?.ladder ? firstMoves(p) : solutions(p);
      if (!sols.length) say("没有一手做得到");
      if (p.max !== undefined && sols.length > p.max) say(`第一手做得到的点有 ${sols.length} 个（${sols.map(cellName).join(" ")}），题里说最多 ${p.max} 个`);
    }
    if (p.goal?.life) {
      // 死活题：开始的局面（轮到你）go-life 给的结论就是你要的（你先下做得到）
      const r = lifeAfter(p, g);
      if (r.status !== p.goal.life) say(`go-life 说你先下的结论是 ${r.status}，题要 ${p.goal.life}`);
    }
  }
  return bad;
}

/** s 那颗子所在的那一片（同色的子和空点连成的）碰到的只有对方的子：被对方围住了。 */
function enclosedBy(g, s) {
  const col = colorAt(g, s);
  const seen = new Set([s]);
  const stack = [s];
  let touches = false;
  while (stack.length) {
    const q = stack.pop();
    for (const r of around(q)) {
      const c = colorAt(g, r);
      if (c === 3 - col) touches = true;
      else if (!seen.has(r)) {
        seen.add(r);
        stack.push(r);
      }
    }
    if (seen.size > 30) return false; // 一大片：不是被围住的小块
  }
  return touches;
}

/** 整个题库查一遍：每道题 checkPuzzle，加上课和题对得上、id 不重复、结业题都在。 */
export function checkBank() {
  const problems = [];
  const ids = new Set();
  for (const p of PUZZLES) {
    if (ids.has(p.id)) problems.push(`${p.id}：id 重复`);
    ids.add(p.id);
    if (!LESSONS.some((l) => l.id === p.lesson)) problems.push(`${p.id}：没有这一课 ${p.lesson}`);
    try {
      problems.push(...checkPuzzle(p));
    } catch (e) {
      problems.push(`${p.id}：${/** @type {Error} */ (e).message}`);
    }
  }
  for (const l of LESSONS) {
    const ps = PUZZLES.filter((p) => p.lesson === l.id && p.role !== "exam");
    if (ps[0]?.role !== "try" && ps[0]?.kind !== "game") problems.push(`${l.id}：第一道不是试试看`);
    if (ps.at(-1)?.role !== "final") problems.push(`${l.id}：最后一道不是收题`);
    if (ps[0]?.kind !== "game" && !PUZZLES.some((p) => p.lesson === l.id && p.role === "exam")) problems.push(`${l.id}：没有考一道`);
  }
  for (const id of FINAL_EXAM) if (!ids.has(id)) problems.push(`结业题 ${id} 不在题库里`);
  return { problems, count: PUZZLES.length };
}

export { BLACK, WHITE, PASS };
