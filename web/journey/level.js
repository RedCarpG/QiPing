// @ts-check
// 游历的一关怎么下、怎么判（docs/board-games/journey-design.md §4.2）：
//   · 题（puzzle、精英的题）：R1 的题库和求解器（solvers/gomoku.js 的 PuzzleRun），按这一关的规则（卡）重新摆、重新证（§4.3「关卡开始时再证」）；
//     错一次退回题面、她说为什么，错第二次这一关输了（「悔一手」：错的那一次不算）。
//   · 局、守、奇遇、关主（game）：LevelGame——一盘带规则卡的五子棋，按事件记（你下、她下、悔、双子），存的就是这串事件，
//     关了再开照着重放回到同一手；插件拿同一串事件重放一遍核对输赢。
// 不碰 DOM；页面、插件、模拟、单测共用。

import { BLACK, EMPTY, SIZE, WHITE, other } from "../gomoku-rules.js";
import { PuzzleRun, Solver, attackerOf, cellOf, cellsOfPuzzle, mainLineGen } from "../solvers/gomoku.js";
import { BAG_HAND, BAG_SWAPS, GROW_ADD, GROW_RUN, bagFor, rng, shuffleBag } from "./bag.js";
import { herRockCell } from "./her.js";
import { CENTER, GRACE_LIMIT, GRACE_SURVIVE, MIRROR_MOVES, ROCK, ROCK_EVERY, STARS, WALL_ROCKS, baseCells, fiveAt, mirrorOf, nextRock, onRing, rockOrder, whyNot } from "./rules.js";

/** 镜像开局管她前几手（初；精是 MIRROR_FINE，都在 rules.js）。 */
export { MIRROR_MOVES };
/** 先手卡那一颗离天元几格。 */
export const FIRST_DIST = 5;
/** 题里错几次这一关算输。 */
export const PUZZLE_TRIES = 2;
/** 页面里再证一道题的节点上限（R1 是 6000；带卡的规矩逐点算，给宽一点）。 */
export const JOURNEY_NODES = 9000;

// ── 下一盘的关 ─────────────────────────────

/**
 * spec（run.js 的 levelSpec）：{ type, you, limit?（你最多下几手要赢）, survive?（守：你下够几手不输就过）, setup: [[cell, color]], fade?,
 *   herWay?（关主带的路数，stone 每 10 手她挑一格落石；lead 开局她多一颗子） }。
 * rules：rules.js 的 rulesOf。
 */
/** @typedef {import("./level.js").LevelGame} LG */
export class LevelGame {
  constructor(spec, rules) {
    this.spec = spec;
    this.rules = rules;
    this.you = spec.you;
    this.her = other(spec.you);
    this.cells = baseCells(rules);
    this.setup = [];
    for (const [c, color] of spec.setup ?? []) if (this.cells[c] === EMPTY) this.place0(c, color);
    // 开局只摆了她的子（守）：你先应
    this.herFirst = this.setup.length > 0 && this.setup.every(([, c]) => c === this.her);
    // 先手卡：开局盘上多一颗你的子，离天元 FIRST_DIST 格（种子定，不贴着别的子）
    // 磨过（精）：那颗子就在天元；天元有子（守关她摆的）时照「初」的摆
    if (rules.first) {
      const at = rules.firstFine && this.cells[CENTER] === EMPTY ? CENTER : firstStone(this.cells, rules.seed);
      if (at !== null) this.place0(at, this.you);
    }
    // 关主带先声（急性子）：开局她也多一颗子，离天元同样远，和你那颗不在一处
    if (spec.herWay === "lead") {
      const at = firstStone(this.cells, (rules.seed ?? 0) ^ 0x5bd1);
      if (at !== null) this.place0(at, this.her);
    }
    /** 关主带石阵（捉弄）：每 10 手落一块，落点她挑（你手上的落石这一关也照她的：种子定的、你挑的都不算）。 */
    this.herRocks = spec.herWay === "stone";
    /** 每几手落一块：她带石阵照 10 手；你的落石磨过是 8 手。 */
    this.every = this.herRocks ? ROCK_EVERY : (rules.rockEvery ?? ROCK_EVERY);
    /** 她挑好的下一块落在哪（提前一手定下、亮在盘上；到时候那一格已经有子就不落）。 */
    this.herNext = /** @type {number | null} */ (null);
    this.order = rules.rocks ? rockOrder(rules) : null;
    // 成路「宽限」：局的限手多几手、守少守几手（过关条件；她照常下）
    this.limit = spec.limit ? spec.limit + (rules.grace ? GRACE_LIMIT : 0) + (rules.roomyGame || 0) : 0;
    this.survive = spec.survive ? Math.max(1, spec.survive - (rules.grace ? GRACE_SURVIVE : 0)) : 0;
    /**
     * 棋袋（spec.bag）：这一盘的袋子——你的袋子，不够这一盘限的手数就拿素子补齐。有袋子的一盘不再数限手，
     * 手上和袋里都空了还没连成才输。没有袋子（旧一趟）是 null，下面带 bag 的都不走。
     */
    this.bag0 = Array.isArray(spec.bag) ? bagFor(spec.bag, this.limit) : null;
    if (this.bag0) this.limit = 0;
    /** @type {LG["placed"]} */ this.placed;
    /** @type {LG["seq"]} */ this.seq;
    /** @type {LG["rocks"]} */ this.rocks;
    /** @type {LG["pend"]} */ this.pend;
    /** @type {number} */ this.edgeLeft;
    /** @type {number} */ this.yourMoves;
    /** @type {number} */ this.herMoves;
    /** @type {number} */ this.doubling;
    /** @type {number[] | null} */ this.line;
    /** @type {string[]} */ this.pile;
    /** @type {string[]} */ this.hand;
    /** @type {number[]} */ this.taken;
    /** @type {number} */ this.grew;
    /** @type {number} */ this.swapLeft;
    /** @type {number} */ this.sel;
    this.reset();
  }

