// 棋种登记的契约（docs/shared-layer-plan.md §3、S6）：拿一个只有 3×3 的假棋种（井字棋），只写规则、引擎、几何、题库，
// 登记进 web/games/，再接上页面的启蒙壳（web/primer/view-shell.js）、对弈页的壳（web/play/）、新局笺那一半（web/kinds.js）和后台的流水线
// （src/game-host.ts 的开局、终局、复盘），走一遍开局 → 下完 → 终局 → 复盘。证明登记加上这几层的钩子够一种新棋用；
// 还要改共用代码才接得上的地方写在最后的 todo 里。
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { GAME, GAMES, KINDS, gameEntry, registerGame, type GameEntry } from "../web/games/index.js";
import { kindOfKey, sheetLine, sheetModes, sheetRows, type Kind } from "../web/kinds.js";
import { createPrimerShell } from "../web/primer/view-shell.js";
import { createPlay } from "../web/play/index.js";
import { createGameHost, type GameAdapter, type GameHostDeps, type ReviewAdapter, type StartAdapter, type StartMsg } from "../src/game-host.js";
import { emptyStats, type GameEnd } from "../src/stats.js";
import type { GameRecord } from "../src/records.js";

// ── 井字棋：规则、引擎、几何、题库（一种新棋要写的就这些） ─────────────────

interface Pos {
  cells: number[];
  turn: 1 | 2;
  moves: number[];
}
const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
const rules = {
  start: (): Pos => ({ cells: Array(9).fill(0), turn: 1, moves: [] }),
  moves: (p: Pos) => p.cells.flatMap((v, i) => (v ? [] : [i])),
  play(p: Pos, i: number): Pos | null {
    if (p.cells[i] || rules.result(p)) return null;
    const cells = [...p.cells];
    cells[i] = p.turn;
    return { cells, turn: p.turn === 1 ? 2 : 1, moves: [...p.moves, i] };
  },
  /** null 没完；winner 0 是和。 */
  result(p: Pos): { winner: 0 | 1 | 2 } | null {
    for (const [a, b, c] of LINES) if (p.cells[a] && p.cells[a] === p.cells[b] && p.cells[a] === p.cells[c]) return { winner: p.cells[a] as 1 | 2 };
    return p.cells.every((v) => v) ? { winner: 0 } : null;
  },
};
/** 能赢就赢，能堵就堵，不然最小的空格。 */
const engine = {
  think(p: Pos): number {
    const free = rules.moves(p);
    const wins = (who: 1 | 2) => free.find((i) => rules.result({ ...p, cells: p.cells.map((v, k) => (k === i ? who : v)) })?.winner === who);
    return wins(p.turn) ?? wins(p.turn === 1 ? 2 : 1) ?? free[0];
  },
};
const NAMES = ["a3", "b3", "c3", "a2", "b2", "c2", "a1", "b1", "c1"];

/** 一课两道「连成三个」：第一道是试试看，第二道讲完再做。 */
const PUZZLES = [
  { id: "line-1", lesson: "line", kind: "move", ask: "下一手连成三个。", cells: [1, 1, 0, 2, 2, 0, 0, 0, 0], answer: 2 },
  { id: "line-2", lesson: "line", kind: "move", ask: "下一手连成三个。", cells: [1, 0, 0, 1, 2, 2, 0, 0, 0], answer: 6 },
];
const bank = {
  LESSONS: [{ id: "line", title: "连成三个" }],
  FINAL_EXAM: ["line-2"],
  examOf: () => PUZZLES[1],
  lessonPuzzles: (id: string) => PUZZLES.filter((q) => q.lesson === id),
  lessonTitle: (k: number) => `第${k + 1}课`,
  puzzleById: (id: string) => PUZZLES.find((q) => q.id === id) ?? null,
};
class Puzzle {
  picked: number[] = [];
  moves: number[] = [];
  constructor(readonly q: (typeof PUZZLES)[number]) {}
  play(i: number) {
    if (i !== this.q.answer) return { ok: false, why: "这样连不成三个" };
    this.moves.push(i);
    return { ok: true };
  }
  reset() {
    this.moves = [];
  }
}
const hintOf = (q: (typeof PUZZLES)[number], level: number) => (level <= 1 ? { text: "看哪一行已经有两个。" } : { text: "看这里。", mark: [q.answer] });
const demoOf = (q: (typeof PUZZLES)[number]) => ({ moves: [q.answer] });

