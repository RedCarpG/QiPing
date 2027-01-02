// @ts-check
// 启蒙的一课怎么往下走（docs/primer.md §2.1、§2.3）：试试看 → 她讲 → 小题 → 收题 → 课末；错几次给哪一级提示；
// 考一道、整套结业题（只给一次机会）。不碰 DOM、不管哪种棋：一道题的判法交给 makePuzzle 造出来的那个（象棋是 primer-xq.js 的 Puzzle）。

/** 一道题在这一课里的记录：错了几次、提示到了第几级（2 标点、3 演示）、做完没有、自己做对没有。 */
export function freshRecord(id) {
  return { id, errors: 0, level: 0, demo: false, done: false, own: false, trace: null };
}

/**
 * 错第 n 次给第几级（§2.3）：1 说方向 + 为什么不对；2 标点；3 演示（再让你下一遍）；演示以后还错就再演示。
 */
export const levelForErrors = (n) => Math.min(3, n);

export class LessonRun {
  /**
   * @param {{ lesson: string, puzzles: any[], mode?: "lesson" | "exam", start?: number, intro?: boolean }} o
   * intro：试试看之前先演示一遍（第一课：什么都没见过，没法先试）；讲过了，试试看以后直接做题。
   * mode：lesson 一课（试试看 → 讲 → 题）；exam 考一道、整套结业题（每道一次机会，不讲、不给提示）。
   */
  constructor({ lesson, puzzles, mode = "lesson", start = 0, intro = false }) {
    this.lesson = lesson;
    this.puzzles = puzzles;
    this.mode = mode;
    this.records = puzzles.map((p) => freshRecord(p.id));
    this.index = Math.max(0, Math.min(start, puzzles.length - 1));
    // 从中间接着学（关了小窗再开）：前面的当作做过了，不再讲
    for (let k = 0; k < this.index; k++) this.records[k].done = true;
    this.phase = mode === "exam" || start > 0 ? "puzzle" : intro ? "intro" : "try";
    this.intro = this.phase === "intro";
    /** 试试看一次就做对（她讲得更短）。 */
    this.tryRight = false;
    /** 这一课第 3 次错已经叫过一次模型了。 */
    this.stuckSaid = false;
  }

  get puzzle() {
    return this.puzzles[this.index] ?? null;
  }

  get record() {
    return this.records[this.index] ?? null;
  }

  /** 这一题错了一次：回这次给第几级提示；考试里错了就算这一题没过。 */
  wrong() {
    const r = this.record;
    r.errors++;
    if (this.mode === "exam") {
      r.done = true;
      r.own = false;
      return 0;
    }
    r.level = Math.max(r.level, levelForErrors(r.errors));
    if (r.level >= 3) r.demo = true;
    return r.level;
  }

  /** 第三次错：要不要叫一次模型说句宽心的（一课最多一次）。 */
  stuckNow() {
    if (this.mode === "exam" || this.stuckSaid || this.record.errors !== 3) return false;
    this.stuckSaid = true;
    return true;
  }

  /** 点了「提示」：直接到下一级。 */
  hint() {
    const r = this.record;
    if (this.mode === "exam" || r.done) return r.level;
    r.level = Math.min(3, r.level + 1);
    if (r.level >= 3) r.demo = true;
    return r.level;
  }

  /** 做对了：自己做对 = 没看过标点和演示（错了几次、看过第一级的字都还算自己的）。 */
  solved(trace) {
    const r = this.record;
    r.done = true;
    r.trace = trace;
    r.own = this.mode === "exam" ? r.errors === 0 : r.level < 2;
    if (this.phase === "try" && r.errors === 0 && r.level === 0) this.tryRight = true;
    return r;
  }

  /** 跳过这一题（算看过演示，不算自己做对）。 */
  skip() {
    const r = this.record;
    r.done = true;
    r.demo = true;
    r.own = false;
    r.level = 3;
  }

  /** 往下：（先演示 →）试试看 → 讲 → 第二题 …… → 课末（done）。 */
  next() {
    if (this.phase === "intro") {
      this.phase = "try";
      return this.phase;
    }
    if (this.phase === "try" && !this.intro) {
      this.phase = "talk";
      return this.phase;
    }
    if (this.phase === "talk") {
      this.phase = "puzzle";
      this.index = 1;
      return this.phase;
    }
    if (this.index + 1 < this.puzzles.length) {
      this.index++;
      this.phase = "puzzle";
      return this.phase;
    }
    this.phase = "done";
    return this.phase;
  }

  /** 这一题是不是这一课最后一道（收题）。 */
  get last() {
    return this.index === this.puzzles.length - 1;
  }

  /** 小圆点：每道题一个（own 实心、demo 空心带点、done 但不是自己做对的空心、没做的淡圈）。 */
  dots() {
    return this.records.map((r, k) => ({ state: r.own ? "own" : r.done && r.demo ? "demo" : r.done ? "done" : "todo", current: k === this.index && this.phase !== "done" }));
  }

  /** 这一课的事实（给插件拼给模型的那几行、记「难关」）。 */
  summary() {
    return this.records.map((r, k) => ({ id: r.id, kind: this.puzzles[k].kind, errors: r.errors, demo: r.demo, own: r.own, done: r.done }));
  }

  /**
   * 难关（docs/primer.md §6.1）：一道题看过演示，同一课后面一道同一种的题第一次就做对。回那一对的 id，没有回 null。
   */
  hardWon() {
    return hardWonOf(this.summary());
  }
}

/** 一课的记录里有没有「难关」：看过演示的那道之后，同一种（kind）的题一次就对。 */
export function hardWonOf(rows) {
  for (let a = 0; a < rows.length; a++) {
    if (!rows[a].demo) continue;
    for (let b = a + 1; b < rows.length; b++) if (rows[b].kind === rows[a].kind && rows[b].own && rows[b].errors === 0) return { seen: rows[a].id, own: rows[b].id };
  }
  return null;
}