  place0(c, color) {
    this.cells[c] = color;
    this.setup.push([c, color]);
  }

  /** 回到这一关开头（再来一次）。 */
  reset() {
    this.cells = baseCells(this.rules);
    for (const [c, color] of this.setup) this.cells[c] = color;
    /** 开局你自己摆上的子（蓄势）：[格子, 颜色]。 */
    this.placed = [];
    /** 下过的（不含开局摆的）：[格子, 颜色, 你的第几手（她的记 0）]。 */
    this.seq = [];
    /**
     * 事件：["y", 格] 你下 · ["h", 格] 她下 · ["u"] 悔一手 · ["d"] 这一手下两颗 · ["f"] 用了预判 ·
     * ["p", 格] 摆一颗（开局蓄势的子、石墙的石头，落石磨过以后你挑的落点）· ["t", 格] 投石 · ["e"] 先机（头一手连下两颗）。存档、核对都用它。
     */
    this.log = [];
    this.rocks = [];
    /** 破子拿掉的她的子（格子）。 */
    this.taken = [];
    // 关主带石阵（捉弄，第 4 步）：她那一路是成了路的——开局她先摆石墙（WALL_ROCKS 块，落点她挑，定的；重放照样）
    if (this.herRocks)
      for (let k = 0; k < WALL_ROCKS; k++) {
        const c = herRockCell(this.cells, this.you, this.rules);
        if (c === null) break;
        this.cells[c] = ROCK;
        this.rocks.push({ at: 0, cell: c, by: "herWall" });
      }
    /** 等你摆的（要先摆完才能接着下）：{ kind: "stone" | "rock", from: "charge" | "wall" | "rocks" }。开局先摆蓄势的子，再摆石墙的石头。 */
    this.pend = [];
    for (let k = 0; k < (this.rules.charge ?? 0); k++) this.pend.push({ kind: "stone", from: "charge" });
    for (let k = 0; k < (this.rules.wall ?? 0); k++) this.pend.push({ kind: "rock", from: "wall" });
    this.skipPend();
    this.tossLeft = this.rules.toss ?? 0;
    /** 这一手刚投的石头（借石不借它，下完这一手就清掉）。 */
    this.fresh = null;
    this.edgeLeft = this.rules.edge ? 1 : 0;
    /** 这一手的两颗要不要隔开（先机一定要；双子磨过就不用）。 */
    this.apart = false;
    // 谁先：写了的照写；开局只摆了她的子（守）是你先；别的黑先
    this.turn = this.spec.turn ?? (this.herFirst ? this.you : BLACK);
    this.yourMoves = 0;
    this.herMoves = 0;
    this.over = false;
    this.result = null;
    this.why = "";
    this.line = null;
    this.doubleLeft = this.rules.double;
    this.doubling = 0;
    this.undoLeft = this.rules.undo;
    this.usedUndo = false;
    this.foreseeLeft = this.rules.foresee;
    // 棋袋：洗好（种子定）、抽满手。pile 的末尾是下一颗要抽的
    this.bagRng = this.bag0 ? rng(((this.rules.seed ?? 0) ^ 0x2f6b) >>> 0) : null;
    this.pile = this.bag0 ? shuffleBag(this.bag0.slice(), /** @type {() => number} */ (this.bagRng)) : [];
    this.hand = [];
    this.grew = 0;
    /** 手上挑的是第几颗（下完一手回到 0）。 */
    this.sel = 0;
    this.swapLeft = this.bag0 ? BAG_SWAPS : 0;
    /** 这一手下的是哪种子（两颗的那一手记第一颗的），落在哪一格。 */
    this.cur = /** @type {string | null} */ (null);
    this.curAt = -1;
    /** 两颗的那一手，第一颗落在哪一格（不在下第二颗时是 null）。 */
    this.firstAt = /** @type {number | null} */ (null);
    this.drawUp();
  }