const ttt: GameEntry = {
  id: "tictactoe",
  name: "井字棋",
  char: "井",
  sides: { first: "执×（先下）", second: "执○" },
  unit: "手",
  verb: "下",
  board: { kind: "squares", input: "place", markShape: "dot", size: () => 3, reset: "sweep" },
  practice: "primer",
  extraModes: [],
  sheet: { set: null, guideVariants: null },
  cue: "stone",
  handicap: () => false,
  handicapNote: () => "",
  line: (_prefs, side) => `井字棋 · 3 路 · ${side === "random" ? "先后随机" : side === "first" ? "你执×先下" : "她执×先下"}`,
  playTip: "照选的难度下，不给提示、不拦你。",
  review: { moves: true, retry: false, contest: false, hand: false, analyze: false },
  recordHead: () => "井字棋 · ",
  canExport: false,
  rules,
  engine,
  analysis: {},
  exporter: {},
  primer: { bank, Puzzle, hintOf, demoOf },
  journey: null,
};

// ── 登记 ─────────────────────────────

beforeAll(() => {
  registerGame(ttt);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("棋种登记", () => {
  it("三种棋都登记了，按签的先后", () => {
    expect(GAMES.slice(0, 3).map((g) => g.id)).toEqual(["gomoku", "go", "xiangqi"]);
    for (const g of GAMES.slice(0, 3)) {
      expect(g.name.length).toBeGreaterThan(0);
      expect(["手", "步"]).toContain(g.unit);
      expect(["puzzle", "primer"]).toContain(g.practice);
      expect(typeof g.line).toBe("function");
      // 有启蒙的棋：启蒙壳要的题库、判题都在
      if (g.primer) for (const k of ["LESSONS", "FINAL_EXAM", "examOf", "lessonPuzzles", "lessonTitle", "puzzleById"]) expect(g.primer.bank[k], `${g.id} ${k}`).toBeDefined();
    }
    expect(gameEntry(undefined).id).toBe("gomoku");
  });

  it("同一个 id 不能登记两次", () => {
    expect(() => registerGame(ttt)).toThrow();
  });

  it("新局笺照登记出：玩法、细则那几行、那一行小字、Alt+4", () => {
    expect(KINDS.at(-1)).toBe("tictactoe");
    // kinds.d.ts 的 Kind 只写了三种
    const k = "tictactoe" as Kind;
    expect(GAME.tictactoe).toBe(ttt);
    // 没有游历（journey: null），开了也不出
    expect(sheetModes(k, { journeyOpen: true, jieqi: true })).toEqual(["play", "primer"]);
    expect(sheetRows(k, "play")).toMatchObject({ level: true, side: true, goSet: false, xqHc: false, variants: "all" });
    expect(sheetRows(k, "guide").variants).toBeNull();
    expect(sheetLine(k, { sides: { tictactoe: "first" } })).toBe("井字棋 · 3 路 · 你执×先下");
    expect(kindOfKey({ altKey: true, code: "Digit4" })).toBe("tictactoe");
  });
});

// ── 页面：启蒙壳 ─────────────────────────────

describe("启蒙壳只吃登记里的题库和判题", () => {
  it("开课 → 试试看（错一次、再做对）→ 讲 → 第二题 → 学完", () => {
    vi.useFakeTimers();
    const sent: { type: string; [k: string]: unknown }[] = [];
    const ctx = { canvas: null, listBox: null, send: (d: { type: string }) => sent.push(d), render() {}, prefs: () => ({}), startGame() {}, reduced: () => true };
    const g = ttt.primer!;
    let sh: ReturnType<typeof createPrimerShell>;
    const o = {
      game: ttt.id,
      name: ttt.name,
      view: { flashAt() {}, resize() {}, refreshColors() {}, pointOf: () => ({ x: 0, y: 0 }) },
      bank: g.bank,
      Puzzle: g.Puzzle,
      hintOf: g.hintOf,
      demoOf: g.demoOf,
      finalNote: "都对了。",
      finalTip: "",
      reset() {},
      load() {},
      resetBoard() {},
      onWrong() {},
      trace: (pz: Puzzle) => pz.moves,
      options: () => null,
      multi: () => false,
      boardSide: () => "left",
      choose(s: number) {
        const r = sh.puzzle.play(s);
        if (r.ok) sh.right();
        else sh.wrong(r.why, s);
        return true;
      },
      cellAt: () => null,
      stepCursor: (c: number | null) => c,
      cursorCell: (c: number | null) => c,
      escape: () => false,
      frames: (q: (typeof PUZZLES)[number], d: { moves: number[] }) => [q.cells, q.cells.map((v, k) => (k === d.moves[0] ? 1 : v))],
      draw() {},
      cellOf: (name: string) => NAMES.indexOf(name),
      sqName: (i: number) => NAMES[i],
      solve(q: (typeof PUZZLES)[number], d: { moves: number[] }) {
        o.choose(d.moves[0]);
      },
      snap: () => ({}),
    };
    sh = createPrimerShell(ctx, o);
    const page = sh.expose();
    page.start();
    expect(sent.at(-1)).toEqual({ type: "primer-list", game: "tictactoe" });
    page.openLesson(0);
    expect(sent.at(-1)).toMatchObject({ type: "primer-open", game: "tictactoe", lesson: "line" });
    expect(page.snapshot()).toMatchObject({ mode: "lesson", phase: "try", puzzle: "line-1" });
    // 错一次：第一级提示（只说话，不标点）
    page.test.tap("a1");
    expect(page.snapshot()).toMatchObject({ flash: "a1", marks: [], say: "这样连不成三个。看哪一行已经有两个。" });
    page.test.tap("c3");
    expect(sent.at(-1)).toMatchObject({ type: "primer-step", id: "line-1", own: true, errors: 1, trace: { moves: [2] } });
    // 讲：摆试试看那一题的演示（动效关着，一次摆好）
    page.test.next();
    expect(page.snapshot().phase).toBe("talk");
    page.test.next();
    expect(page.snapshot()).toMatchObject({ phase: "puzzle", puzzle: "line-2" });
    page.test.solveForTest();
    page.test.next();
    expect(sent.at(-1)).toMatchObject({ type: "primer-done", game: "tictactoe", lesson: "line" });
    expect(sent.map((m) => m.type)).toEqual(["primer-list", "primer-open", "primer-step", "primer-step", "primer-done"]);
  });
});

// ── 后台：开局 → 终局 → 复盘 ─────────────────────────────

/** 后台记的井字棋那一局。 */
interface TttLive {
  over: boolean;
  pending: null;
  blunders: number;
  goods: number;
  pos: Pos;
  you: 1 | 2;
  lastSaid?: number;
}

/** 一个只记「碰了宿主的哪一样」的假宿主：够 createGameHost 跑完开局、终局、复盘。 */
function fakeHost() {
  const trace: string[] = [];
  const posts: { type: string; [k: string]: unknown }[] = [];
  const saved = new Map<string, GameRecord>();
  const records = {
    current: null as GameRecord | null,
    load: (id: string) => saved.get(id) ?? null,
    end(result: string) {
      trace.push(`records.end:${result}`);
      if (records.current) records.current.meta.result = result as never;
    },
    saveReview(id: string, r: { summary?: string; point?: [number, string] }) {
      trace.push(`records.saveReview:${r.summary !== undefined ? "sum" : r.point?.[0]}`);
      const rec = saved.get(id)!;
      rec.review ??= { points: {} };
      if (r.summary !== undefined) rec.review.summary = r.summary;
      if (r.point) rec.review.points[String(r.point[0])] = r.point[1];
    },
  };
  const S = { stats: emptyStats(), style: {}, live: null, goLive: null, xqLive: null, viewingLive: false } as Record<string, unknown>;
  let id = 0;
  const deps = {
    cirra: { games: { record: (r: { name: string }) => trace.push(`games.record:${r.name}`) }, diary: { count: () => trace.push("diary.count") } },
    post: (m: { type: string }) => posts.push(m),
    now: () => 1_700_000_000_000,
    rng: () => 0,
    S,
    records,
    talk: { setContext: () => trace.push("talk.setContext"), round: (r: { summary: string }) => trace.push(`talk.round:${r.summary}`) },
    sayLine: (line: string) => (trace.push(`sayLine:${line}`), line),
    speak() {},
    pushContext: () => trace.push("pushContext"),
    aft: { data: { last: null, streak: { who: null, n: 0 } }, save: () => trace.push("aft.save") },
    adapt: {
      levelEnd: () => null,
      shiftEnd: () => null,
      takePin: () => null,
      sendPlan: () => trace.push("sendPlan"),
      noteRun: () => trace.push("noteRun"),
      dropDeep() {},
    },
    plans: {},
    primer: { data: {} },
    savePrimer() {},
    beginRecord(meta: GameRecord["meta"]) {
      const rec: GameRecord = { id: `r${++id}`, v: 1, meta, moves: [], talk: [] };
      records.current = rec;
      saved.set(rec.id, rec);
      trace.push(`beginRecord:${meta.game}`);
    },
    openWith: (line: { id: string }) => trace.push(`openWith:${line.id}`),
    dropSeal: (g: string) => trace.push(`dropSeal:${g}`),
    stopReview() {},
    reviewTalk(req: { kind: string; turn: number; event: string }, _where: unknown, _plain: string, onDone?: (t: string) => void) {
      trace.push(`reviewTalk:${req.turn}:${req.event}`);
      onDone?.("她讲的一句");
    },
    q2: { end: () => ({ event: "" }) },
    q3: { afterGame: () => [] },
    betNow: () => null,
    bondSettle: (g: { game: string }) => (trace.push(`bondSettle:${g.game}`), { counted: true, graduated: false }),
    endWith: (line: { id: string }, _face: unknown, req: { event: string }) => trace.push(`endWith:${line.id}:${req.event}`),
    primerGameEnd: () => "",
    save: () => trace.push("save"),
    sendStats: () => trace.push("sendStats"),
    sendLeft: () => trace.push("sendLeft"),
    writeStyleFile() {},
  };
  return { host: createGameHost(deps as unknown as GameHostDeps), trace, posts, records, S };
}

/** 井字棋的三个后台钩子（开局、终局、复盘）：各棋后台那一半要写的。 */
function adapters(S: Record<string, unknown>, records: { current: GameRecord | null }) {
  const live = () => S.live as TttLive;
  const start: StartAdapter<TttLive> = {
    id: "tictactoe" as never,
    branch: () => null,
    adaptive: () => false,
    live(m) {
      const x: TttLive = { over: false, pending: null, blunders: 0, goods: 0, pos: rules.start(), you: m.herColor === "white" ? 1 : 2 };
      S.live = x;
      return x;
    },
    record: (_x, m) => ({ game: "tictactoe" as never, mode: m.mode, level: m.level, you: m.herColor === "white" ? "black" : "white" }),
    opening: () => ({ line: { id: "start", ask: true }, req: { kind: "opening", filler: false } as never }),
  };
  const end: GameAdapter<TttLive> = {
    id: "tictactoe" as never,
    unit: "手",
    branchValues: (m) => ({ moves: m.moves }),
    tag: (_x, m) => m,
    mode: (_x, m) => m.mode,
    viewMode: () => "play",
    bond: (_x, m) => ({ game: { game: "tictactoe", mode: m.mode, level: m.level, result: m.result, resigned: m.resigned, turns: m.moves, yourMoves: m.yourMoves } as never }),
    lite: (x) => ({ you: x.you === 1 ? "black" : "white", moves: [...x.pos.moves] }) as never,
    handicap: () => false,
    primer: () => false,
    level: () => null,
    pins: () => false,
    finale: (_x, m, o) => ({ result: m.result, resigned: m.resigned, graduated: o.graduated, primer: o.primer }),
    keyPlies: () => [],
    keyWords: () => ({ unit: "手", lean: () => "", move: (k) => NAMES[live().pos.moves[k - 1]] }),
    ending: (x, m) => ({ values: { moves: m.moves }, turn: m.moves, state: x.pos.cells.join(""), head: `一局井字棋完了：${m.result === "you" ? "主人赢" : "她赢"}，一共 ${m.moves} 手` }),
    style: () => "一两句。",
    lowest: () => null,
    recordEnd: () => ({}),
    bests: (_x, m) => (m.result === "you" ? [{ name: "井字棋赢了", value: 1 } as never] : []),
    scores: (x) => x.pos.moves.map(() => null),
    plan: () => false,
    styleNote: () => null,
  };
  type View = { moves: number[] };
  const review: ReviewAdapter<View, { id: string; turn: number; kind: string }, { id: string; turn: number; text: string; kind: string | null }> = {
    view: (r) => (r.meta.game === ("tictactoe" as never) ? { moves: r.moves.map((m) => m.cell) } : null),
    chars: 40,
    say: (v, _r, m) => ({ sum: m.kind === "sum", turn: m.turn, state: "", event: `第 ${m.turn} 手下在 ${NAMES[v.moves[m.turn - 1]]}`, style: "一句。", plain: "这一手连成了三个。" }),
    ask: (_v, _r, m) => ({ turn: m.turn, state: "", event: "", style: "一句。", plain: "嗯。" }),
  };
  return { start, end, review, records };
}

describe("对弈页的壳只吃登记和各棋的钩子", () => {
  it("一盘：每个局面排队算、两头都有了才报这一手、悔棋退回去、快棋的钟、难度和按钮", () => {
    vi.useFakeTimers();
    let pos = rules.start();
    const posAt = (k: number) => pos.moves.slice(0, k).reduce((p, i) => rules.play(p, i)!, rules.start());
    const sent: unknown[] = [];
    const play = createPlay<{ best: number }>(ttt, { render() {}, busy: () => false }, {
      gen: () => 0,
      moves: () => pos.moves.length,
      ended: () => !!rules.result(pos),
      blocked: () => false,
      next: (raws) => {
        for (let j = 0; j <= pos.moves.length; j++) if (!raws[j]) return j;
        return -1;
      },
      analyze: (k, done) => {
        const t = setTimeout(() => done({ best: engine.think(posAt(k)) }), 10);
        return () => clearTimeout(t);
      },
      emit: (k, before, after) => sent.push({ k, before: before.best, after: after?.best ?? null }),
      clockOn: () => !rules.result(pos),
      held: () => false,
      blitzMs: () => 1000,
      timeUp: () => sent.push("超时"),
    });
    const { an } = play;
    const go = (i: number) => {
      pos = rules.play(pos, i)!;
      an.schedule();
      vi.advanceTimersByTime(10);
    };
    an.schedule();
    vi.advanceTimersByTime(10);
    expect(an.raws[0]).toEqual({ best: 0 });
    // 你下中间：两个局面都算完了才报第 1 手
    go(4);
    expect(sent).toEqual([{ k: 1, before: 0, after: 0 }]);
    // 等一个已经算完的局面：马上叫
    let seen = -1;
    an.when(1, (r) => (seen = r.best));
    expect(seen).toBe(0);
    go(0);
    go(1);
    // 悔棋退到 1 手：后面的分析、报过的手不要了，再下一遍会重报
    an.cut(1);
    expect(an.raws.length).toBe(2);
    expect([...an.emitted]).toEqual([1]);
    pos = posAt(1);
    go(0);
    expect(sent.at(-1)).toEqual({ k: 2, before: 0, after: 1 });
    // 下完一局（×连成上面一行）：最后一手「下了以后」是 null；换一手接着用的分析不再报
    pos = [0, 3, 1, 4, 2].reduce((p, i) => rules.play(p, i)!, rules.start());
    an.reset();
    an.carry([{ best: 0 }, { best: 0 }, { best: 1 }, { best: 2 }, { best: 2 }], 4);
    expect([...an.emitted]).toEqual([1, 2, 3, 4]);
    an.emit(5);
    expect(sent.at(-1)).toEqual({ k: 5, before: 2, after: null });

    // 快棋的钟：轮到你走表，走完了叫超时
    pos = rules.start();
    play.syncClock();
    vi.advanceTimersByTime(1000);
    expect(sent.at(-1)).toBe("超时");

    // 难度和梯子：新棋没有梯子，「棋逢对手」先用保底那一级；指点里挑了「棋逢对手」的她用手下留情
    expect(play.levels({ level: "adaptive" }, { mode: "play" })).toEqual({ level: "adaptive", shownLevel: null, guideOwn: false });
    expect(play.levels({ level: "adaptive" }, { mode: "guide" })).toEqual({ level: "easy", shownLevel: "adaptive", guideOwn: false });
    expect(play.levels({ level: "hard" }, { mode: "guide" })).toEqual({ level: "hard", shownLevel: "hard", guideOwn: true });
    expect(play.rungs({ level: "adaptive", mode: "play", guideOwn: false, plan: { rung: "T9" }, fallback: "T1" })).toEqual({ gameRung: "T1", guideRung: null });
    // 退出指点：照新局页挑的那一档；「棋逢对手」照插件推来的那一级（新棋没有梯子用保底）
    expect(play.leaveLevel({ level: "hard" }, { plan: null, fallback: "T1" })).toEqual({ level: "hard", gameRung: null });
    expect(play.leaveLevel({ level: "adaptive" }, { plan: { rung: "T9" }, fallback: "T1" })).toEqual({ level: "adaptive", gameRung: "T1" });
    expect(play.leaveLevel({}, { plan: null, fallback: "T1" })).toEqual({ level: "normal", gameRung: null });
    expect(play.undosLeft({ mode: "play", level: "normal", lockUndo: false, used: 1 })).toBe(2);
    expect(play.undosLeft({ mode: "guide", level: "normal", lockUndo: true, used: 9 })).toBeNull();
    expect(play.levelLine({ guide: true, level: "easy", guideLevel: "hard" })).toBe("对弈 · 不留手 · 指点");

    // 下沿三个按钮：下着、下完
    const btns: string[] = [];
    const setBtn = (_el: unknown, label: string) => void btns.push(label);
    play.renderActs(1, 2, 3, setBtn, { started: true, over: false, primer: false, moves: 3, undosLeft: 2, canUndo: true, guide: false, canHint: false });
    play.renderActs(1, 2, 3, setBtn, { started: true, over: true, primer: false, moves: 3 });
    expect(btns).toEqual(["悔棋（2）", "认负", "求和", "复盘", "", "再来一局"]);
    const calls: string[] = [];
    const f = { takeBack: () => calls.push("悔棋"), hint: () => calls.push("提示"), resign: () => calls.push("认负") };
    expect(play.act(1, { started: true, over: true, primer: false, guide: false }, f)).toBe("review");
    expect(play.act(2, { started: true, over: false, primer: false, guide: true }, f)).toBeNull();
    expect(play.act(3, { started: true, over: false, primer: false, guide: true }, f)).toBe("new");
    expect(calls).toEqual(["提示"]);
    // 存下来再摆回来：认不得的梯子退回保底
    const back = play.thawCommon({ ...play.freezeCommon({ level: "adaptive", gameRung: "T9", undosUsed: 2 }) }, { fallback: "T1" });
    expect(back).toMatchObject({ level: "adaptive", gameRung: "T1", undosUsed: 2, rungMemory: null });
  });
});

describe("后台流水线只吃各棋的钩子", () => {
  it("开局 → 下完 → 终局 → 复盘里讲一手", () => {
    const { host, trace, posts, records, S } = fakeHost();
    const a = adapters(S, records);
    // 开局：页面报 game-start（井字棋：她执○，你先）
    const startMsg = { type: "game-start", game: "tictactoe", level: "normal", mode: "play", herColor: "white", by: "page" } as unknown as StartMsg;
    host.startWith(a.start, startMsg);
    expect(trace).toEqual(["dropSeal:tictactoe", "beginRecord:tictactoe", "pushContext", "openWith:start", "sendLeft"]);
    expect(posts.at(-1)).toEqual({ type: "record-id", id: "r1" });

    // 下完：两边都照引擎下（你第一手 b2），直到有结果；记录跟着记每一手
    const x = S.live as TttLive;
    let p = rules.play(x.pos, 4)!;
    records.current!.moves.push({ cell: 4, by: "you" } as never);
    while (!rules.result(p)) {
      const cell = engine.think(p);
      p = rules.play(p, cell)!;
      records.current!.moves.push({ cell, by: p.turn === x.you ? "her" : "you" } as never);
    }
    x.pos = p;
    const r = rules.result(p)!;
    const result = r.winner === 0 ? "draw" : r.winner === x.you ? "you" : "her";

    // 终局
    trace.length = 0;
    const endMsg = { type: "game-end", game: "tictactoe", level: "normal", mode: "play", result, resigned: false, moves: p.moves.length, yourMoves: Math.ceil(p.moves.length / 2), undos: 0, herColor: "white" } as unknown as GameEnd;
    host.endGameWith(a.end, x, endMsg);
    expect(x.over).toBe(true);
    // 先后照流水线：成绩 → 棋缘 → 连着几盘 → 终局那句 → 情绪延续 → 记录 → 成绩榜 → 小结 → 日记
    expect(trace.map((t) => t.split(":")[0])).toEqual([
      "save",
      "sendStats",
      "pushContext",
      "bondSettle",
      "noteRun",
      "endWith",
      "aft.save",
      "records.end",
      ...(result === "you" ? ["games.record"] : []),
      "talk.round",
      "diary.count",
      "sendLeft",
    ]);
    expect(trace.find((t) => t.startsWith("endWith:"))).toContain(`一局井字棋完了`);

    // 复盘：讲第 1 手，讲过的存进记录，再叫一次不再叫她
    trace.length = 0;
    host.reviewSay(a.review, { id: "r1", turn: 1, kind: "point" });
    expect(trace).toEqual(["reviewTalk:1:第 1 手下在 b2", "records.saveReview:1"]);
    host.reviewSay(a.review, { id: "r1", turn: 1, kind: "point" });
    expect(posts.at(-1)).toMatchObject({ type: "review-her", turn: 1, text: "她讲的一句", cached: true });
    expect(trace).toHaveLength(2);
  });

  // 登记够用以外，加一种棋还要动共用代码的地方（S7、S8 和以后加棋时补）：
  it.todo("后台的棋种是写死的几种：BoardGame、AdaptGame、GameKind、RecordMeta.game 只认三种，protocol.ts 的 isGame 不认的 game-start / game-end 整条丢掉");
  it.todo("成绩（stats.ts 的 tally、summary、endKind）按 game 分支，不认得的棋记进五子棋那一栏、小结写成五子棋");
  it.todo("kinds.js 的 KIND_CHAR、KIND_NAME、SIDE_NAME 是 import 时照表生的，之后 registerGame 的棋不在里面");
  it.todo("页面的一盘（createGomoku / createGo / createXiangqi）用了对弈页的壳（web/play/），但它们本身、复盘页、「确定吗？」小笺、导出还是 main.js 里按棋种的表（PLAY、REVIEW、SLIP、EXPORT），新棋要往表里加");
  it.todo("对弈页的壳只收了分析、快棋的钟、难度和梯子、悔棋次数、下沿按钮、存取共有的那几样；她下一手（herMove）、学你的棋风（likeYou）、开局 / 终局报给插件的那几条还在各棋的 *-play.js 里");
  it.todo("台词（src/*-talk-text.ts）、终局 / 开局 / 复盘的后台适配器还在各 host 里，没进登记的后台那一半");
});