  /** 手上补到 BAG_HAND 颗（袋里没了就补不满）。 */
  drawUp() {
    while (this.bag0 && this.hand.length < BAG_HAND && this.pile.length) this.hand.push(/** @type {string} */ (this.pile.pop()));
    if (this.sel >= this.hand.length) this.sel = 0;
  }

  /** 还剩几颗（手上 + 袋里）。 */
  get stonesLeft() {
    return this.hand.length + this.pile.length;
  }

  /** 棋袋：挑手上第几颗来下这一手（不挑就是第一颗）。 */
  pick(k) {
    if (!this.bag0 || !this.yourTurn || this.placing || this.doubling === 1) return false;
    if (!Number.isInteger(k) || k < 0 || k >= this.hand.length) return false;
    this.sel = k;
    // 连着改主意只记最后一次
    if (this.log.at(-1)?.[0] === "k") this.log.pop();
    this.log.push(["k", k]);
    return true;
  }

  /** 棋袋：换一手——手上的放回袋里、洗过、重抽（一盘 BAG_SWAPS 次；袋里空了没得换）。 */
  swap() {
    if (!this.bag0 || !this.yourTurn || this.placing || this.doubling || this.swapLeft <= 0 || !this.pile.length) return false;
    this.swapLeft--;
    this.pile.push(...this.hand);
    this.hand = [];
    shuffleBag(this.pile, /** @type {() => number} */ (this.bagRng));
    this.sel = 0;
    this.drawUp();
    if (this.log.at(-1)?.[0] === "k") this.log.pop();
    this.log.push(["w"]);
    return true;
  }

  /** 这一格旁边（八个方向）她的子。 */
  hersBeside(i) {
    const x0 = i % SIZE;
    const y0 = (i - x0) / SIZE;
    const out = [];
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const x = x0 + dx;
        const y = y0 + dy;
        if ((dx || dy) && x >= 0 && y >= 0 && x < SIZE && y < SIZE && this.cells[y * SIZE + x] === this.her) out.push(y * SIZE + x);
      }
    return out;
  }

  /** 磐石：这一手落下的是石头（算你下了一手）。 */
  playRock(i) {
    if (this.cells[i] !== EMPTY) return { ok: false, why: "石头要放在空格上" };
    this.spend();
    this.cells[i] = ROCK;
    this.rocks.push({ at: this.seq.length, cell: i, by: "bag" });
    this.log.push(["y", i]);
    this.yourMoves++;
    this.turn = this.her;
    if (this.survive && this.yourMoves >= this.survive) return this.end("win", `守住了 ${this.survive} 手`);
    if (!this.stonesLeft && !this.survive) return this.end("lose", "袋子空了，没连成");
    if (this.full()) return this.end(this.survive ? "win" : "lose", "下满了");
    return { ok: true };
  }

  /** 手上挑的那一颗用掉，再补一颗。 */
  spend() {
    this.hand.splice(this.sel, 1);
    this.sel = 0;
    this.drawUp();
  }

  /** 预判（每关一次）：记一个事件（关了再开也算用过了）。 */
  useForesee() {
    if (this.foreseeLeft <= 0 || this.over) return false;
    this.foreseeLeft--;
    this.log.push(["f"]);
    return true;
  }

  get yourTurn() {
    return !this.over && this.turn === this.you;
  }

  /** 现在等你摆的那一样（没有回 null）。 */
  get placing() {
    return this.over ? null : (this.pend[0] ?? null);
  }

  /** 这一样能摆在哪些格（蓄势的子：空着的星位；石头：哪个空格都行）。 */
  placeable(p = this.placing) {
    if (!p) return [];
    if (p.kind === "stone") return STARS.filter((i) => this.cells[i] === EMPTY);
    // 破子、化子：刚落的那一颗旁边她的子
    if (p.kind === "take" || p.kind === "petrify") return this.hersBeside(p.at);
    const out = [];
    for (let i = 0; i < this.cells.length; i++) if (this.cells[i] === EMPTY) out.push(i);
    return out;
  }

  /** 摆不了的（星位都占了、盘满了）跳过去。 */
  skipPend() {
    while (this.pend.length && !this.placeable(this.pend[0]).length) this.pend.shift();
  }

  /** 摆一颗（开局的子、石头，你挑的落石）：回 { ok, why? }。 */
  place(i) {
    const p = this.placing;
    if (!p) return { ok: false, why: "现在没有要摆的" };
    if (!this.placeable(p).includes(i)) return { ok: false, why: p.kind === "stone" ? "蓄势的子摆在空着的星位上" : p.kind === "take" || p.kind === "petrify" ? "点刚落的那一颗旁边她的子" : "石头要放在空格上" };
    if (p.kind === "stone") {
      this.cells[i] = this.you;
      this.placed.push([i, this.you]);
    } else if (p.kind === "take") {
      this.cells[i] = EMPTY;
      this.taken.push(i);
    } else if (p.kind === "petrify") {
      this.cells[i] = ROCK;
      this.rocks.push({ at: this.seq.length, cell: i, by: "turn" });
    } else {
      this.cells[i] = ROCK;
      this.rocks.push({ at: this.seq.length, cell: i, by: p.from });
    }
    this.pend.shift();
    this.skipPend();
    this.log.push(["p", i]);
    return { ok: true };
  }

  /** 投石（每关一次，磨过两次）：落子之前先放一块石头，再照常下这一手。 */
  toss(i) {
    if (!this.yourTurn || this.placing || this.tossLeft <= 0 || this.doubling === 1) return { ok: false, why: "现在不能投石" };
    if (this.cells[i] !== EMPTY) return { ok: false, why: "石头要放在空格上" };
    this.tossLeft--;
    this.cells[i] = ROCK;
    this.rocks.push({ at: this.seq.length, cell: i, by: "toss" });
    this.log.push(["t", i]);
    // 带着借石：这一手刚投的石头这一手还不能借（不然投石 + 借石一手就把三连成五）；她下过一手以后照常能借
    this.fresh = i;
    return { ok: true };
  }

  /** 先机（成路）：你的头一手连下两颗，两颗要隔开。 */
  startEdge() {
    if (!this.yourTurn || this.edgeLeft <= 0 || this.yourMoves > 0 || this.doubling) return false;
    this.edgeLeft--;
    this.doubling = 2;
    this.apart = true;
    this.log.push(["e"]);
    return true;
  }

  /** 这一点你能不能下（null 能）。 */
  whyNot(i, color = this.you) {
    return whyNot(this.cells, i, color, this.rules);
  }

  /** 镜像开局：她这一手必须下在哪（null 随她）。 */
  mirrorWant() {
    if (!this.rules.mirror || this.herMoves >= (this.rules.mirrorMoves ?? MIRROR_MOVES)) return null;
    const yours = this.seq.filter(([, c]) => c === this.you).map(([i]) => i);
    const k = this.herMoves;
    if (yours.length <= k) return null;
    const m = mirrorOf(yours[k]);
    return this.whyNot(m, this.her) ? null : m;
  }

  /** 下一块石头：{ at: 第几手以后落, cell }（没开落石回 null）。 */
  nextRock() {
    if (!this.order && !this.herRocks) return null;
    const at = (Math.floor(this.seq.length / this.every) + 1) * this.every;
    if (this.herRocks) return { at, cell: this.herNext, her: true };
    // 磨过：落点你挑，到时候再指
    return this.rules.rocksPick ? { at, cell: null, pick: true } : { at, cell: nextRock(this.cells, /** @type {number[]} 上面没开落石、关主带石阵的都回了，这里一定有 */ (this.order)) };
  }

  /** 双子：这一手下两颗（每关一次）。 */
  startDouble() {
    if (!this.yourTurn || this.doubleLeft <= 0 || this.doubling) return false;
    // 头一手有先机时，先机先用（双子留着）
    if (this.edgeLeft > 0 && this.yourMoves === 0) return false;
    this.doubleLeft--;
    this.doubling = 2;
    this.apart = !this.rules.doubleFree;
    this.log.push(["d"]);
    return true;
  }

  put(i, color) {
    this.cells[i] = color;
    this.seq.push([i, color, color === this.you ? this.yourMoves + 1 : 0]);
    if (this.herRocks && this.seq.length % this.every === this.every - 1) {
      // 她挑：你最想下的那一点（定的，重放、核对一样）。提前一手定下、亮出来，下一手落定以后才落
      this.herNext = herRockCell(this.cells, this.you, this.rules);
    } else if (this.herRocks && this.seq.length % this.every === 0) {
      // 那一格这一手已经有子了（你自己占了，或者她下在那）就不落
      const r = this.herNext;
      this.herNext = null;
      if (r !== null && !this.cells[r]) {
        this.cells[r] = ROCK;
        this.rocks.push({ at: this.seq.length, cell: r, by: "her" });
      }
    } else if (this.order && this.seq.length % this.every === 0) {
      const r = this.rules.rocksPick ? null : nextRock(this.cells, this.order);
      if (this.rules.rocksPick) {
        this.pend.push({ kind: "rock", from: "rocks" });
        this.skipPend();
      }
      if (r !== null) {
        this.cells[r] = ROCK;
        this.rocks.push({ at: this.seq.length, cell: r, by: "rocks" });
      }
    }
  }

  /** 双子、先机的第二颗下不了的空格（和第一颗在同一条线上隔 4 格以内）；不在下第二颗、或者两颗下在哪都行时是空的。 */
  shutCells() {
    if (this.doubling !== 1 || !this.apart) return [];
    const first = /** @type {number} 下第二颗时第一颗已经下了 */ (this.firstAt);
    const out = [];
    for (let i = 0; i < this.cells.length; i++) if (!this.cells[i] && nearOnLine(first, i)) out.push(i);
    return out;
  }

  /** 你下 i：回 { ok, why? }。 */
  play(i) {
    if (!this.yourTurn) return { ok: false, why: "还没轮到你" };
    if (this.placing) return { ok: false, why: this.placing.kind === "stone" ? "先把蓄势的子摆上" : "先把石头放下" };
    // 棋袋：这一手用手上挑的那一颗（两颗的那一手，第二颗是跟的素子，不从手上出）
    const stone = this.bag0 && this.doubling !== 1 ? (this.hand[this.sel] ?? null) : null;
    if (this.bag0 && this.doubling !== 1 && !stone) return { ok: false, why: "手上没有子了" };
    const opening = this.edgeLeft > 0 && this.yourMoves === 0 && !this.doubling;
    if (stone === "rock" && !this.doubling && !opening) return this.playRock(i);
    // 磐石当两颗里的第一颗（双子、先机）：落下的一样是石头，禁手不管它
    const asRock = stone === "rock";
    const why = asRock ? (this.cells[i] === EMPTY ? null : "石头要放在空格上") : this.whyNot(i);
    if (why) return { ok: false, why };
    // 双子、先机的第二颗不能和第一颗在同一条线上隔 4 格以内（不然一手就成了两步棋）
    if (this.doubling === 1 && this.apart && nearOnLine(/** @type {number} 下第二颗时第一颗已经下了 */ (this.firstAt), i)) return { ok: false, why: "这一手的两颗不能在同一条线上隔 4 格以内" };
    if (opening) this.startEdge();
    if (stone) {
      this.spend();
      this.cur = stone;
      this.curAt = i;
      // 双子：再跟一颗素子（头一手有先机时已经是两颗了，不再多跟）
      if (stone === "twin" && !this.doubling) {
        this.doubling = 2;
        this.apart = true;
      }
    }
    if (asRock) {
      this.cells[i] = ROCK;
      this.rocks.push({ at: this.seq.length, cell: i, by: "bag" });
    } else this.put(i, this.you);
    this.log.push(["y", i]);
    if (this.doubling === 2) {
      // 双子的第一颗：还是你下，两颗都落完才判
      this.doubling = 1;
      this.firstAt = i;
      return { ok: true, again: true };
    }

    // 第一颗是磐石时它是石头，不拿它判连五
    const both = this.firstAt !== null && this.cells[this.firstAt] === this.you ? [this.firstAt, i] : [i];
    this.doubling = 0;
    this.firstAt = null;
    this.yourMoves++;
    // 刚投的石头这一手不借：判的时候那一格当挡住
    let view = this.cells;
    if (this.fresh !== null && this.rules.lend) {
      view = Int8Array.from(this.cells);
      view[this.fresh] = -1;
    }
    this.fresh = null;
    for (const c of both) {
      const line = fiveAt(view, c, this.you, this.rules);
      if (line) return this.end("win", "连成五个了", line);
    }
    this.turn = this.her;
    if (this.survive && this.yourMoves >= this.survive) return this.end("win", `守住了 ${this.survive} 手`);
    if (this.limit && this.yourMoves >= this.limit) return this.end("lose", `${this.limit} 手没连成`);
    if (this.bag0) {
      const st = this.cur;
      const at = this.curAt;
      this.cur = null;
      // 养子：这一手连成 GROW_RUN 个以上，袋里添素子（压在袋底，最后才抽到）
      if (st === "grow" && both.some((c) => longestAt(this.cells, c, this.you) >= GROW_RUN)) {
        for (let k = 0; k < GROW_ADD; k++) this.pile.unshift("plain");
        this.grew++;
        this.drawUp();
      }
      if (!this.stonesLeft && !this.survive) return this.end("lose", "袋子空了，没连成");
      // 破子、化子：旁边有她的子就等你点一颗（两颗的那一手看破子、化子自己落的那一格）
      if ((st === "break" || st === "turn") && this.hersBeside(at).length) this.pend.push({ kind: st === "break" ? "take" : "petrify", from: "bag", at });
    }
    if (this.full()) return this.end(this.survive ? "win" : "lose", "下满了");
    return { ok: true };
  }

  /** 她下 i（页面、模拟算出来的）。镜像开局时必须是那一点。 */
  herPlay(i) {
    if (this.over || this.turn !== this.her) return { ok: false, why: "不是她下" };
    if (this.placing) return { ok: false, why: "等你摆完" };
    const want = this.mirrorWant();
    if (want !== null && i !== want) return { ok: false, why: "镜像开局：她得下在对称的那一点" };
    const why = this.whyNot(i, this.her);
    if (why) return { ok: false, why };
    this.put(i, this.her);
    this.log.push(["h", i]);
    this.herMoves++;
    const line = fiveAt(this.cells, i, this.her, this.rules);
    if (line) return this.end("lose", "她连成五个了", line);
    this.turn = this.you;
    if (this.full()) return this.end(this.survive ? "win" : "lose", "下满了");
    return { ok: true };
  }

  full() {
    for (let i = 0; i < this.cells.length; i++) if (this.cells[i] === EMPTY) return false;
    return true;
  }

  /** @param {"win" | "lose"} result @param {string} why @param {number[] | null} [line] */
  end(result, why, line = null) {
    this.over = true;
    this.result = result;
    this.why = why;
    this.line = line;
    return { ok: true, over: true, result, why };
  }

  /** 悔一手（每关一次）：退回你上一手和她应的那一手（落的石头一起退）。 */
  undo() {
    if (this.undoLeft <= 0 || this.over || this.turn !== this.you || this.doubling || this.placing) return false;
    // 照事件重放到那一手之前：一手的事件是 [投石 · 双子 · 先机 · 挑子]* 你下 [你下]，两颗、这一手投的石头一起退
    const log = this.log.slice();
    const pre = (e) => e?.[0] === "t" || e?.[0] === "d" || e?.[0] === "e" || e?.[0] === "k";
    let cut = log.map((e) => e[0]).lastIndexOf("y");
    if (cut < 0) return false;
    // 前一个也是你下（中间可能隔着你挑的一块落石）：两手之间一定有她下，所以这两个是同一手的两颗（双子、先机、对子）
    let first = cut - 1;
    while (log[first]?.[0] === "p") first--;
    if (log[first]?.[0] === "y") cut = first;
    while (pre(log[cut - 1])) cut--;
    const left = this.undoLeft - 1;
    const keep = log.slice(0, cut);
    this.reset();
    for (const e of keep) this.apply(e);
    this.undoLeft = left;
    this.usedUndo = true;
    // 事件照真的先后记：退掉的那几手留在里面，后面跟一个「悔」（重放时一样退回去）
    this.log = [...log, ["u"]];
    // 双子退回来了：还能再用（退回去的那一手不算用过）
    return true;
  }

  /** 照一个事件走（重放用）。回 false：这一步不合规则。 */
  apply(e) {
    if (e[0] === "y") return this.play(e[1]).ok;
    if (e[0] === "h") return this.herPlay(e[1]).ok;
    if (e[0] === "d") return this.startDouble();
    if (e[0] === "u") return this.undo();
    if (e[0] === "f") return this.useForesee();
    if (e[0] === "p") return this.place(e[1]).ok;
    if (e[0] === "t") return this.toss(e[1]).ok;
    if (e[0] === "e") return this.startEdge();
    if (e[0] === "k") return this.pick(e[1]);
    if (e[0] === "w") return this.swap();
    return false;
  }

  /** 你的子里哪些淡掉了（盲点：下过 10 手以后；fade：奇遇的盲下，所有子下过 fade 手以后）。 */
  hidden() {
    const out = new Set();
    const n = this.seq.length;
    // 破子拿掉、化子变成石头的不在盘上了；同一格后来又下了子的，只看最后那一颗
    const last = new Map(this.seq.map(([i], k) => [i, k]));
    this.seq.forEach(([i, c], k) => {
      if (this.cells[i] !== c || last.get(i) !== k) return;
      if (this.rules.blind && c === this.you && n - k > 10) out.add(i);
      if (this.spec.fade && n - k > this.spec.fade) out.add(i);
    });
    return out;
  }
}

/** i 这一格的 color 往四个方向最长连着几个（石头、对方的子都断开）。 */
export function longestAt(cells, i, color) {
  const x0 = i % SIZE;
  const y0 = (i - x0) / SIZE;
  let best = 1;
  for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    let n = 1;
    for (const s of [1, -1]) {
      let x = x0 + dx * s;
      let y = y0 + dy * s;
      while (x >= 0 && y >= 0 && x < SIZE && y < SIZE && cells[y * SIZE + x] === color) {
        n++;
        x += dx * s;
        y += dy * s;
      }
    }
    best = Math.max(best, n);
  }
  return best;
}

/** 两点在同一条线上（横、竖、斜）而且隔 4 格以内。 */
export function nearOnLine(a, b) {
  const ax = a % SIZE;
  const ay = (a - ax) / SIZE;
  const bx = b % SIZE;
  const by = (b - bx) / SIZE;
  const dx = Math.abs(ax - bx);
  const dy = Math.abs(ay - by);
  if (Math.max(dx, dy) > 4) return false;
  return dx === 0 || dy === 0 || dx === dy;
}

/** 先手卡那一颗：离天元正好 4 格（切比雪夫距离）的点里种子挑一个，旁边 1 格没有子。 */
export function firstStone(cells, seed) {
  const ring = [];
  for (let i = 0; i < SIZE * SIZE; i++) {
    const x = i % SIZE;
    const y = (i - x) / SIZE;
    if (Math.max(Math.abs(x - 7), Math.abs(y - 7)) !== FIRST_DIST || cells[i] !== EMPTY) continue;
    let alone = true;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (cells[(y + dy) * SIZE + x + dx]) alone = false;
    if (alone) ring.push(i);
  }
  if (!ring.length) return null;
  let h = (seed ^ 0x51ed) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  return ring[h % ring.length];
}

/** 照事件重放一关（关了再开、插件核对）。回 { game, ok }：ok false 是事件里有一步不合规则（停在那之前）。 */
export function replayLevel(spec, rules, log) {
  const g = new LevelGame(spec, rules);
  if (!Array.isArray(log)) return { game: g, ok: false };
  for (const e of log) {
    if (!Array.isArray(e) || typeof e[0] !== "string") return { game: g, ok: false };
    if (!g.apply(e)) return { game: g, ok: false };
  }
  return { game: g, ok: true };
}

// ── 题 ─────────────────────────────

/** 这道题在小盘上摆不摆得下（有子在外圈就不行）。 */
export function fitsSmall(p) {
  const cells = cellsOfPuzzle(p);
  for (let i = 0; i < cells.length; i++) if (cells[i] !== EMPTY && onRing(i)) return false;
  return true;
}

/** 按这一关的规则摆一道题的求解器（小盘外圈是石头、正好五个、禁手按卡）。 */
export function puzzleSolver(p, rules, nodeLimit = JOURNEY_NODES) {
  const cells = cellsOfPuzzle(p);
  if (rules.small) for (let i = 0; i < cells.length; i++) if (onRing(i)) cells[i] = ROCK;
  return new Solver(cells, attackerOf(p), { mode: p.kind === "vct" ? "vct" : "vcf", renju: rules.renju, exact: rules.exact, nodeLimit });
}

/** 这一关的手数（宽裕 + 2）。 */
export const puzzleN = (p, rules) => p.n + (rules.roomy || 0);

/**
 * 带卡再证（§4.3）：在现在的规则下这题还有没有解（N 手内能赢）——变容易了不管、第一手不唯一也不管（那是卡的好处）。
 * 生成器（页面切片跑）；回 true 有解、false 死题（换一道）；节点超了 run() 回 undefined（也换一道）。
 */
export function* recheckGen(p, solver, rules) {
  if (rules.small && !fitsSmall(p)) return false;
  if (solver.fivePoints(solver.att).length || solver.fivePoints(solver.def).length) return false;
  return yield* solver.win(puzzleN(p, rules));
}

/**
 * 一道题的关：PuzzleRun + 错几次。move(i) 回 PuzzleRun 的结果，再加 { failed?, forgiven? }：
 * 错一次退回题面；错满 PUZZLE_TRIES 次 failed；卡替你挡掉的那一次不算（forgiven，by 写是哪一样：
 * first 头一手下错不算（先手）· spare 多错一次（双子、浅算）· undo 悔一手）。
 */
export class PuzzleLevel {
  constructor(p, rules, solver = puzzleSolver(p, rules)) {
    this.p = p;
    this.rules = rules;
    this.solver = solver;
    this.run = new PuzzleRun({ ...p, n: puzzleN(p, rules) }, { solver });
    this.errors = 0;
    this.undoLeft = rules.undo;
    this.spareLeft = rules.spare || 0;
    this.firstFree = !!rules.firstFree;
    this.usedUndo = false;
    this.foreseeLeft = rules.foresee;
    this.over = false;
    this.result = null;
    /** 事件：["y", 格] 你下（对的）· ["x", 格] 错的那一手 · ["r"] 退回题面 · ["u"] 悔一手（错的这一次不算，也退回题面）。 */
    this.log = [];
  }

  get you() {
    return this.solver.att;
  }

  move(i) {
    if (this.over) return { ok: false, why: "" };
    const r = this.run.move(i);
    if (r.ok) {
      this.log.push(["y", i]);
      if (r.done) {
        this.over = true;
        this.result = "win";
      }
      return r;
    }
    if (r.illegal) return r;
    // 头一手：从题面起还没下对过一手
    const first = this.log.length === 0 || this.log.at(-1)[0] !== "y";
    this.log.push(["x", i]);
    const by = this.firstFree && first ? "first" : this.spareLeft > 0 ? "spare" : this.undoLeft > 0 ? "undo" : null;
    if (by) {
      if (by === "first") this.firstFree = false;
      else if (by === "spare") this.spareLeft--;
      else {
        this.undoLeft--;
        this.usedUndo = true;
      }
      this.run.reset();
      this.log.push(["u"]);
      return { ...r, forgiven: true, by };
    }
    this.errors++;
    this.run.reset();
    this.log.push(["r"]);
    if (this.errors >= PUZZLE_TRIES) {
      this.over = true;
      this.result = "lose";
      return { ...r, failed: true };
    }
    return r;
  }

  useForesee() {
    if (this.foreseeLeft <= 0 || this.over) return false;
    this.foreseeLeft--;
    this.log.push(["f"]);
    return true;
  }

  /** 这一次（退回题面以后）你下了的那几手。 */
  get yours() {
    return this.run.yours.slice();
  }
}

/**
 * 解局（cards.js）：从这道题现在的盘面往下的正解——你、她最顽强的应、你……（solvers/gomoku.js 的主线，和页面里她怎么应同一个挑法），
 * 标到你的第 steps 手为止（她最后那一应不标）。回复盘「该下的」那种格式 [{ s 格, n 第几手（从 1 起）, color 谁的 }]；算不清（节点超了）回 null。
 * 算的时候给求解器另放 20 万个节点（用完放回原来的上限），盘面算完原样放回。
 */
export function revealLine(lv, steps) {
  const s = lv.solver;
  const keep = s.nodeLimit;
  s.nodeLimit = s.nodes + 200_000;
  let line;
  try {
    line = s.run(mainLineGen(s, lv.run.left));
  } finally {
    s.nodeLimit = keep;
  }
  if (!line) return null;
  const out = [];
  let mine = 0;
  for (let k = 0; k < line.length; k++) {
    const att = k % 2 === 0;
    if (att && mine >= steps) break;
    if (att) mine++;
    out.push({ s: line[k], n: k + 1, color: att ? s.att : s.def });
  }
  while (out.length && /** @type {(typeof out)[number]} */ (out.at(-1)).color !== s.att) out.pop();
  return out;
}

/** 照存的事件把一道题摆回去（关了再开）。 */
export function replayPuzzle(p, rules, log, solver) {
  const lv = new PuzzleLevel(p, rules, solver);
  for (const e of log ?? []) {
    if (!Array.isArray(e)) break;
    if (e[0] === "y" || e[0] === "x") lv.move(e[1]);
    if (e[0] === "f") lv.useForesee();
  }
  return lv;
}

export { BLACK, WHITE, SIZE, cellOf };
