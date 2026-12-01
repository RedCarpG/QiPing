// 象棋启蒙（docs/primer.md §4、§9）：课表、一课里的题、错了逐级帮、考一道、整套结业题。main.js 把它当成「下象棋时那一套」的另一种
// （和 createXiangqi 回的那几个函数一样：棋盘、上沿、键盘、点击），侧边栏多一页「启蒙」（renderPage）。
// 判题全在 primer-xq.js（规则、引擎），一课怎么往下走在 primer.js；这里只管画和输入，做完一道把你做的那几下报给插件，插件照同一套判法再核一次。
// 第十课那一盘指点局交给 main.js（ctx.startGame），下完插件记这一课学过。
// 不做闲置动画：题摆好就不动；演示一手 0.5 秒，减少动态效果时一次摆好、标手数。

import { createXiangqiBoardView } from "./xiangqi-board-view.js";
import { lessonSeals } from "./primer-seals.js";
import { FINAL_EXAM, LESSONS, examOf, lessonPuzzles, lessonTitle, puzzleById } from "./primer-xq-bank.js";
import { Puzzle, demoOf, fenOf, hintOf, options, sqName } from "./primer-xq.js";
import { LessonRun } from "./primer.js";
import { nextStepNode, stepKey } from "./next-step.js";
import { BLACK, Game, RED, colorOf, fromOf, moveOf, toOf } from "./xiangqi-rules.js";

const DEMO_MS = 500;
const STATE_TEXT = { done: "学过", skipped: "考过了，没学", learning: "正在学", todo: "还没学" };
const DOT_TEXT = { own: "自己做对", demo: "看过演示", done: "做完了", todo: "还没做" };

/**
 * @param {{ canvas: HTMLCanvasElement, listBox: HTMLElement, send(d: unknown): void, render(): void, prefs(): Record<string, unknown>,
 *   startGame(): void, reduced(): boolean }} ctx
 */
export function createXqPrimer(ctx) {
  const view = createXiangqiBoardView(ctx.canvas);
  /** 插件给的进度（primer.json 的象棋那一份，src/primer.ts 的 primerView）。 */
  let data = { lessons: {}, current: null, suggest: [], doneAt: null, examPassed: false };
  let mode = "list"; // list · lesson · exam
  let sel = 0; // 课表里选着的那一行
  let run = null; // LessonRun
  let examScope = null; // 考一道：课的 id；整套：all
  let puzzle = null; // primer-xq.js 的 Puzzle
  let selected = null;
  let cursor = null;
  /** 她的话（写死的那几句：题面以外的提示、为什么不对、对了）。tone：ok · no · hint · plain。 */
  let say = null;
  let heardAt = 0;
  let heard = null;
  let marks = [];
  let showRight = -1; // 选择题演示：指着那一项
  let demo = null; // { frames, k, timer, done }
  let flashAt = null;
  let paused = false;
  let examNote = null; // 考完的那一句（课表上面）
  let frame = 0; // 演示的帧号（棋盘的滑子动效用）

  const send = ctx.send;
  const puzzlesOf = (id) => lessonPuzzles(id);
  const lessonState = (id) => data.lessons?.[id]?.state ?? "todo";
  const curIdx = () => (data.current ? LESSONS.findIndex((l) => l.id === data.current.lesson) : -1);

  function setData(v) {
    if (!v || typeof v !== "object") return;
    data = { lessons: {}, current: null, suggest: [], ...v };
    if (mode === "list" && !run) sel = defaultRow();
    ctx.render();
  }

  /** 课表默认选哪一行：正在学的，没有就第一课没学的。 */
  function defaultRow() {
    const c = curIdx();
    if (c >= 0) return c;
    const k = LESSONS.findIndex((l) => lessonState(l.id) === "todo" || lessonState(l.id) === "learning");
    return k >= 0 ? k : LESSONS.length - 1;
  }

  function sayIt(text, tone = "plain") {
    say = text ? { text, tone, at: Date.now() } : null;
    // 清掉就连插件来的那一句一起清（换了一题，上一题她说的不再挂着）
    if (!text) heard = null;
  }

  // ── 课表、开课、考 ─────────────────────────────

  function start() {
    stopDemo();
    mode = "list";
    run = null;
    puzzle = null;
    selected = cursor = null;
    marks = [];
    sel = defaultRow();
    sayIt(null);
    send({ type: "primer-list", game: "xiangqi" });
    ctx.render();
  }

  /** 开一课（restart：从头学；不然学到哪接着学）。 */
  function openLesson(k, restart = false) {
    const l = LESSONS[k];
    if (!l) return;
    stopDemo();
    const cur = data.current?.lesson === l.id && !restart ? Math.max(0, Math.min(data.current.puzzle ?? 0, puzzlesOf(l.id).length - 1)) : 0;
    run = new LessonRun({ lesson: l.id, puzzles: puzzlesOf(l.id), start: cur });
    mode = "lesson";
    examScope = null;
    examNote = null;
    sel = k;
    send({ type: "primer-open", game: "xiangqi", lesson: l.id, restart: !!restart, puzzle: cur });
    ctx.showPage?.();
    loadPuzzle();
    if (run.phase === "try") sayIt("先试试看，不会也没关系。");
    ctx.render();
  }

  /** 考一道（一课）或者整套结业题（all）。 */
  function openExam(scope) {
    stopDemo();
    const ps = scope === "all" ? FINAL_EXAM.map(puzzleById).filter(Boolean) : [examOf(scope)].filter(Boolean);
    if (!ps.length) return;
    run = new LessonRun({ lesson: scope, puzzles: ps, mode: "exam" });
    mode = "exam";
    examScope = scope;
    examNote = null;
    loadPuzzle();
    sayIt(scope === "all" ? "五道，每道一次机会。" : "一道，做对了这一课就算学过。");
    ctx.showPage?.();
    ctx.render();
  }

  // ── 走子的动效（同对弈那一盘：拿起、划弧、落下，吃子震碎，将军按将军的那颗子播） ──
  // 棋盘那一层看 moves 加一、last、check 才播。她的应手在题里是和你那一步一起走掉的：先摆你那一步（stage），隔一会儿再摆她的。
  /** 局面一共走了几手（只给棋盘看；换题、退回去跳一大截，棋盘就直接摆上不播）。 */
  let seq = 0;
  let lastMv = -1;
  /** 你那一步走完、她还没应时棋盘上那一份：{ pos, last }。 */
  let stage = null;
  let stageT = 0;
  const REPLY_MS = 700;
  /** 这个局面里被将着的那个将 / 帅（没有回 null）。 */
  const checkOf = (pos) => (pos.inCheck(BLACK) ? pos.kings[BLACK] : pos.inCheck(RED) ? pos.kings[RED] : null);
  /** 她的应手不等了，直接摆上（测试、截图用）。 */
  function settleStage() {
    clearTimeout(stageT);
    stage = null;
    seq++;
    lastMv = -1;
  }
  function jumpBoard() {
    clearTimeout(stageT);
    stage = null;
    seq += 10;
    lastMv = -1;
  }

  function loadPuzzle() {
    const p = run?.puzzle;
    jumpBoard();
    selected = null;
    marks = [];
    showRight = -1;
    puzzle = p && p.kind !== "game" ? new Puzzle(p) : null;
    cursor = null;
  }

  function backToList() {
    stopDemo();
    mode = "list";
    run = null;
    puzzle = null;
    marks = [];
    // 回课表：题里她说的那一句（提示、对错）不再挂着；课表上她要说的由插件再给
    sayIt(null);
    sel = defaultRow();
    send({ type: "primer-list", game: "xiangqi" });
    ctx.render();
  }

  // ── 一道题 ─────────────────────────────

  const p = () => run?.puzzle ?? null;
  const exam = () => mode === "exam";
  const inPuzzle = () => (mode === "lesson" || mode === "exam") && run && (run.phase === "try" || run.phase === "puzzle") && !run.record.done;

  /** 你做的那几下（插件按同一套判法重放）。 */
  function traceOf() {
    const q = p();
    if (!puzzle) return {};
    if (q.kind === "move") return { moves: puzzle.played.map((x) => x.move) };
    return { picks: [...puzzle.picked] };
  }

  function right(extra = {}, note) {
    const q = p();
    const rec = run.solved({ ...traceOf(), ...extra });
    marks = [];
    stopDemo();
    send({
      type: "primer-step",
      game: "xiangqi",
      lesson: q.lesson,
      id: q.id,
      own: rec.own,
      demo: rec.demo,
      errors: rec.errors,
      trace: rec.trace,
      ...(exam() ? { exam: examScope } : {}),
      last: run.last,
    });
    if (exam()) {
      sayIt(note ?? "对。", "ok");
      return afterExamPuzzle();
    }
    if (run.phase === "try") sayIt(run.tryRight ? "嗯，你已经会了一半。" : (note ?? "对了。"), "ok");
    else sayIt(note ?? "对。", "ok");
    ctx.render();
  }

  /** 错了：退回去、那一点闪一下、她说方向和为什么；第 2 次标点；第 3 次演示（再让你自己下）。 */
  function wrong(why, at) {
    const q = p();
    if (at !== undefined && at !== null) flash(at);
    const level = run.wrong();
    selected = null;
    if (exam()) {
      sayIt(why ? `不对：${why}` : "不对。", "no");
      send({ type: "primer-step", game: "xiangqi", lesson: q.lesson, id: q.id, own: false, demo: false, errors: 1, trace: null, exam: examScope, failed: true, last: run.last });
      return afterExamPuzzle();
    }
    if (run.stuckNow()) send({ type: "primer-stuck", game: "xiangqi", lesson: run.lesson, id: q.id });
    showLevel(level, why);
  }

  /** 给第 level 级的帮助（错了自动给；点「提示」直接到下一级）。 */
  function showLevel(level, why) {
    const q = p();
    const h1 = hintOf(q, 1).text;
    if (level <= 1) {
      sayIt(why ? `${why}${h1 ? `${/[。？！]$/.test(why) ? "" : "。"}${h1}` : ""}` : h1, "hint");
    } else if (level === 2) {
      marks = hintOf(q, 2).mark ?? [];
      if (q.kind === "choice" || (q.kind === "why" && q.pick === "reason")) sayIt(`${why ? `${why} ` : ""}${h1}`, "hint");
      else sayIt(`${why ? `${why} ` : ""}看这里。`, "hint");
    } else {
      marks = [];
      sayIt(`${why ? `${why} ` : ""}我摆一遍。`, "hint");
      playDemo(demoOf(q), true);
    }
    ctx.render();
  }

  function hint() {
    if (!inPuzzle() || exam() || demo) return;
    const level = run.hint();
    showLevel(level, null);
  }

  function skip() {
    if (!inPuzzle() || exam()) return;
    run.skip();
    stopDemo();
    marks = [];
    send({ type: "primer-step", game: "xiangqi", lesson: p().lesson, id: p().id, own: false, demo: true, errors: run.record.errors, trace: null, skipped: true, last: run.last });
    next();
  }

  function next() {
    if (!run) return;
    if (exam()) return afterExamPuzzle(true);
    if ((run.phase === "try" || run.phase === "puzzle") && !run.record.done) return;
    stopDemo();
    const ph = run.next();
    if (ph === "talk") {
      sayIt(null);
      playExample();
    } else if (ph === "done") {
      finishLesson();
      return;
    } else {
      loadPuzzle();
      sayIt(null);
    }
    ctx.render();
  }

  function finishLesson() {
    // 先清，插件回的课末那一句才留得住
    sayIt(null);
    send({ type: "primer-done", game: "xiangqi", lesson: run.lesson, summary: run.summary() });
    ctx.render();
  }

  function afterExamPuzzle(go = false) {
    // 考一道：答完一道就完；整套：五道一道道来
    if (!go) {
      ctx.render();
      return;
    }
    if (run.index + 1 < run.puzzles.length) {
      run.index++;
      loadPuzzle();
      sayIt(null);
      ctx.render();
      return;
    }
    const results = run.records.map((r) => ({ id: r.id, ok: r.done && r.own, trace: r.trace }));
    sayIt(null);
    send({ type: "primer-exam", game: "xiangqi", scope: examScope, results });
    const allOk = results.every((r) => r.ok);
    examNote =
      examScope === "all"
        ? allOk
          ? "结业题全对。前九课都算学过了，去下第十课那一盘吧。"
          : `结业题错了 ${results.filter((r) => !r.ok).length} 道，那几课标了「建议学一下」。`
        : allOk
          ? `${lessonTitle(LESSONS.findIndex((l) => l.id === examScope))}算学过了（跳过）。`
          : "那这一课还是看看吧。点「接着学」从头学这一课。";
    mode = "list";
    const k = LESSONS.findIndex((l) => l.id === examScope);
    sel = examScope === "all" ? (allOk ? LESSONS.length - 1 : defaultRow()) : k >= 0 ? k : sel;
    run = null;
    puzzle = null;
    ctx.render();
  }

  // ── 演示 ─────────────────────────────

  /**
   * 摆给你看：走子的一手一手摆（半透明、标手数）；点格子的一个个标；选择题指着那一项。
   * hint：是第三级提示（摆完「你来。」，回到题上让你自己下）；不然是她讲的时候摆的例子。
   */
  function playDemo(d, hint) {
    stopDemo();
    const q = p();
    const frames = [];
    if (d.demo) {
      const g = new Game({ fen: puzzle ? puzzle.start : fenOf(q) });
      const ghosts = [];
      frames.push({ cells: Int8Array.from(g.pos.cells), ghosts: [], last: -1 });
      d.demo.forEach((m, k) => {
        // 只练一方的题：她不动，每一步从走完的局面接着红走
        if (g.turn !== colorOf(g.pos.cells[fromOf(m)])) g.pos.side ^= 1;
        g.pos.make(m);
        const at = toOf(m);
        for (let j = ghosts.length - 1; j >= 0; j--) if (ghosts[j].s === at || ghosts[j].s === fromOf(m)) ghosts.splice(j, 1);
        ghosts.push({ s: at, n: k + 1 });
        frames.push({ cells: Int8Array.from(g.pos.cells), ghosts: ghosts.map((x) => ({ ...x })), last: m });
      });
    } else if (d.points) {
      const cells = Int8Array.from(puzzle ? puzzle.cells : new Game({ fen: fenOf(q) }).pos.cells);
      frames.push({ cells, numbers: [] });
      // 点出能走的点：从这颗子到每一点画一条路（马拐过马腿），手数标在点上
      const paths = (k) => (d.from === undefined ? [] : d.points.slice(0, k + 1).map((to) => ({ from: d.from, to })));
      d.points.forEach((s, k) => frames.push({ cells, numbers: d.points.slice(0, k + 1).map((x, j) => ({ s: x, n: j + 1 })), paths: paths(k) }));
    } else if (d.choose !== undefined) {
      showRight = d.choose;
      sayIt(hint ? "是这个。你来选。" : "是这个。", "hint");
      return;
    }
    if (frames.length < 2) return;
    demo = { frames, k: 0, hint, timer: 0, done: false };
    const still = ctx.reduced();
    if (still) {
      demo.k = frames.length - 1;
      demo.done = true;
      if (hint) sayIt("我摆一遍。……你来。", "hint");
      ctx.render();
      return;
    }
    const tick = () => {
      if (!demo) return;
      if (demo.k < demo.frames.length - 1) {
        demo.k++;
        frame++;
        ctx.render();
        demo.timer = setTimeout(tick, DEMO_MS);
      } else {
        demo.done = true;
        demo.timer = 0;
        if (demo.hint) sayIt("我摆一遍。……你来。", "hint");
        ctx.render();
      }
    };
    demo.timer = setTimeout(tick, DEMO_MS);
  }

  function stopDemo() {
    if (demo?.timer) clearTimeout(demo.timer);
    demo = null;
  }

  /** 演示完了：回到题上（「你来。」）。 */
  function backFromDemo() {
    const wasHint = demo?.hint;
    stopDemo();
    if (wasHint && puzzle) {
      puzzle.reset();
      jumpBoard();
      sayIt("你来。", "hint");
    }
    ctx.render();
  }

  /** 她讲的时候摆的例子：用试试看那一题的演示。 */
  function playExample() {
    const q = run.puzzles[0];
    puzzle = q.kind !== "game" ? new Puzzle(q) : null;
    jumpBoard();
    playDemo(demoOf(q), false);
  }

  // ── 输入 ─────────────────────────────

  function flash(s) {
    flashAt = s;
    view.flashAt(s);
  }

  /** 点了一格。 */
  function choose(s) {
    if (s === null) return false;
    if (demo) {
      if (demo.done) backFromDemo();
      return true;
    }
    if (!inPuzzle() || !puzzle) return false;
    // 她还没应完（棋盘上还是你那一步）：等她走完
    if (stage) return true;
    const q = p();
    if (q.kind === "move") {
      const own = (x) => puzzle.cells[x] && colorOf(puzzle.cells[x]) === RED;
      if (selected === null) {
        if (!own(s)) {
          if (puzzle.cells[s]) sayIt("先点你自己的子（红的）。", "plain");
          return true;
        }
        selected = s;
        return true;
      }
      if (s === selected) {
        selected = null;
        return true;
      }
      if (own(s)) {
        selected = s;
        return true;
      }
      const from = selected;
      selected = null;
      const before = puzzle.pos.copy();
      const r = puzzle.move(from, s);
      if (!r.ok) {
        puzzle.reset();
        jumpBoard();
        wrong(r.why, s);
        return true;
      }
      const m = moveOf(from, s);
      seq++;
      lastMv = m;
      if (r.reply !== undefined && r.reply !== null) {
        // 先摆你这一步，她的应手隔一会儿再走（动效「关」直接一起摆上）
        const mid = before.copy();
        mid.make(m);
        stage = { pos: mid, last: m };
        clearTimeout(stageT);
        stageT = setTimeout(
          () => {
            stage = null;
            seq++;
            lastMv = r.reply;
            ctx.render();
          },
          ctx.reduced() ? 0 : REPLY_MS,
        );
      }
      if (r.done) right({}, r.note);
      else if (r.reply !== undefined) sayIt("她应了一步。接着走。", "plain");
      else sayIt(`还有 ${puzzle.steps - puzzle.yourMoves()} 步。`, "plain");
      return true;
    }
    if (q.kind === "square" || q.kind === "targets" || q.kind === "why") {
      if (q.kind === "why" && q.pick === "reason") return false;
      const r = puzzle.pick(s);
      if (r.toggled) {
        sayIt(null);
        return true;
      }
      if (r.ok) right({ picks: [s] });
      else wrong(r.why, s);
      return true;
    }
    return false;
  }

  /** 多选的「好了」。 */
  function submit() {
    if (!inPuzzle() || !puzzle || demo) return;
    const r = puzzle.submit();
    if (r.ok) return right();
    const picks = [...puzzle.picked];
    puzzle.picked.length = 0;
    wrong(r.why, (r.extra ?? [])[0]);
    // 退回去以后把你点对了的留着看不出差在哪：清空，让你重点
    void picks;
    ctx.render();
  }

  /** 选择题、理由题：选第 i 项。 */
  function pick(i) {
    if (!inPuzzle() || !puzzle || demo) return;
    const r = puzzle.choose(i);
    showRight = -1;
    if (r.ok) right({ choose: i });
    else wrong(r.why);
    ctx.render();
  }

  function click(x, y) {
    cursor = null;
    choose(view.cellAt(x, y));
    ctx.render();
  }

  function key(e) {
    if (mode === "list") return listKey(e);
    const k = e.key;
    // 她讲的时候摆的例子不接回车（回车是「做题 →」）
    if (demo && ((k === "Enter" && run?.phase !== "talk") || k === " " || k === "Escape")) {
      e.preventDefault();
      if (demo.done || k === "Escape") backFromDemo();
      return true;
    }
    const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    if (ARROWS[k] && puzzle && inPuzzle()) {
      e.preventDefault();
      const from = cursor ?? selected ?? 36 + 4; // 没有光标时从棋盘中间（e4）起
      const [df, dr] = ARROWS[k];
      const f = Math.max(0, Math.min(8, (from % 9) + df));
      const r = Math.max(0, Math.min(9, Math.floor(from / 9) + dr));
      cursor = r * 9 + f;
      return true;
    }
    // 回车 = 主按钮（下一题、好了……）；在题上挪着光标时回车还是走子 / 点格子（多选题点了以后回车是「好了」，空格点格子）
    const busy = cursor !== null && puzzle && inPuzzle() && !multi();
    if (stepKey(e, nextStep(), busy)) return true;
    if ((k === "Enter" || k === " ") && puzzle && inPuzzle() && cursor !== null) {
      e.preventDefault();
      choose(cursor);
      return true;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    if (k === "h" || k === "H") {
      hint();
      return true;
    }
    if (k === "w" || k === "W") {
      why();
      return true;
    }
    if (k === "n" || k === "N") {
      // 下一题（做完了才往下；没做完的跳过要点按钮）
      if (!inPuzzle() || p()?.kind === "game") act(2);
      return true;
    }
    if (/^[1-4]$/.test(k) && inPuzzle() && optionsOf().length) {
      pick(Number(k) - 1);
      return true;
    }
    if (k === "Escape") {
      if (selected !== null) selected = null;
      else backToList();
      return true;
    }
    return false;
  }

  function listKey(e) {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      sel = Math.max(0, Math.min(LESSONS.length - 1, sel + (e.key === "ArrowDown" ? 1 : -1)));
      return true;
    }
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openLesson(sel);
      return true;
    }
    return false;
  }

  /** 「为什么？」：这一课的规则讲一遍（写死的那句）。 */
  function why() {
    if (!run || mode === "list") return;
    const l = LESSONS.find((x) => x.id === (p()?.lesson ?? run.lesson));
    if (l) sayIt(l.rule, "plain");
    ctx.render();
  }

  /** 「这条规则再说一遍」：她讲的那两句。 */
  function again() {
    const l = LESSONS.find((x) => x.id === (p()?.lesson ?? run?.lesson));
    if (l) sayIt(l.talk.join(""), "plain");
    ctx.render();
  }

  const optionsOf = () => {
    const q = p();
    return q && (q.kind === "choice" || (q.kind === "why" && q.pick === "reason")) ? options(q) : [];
  };

  // ── 上沿 ─────────────────────────────

  function statusText() {
    if (paused) return { text: "暂停了", win: false };
    if (mode === "list") return { text: "启蒙 · 象棋 · 课表", win: false };
    if (mode === "exam") return { text: examScope === "all" ? "启蒙 · 象棋 · 结业题" : `启蒙 · 象棋 · 考一道`, win: false };
    const k = LESSONS.findIndex((l) => l.id === run.lesson);
    return { text: `启蒙 · 象棋 · ${lessonTitle(k)}`, win: false };
  }

  function modeLine() {
    if (mode === "list") return data.doneAt ? "结业了" : "";
    if (!run) return "";
    if (run.phase === "talk") return "她讲";
    if (run.phase === "done") return "这一课学完了";
    const n = run.puzzles.length;
    return `第 ${run.index + 1} / ${n} 题${run.phase === "try" ? " · 试试看" : run.last && mode === "lesson" ? " · 收题" : ""}`;
  }

  /**
   * 「下一步」主按钮（web/next-step.js，和围棋启蒙同一个）：侧边栏她的话下面那个大按钮、棋盘边上那一行、回车。
   * 没有就 null（题还在做、课表）；多选题没点点时是灰的「好了」。
   */
  function nextStep() {
    if (mode === "list" || !run) return null;
    const at = boardSide();
    // 她讲的时候摆的例子不挡「做题」；提示里的演示摆完才有「回到题上」
    if (run.phase === "talk") return { label: "做题 →", run: () => next(), at };
    if (demo) return demo.done && demo.hint ? { label: "回到题上", lead: "摆完了", run: () => backFromDemo(), at } : null;
    if (run.phase === "done") {
      const k = LESSONS.findIndex((l) => l.id === run.lesson);
      return k + 1 < LESSONS.length
        ? { label: "下一课 →", lead: "学完了", run: () => openLesson(k + 1), at }
        : { label: "回课表", lead: "学完了", run: () => backToList(), at };
    }
    const q = p();
    if (!q) return null;
    const rec = run.record;
    if (exam()) {
      if (!rec.done) return null;
      const more = run.index + 1 < run.puzzles.length;
      return { label: more ? "下一题 →" : "看结果", lead: rec.own ? "对了" : "不对", run: () => afterExamPuzzle(true), at };
    }
    if (q.kind === "game") return { label: "开始下", run: () => ctx.startGame(), at };
    if (rec.done) return { label: run.last ? "学完这一课" : "下一题 →", lead: rec.own ? "做对了" : "做完了", run: () => next(), at };
    if (multi()) {
      const n = puzzle?.picked.length ?? 0;
      return { label: "好了", lead: n ? `点了 ${n} 个点` : "", disabled: !n, run: () => submit(), at };
    }
    return null;
  }

  /** 多选的点格子题（点好了按「好了」）。 */
  const multi = () => !!p() && (p().all || p().kind === "targets");

  /** 棋盘上那一行放哪：象棋的子在线的两头也有，上下沿都会压到子；放在河界中间（那里不会有子）。 */
  const boardSide = () => "river";

  function renderActs(a1, a2, a3, setBtn) {
    if (mode === "list") {
      setBtn(a1, "", { on: false });
      setBtn(a2, "", { on: false });
      const st = lessonState(LESSONS[sel]?.id);
      setBtn(a3, st === "learning" ? "接着学" : st === "todo" ? "开始学" : "再学一遍", { primary: true });
      return;
    }
    if (run.phase === "talk") {
      setBtn(a1, "再看一遍", { disabled: !!demo && !demo.done });
      setBtn(a2, "做题", { primary: true });
      setBtn(a3, "回课表");
      return;
    }
    if (run.phase === "done") {
      setBtn(a1, "", { on: false });
      const k = LESSONS.findIndex((l) => l.id === run.lesson);
      setBtn(a2, k + 1 < LESSONS.length ? "下一课" : "回课表", { primary: true });
      setBtn(a3, "回课表");
      return;
    }
    const solved = run.record.done;
    if (exam()) {
      setBtn(a1, "", { on: false });
      setBtn(a2, solved ? (run.index + 1 < run.puzzles.length ? "下一题" : "看结果") : "", { on: solved, primary: true });
      setBtn(a3, "回课表");
      return;
    }
    if (p()?.kind === "game") {
      setBtn(a1, "", { on: false });
      setBtn(a2, "开始下", { primary: true });
      setBtn(a3, "回课表");
      return;
    }
    // 「提示」挪进题签（题目下面）；盘边这一格空着
    setBtn(a1, "", { on: false });
    setBtn(a2, solved ? (run.last ? "学完这一课" : "下一题") : "跳过", { primary: solved });
    setBtn(a3, "回课表");
  }

  function act(k) {
    if (mode === "list") {
      if (k === 3) openLesson(sel);
      return null;
    }
    if (k === 3) {
      backToList();
      return null;
    }
    if (run.phase === "talk") {
      if (k === 1) playExample();
      if (k === 2) next();
      ctx.render();
      return null;
    }
    if (run.phase === "done") {
      const i = LESSONS.findIndex((l) => l.id === run.lesson);
      if (k === 2) {
        if (i + 1 < LESSONS.length) openLesson(i + 1);
        else backToList();
      }
      return null;
    }
    if (p()?.kind === "game" && k === 2) {
      ctx.startGame();
      return null;
    }
    if (k === 1) hint();
    if (k === 2) {
      if (exam()) {
        if (run.record.done) afterExamPuzzle(true);
      } else if (run.record.done) next();
      else skip();
    }
    ctx.render();
    return null;
  }

  // ── 画 ─────────────────────────────

  function drawBoard() {
    const list = mode === "list";
    // 键盘：课表和棋盘换着露出来，焦点跟着过去（不然藏起来的那个还拿着焦点，键就没人接）
    const active = document.activeElement;
    const had = active === ctx.canvas || ctx.listBox.contains(active);
    ctx.listBox.hidden = !list;
    ctx.canvas.hidden = list;
    if (had && list && active === ctx.canvas) ctx.listBox.focus({ preventScroll: true });
    if (had && !list && active !== ctx.canvas) ctx.canvas.focus({ preventScroll: true });
    if (list) return renderList(ctx.listBox);
    const q = p();
    const f = demo ? demo.frames[demo.k] : null;
    const pos = stage ? stage.pos : puzzle ? puzzle.pos : null;
    const cells = f ? f.cells : pos ? pos.cells : new Game({ fen: q && q.kind !== "game" ? fenOf(q) : undefined }).pos.cells;
    const moveKind = q?.kind === "move" && inPuzzle() && !demo && !stage;
    view.draw({
      cells,
      flip: false,
      coords: ctx.prefs().xqCoords === "letters" ? "letters" : "files",
      // 演示另记一套手数（和题上的错开），切换时棋盘直接摆上不播
      last: f ? (f.last ?? -1) : stage ? stage.last : lastMv,
      moves: f ? 1e6 + frame : seq,
      selected: moveKind ? selected : null,
      targets: moveKind && selected !== null ? puzzle.game.targets(selected) : [],
      check: !f && pos ? checkOf(pos) : null,
      cursor: inPuzzle() && !demo ? cursor : null,
      show: q?.show && !demo ? q.show.map((n) => n.charCodeAt(0) - 97 + Number(n.slice(1)) * 9) : [],
      marks: demo ? [] : marks,
      picked: puzzle && !demo ? [...puzzle.picked] : [],
      ghosts: f?.ghosts ?? [],
      numbers: f?.numbers ?? [],
      paths: f?.paths ?? [],
    });
  }

  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const button = (text, cls, fn, title) => {
    const b = el("button", cls, text);
    b.type = "button";
    if (title) b.title = title;
    b.addEventListener("click", fn);
    return b;
  };

  /** 课表（棋盘的位置）：十行，每行「第 N 课 · 字」和学到哪；选着的那一行带按钮；下面「整套考一下」。 */
  function renderList(box) {
    box.textContent = "";
    // 课表占棋盘那一整块（棋盘藏起来时 #stage 没有大小）；窄窗口里高一些，十课和「整套考一下」都放得下
    const wrap = box.closest("#wrap");
    // 最宽 56rem（字号跟着窗口变，docs/board-games-ui.md「字号和窗口」）
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 10;
    box.style.width = wrap ? `${Math.max(240, Math.min(wrap.clientWidth - 8, 56 * rem))}px` : ctx.canvas.style.width;
    box.style.height = wrap ? `${Math.max(240, wrap.clientHeight - 8)}px` : ctx.canvas.style.height;
    box.append(el("h2", "pr-title", "启蒙 · 象棋"));
    if (examNote) box.append(el("p", "pr-note", examNote));
    // 一排印：一课一枚，学到哪一眼看得出（web/primer-seals.js）
    box.append(
      lessonSeals(
        LESSONS,
        (k) => lessonState(LESSONS[k].id),
        sel,
        (k) => {
          sel = k;
          ctx.render();
        },
        lessonTitle,
      ),
    );
    const ol = el("ol", "pr-list");
    ol.setAttribute("aria-label", "课表");
    LESSONS.forEach((l, k) => {
      const st = lessonState(l.id);
      const li = el("li", `pr-row${k === sel ? " sel" : ""}${st === "learning" ? " cur" : ""}`);
      const head = button("", "pr-pick", () => {
        sel = k;
        ctx.render();
      });
      head.setAttribute("aria-current", k === sel ? "true" : "false");
      head.append(el("span", "pr-name", lessonTitle(k)));
      const learning = st === "learning" && data.current?.lesson === l.id;
      const stText = learning ? `正在学：第 ${(data.current.puzzle ?? 0) + 1} 题` : STATE_TEXT[st];
      // 没学的不写「还没学」（印已经是淡的）；别的照写
      const suggest = (data.suggest ?? []).includes(l.id) && st !== "done" ? "建议学一下" : "";
      const stLine = learning ? stText : st === "todo" ? suggest : [stText, suggest].filter(Boolean).join(" · ");
      head.append(el("span", `pr-st ${st}`, stLine));
      li.append(head);
      if (k === sel) {
        const acts = el("div", "pr-acts");
        acts.append(button(st === "learning" ? "接着学" : st === "todo" ? "开始学" : "再学一遍", "chip primary", () => openLesson(k)));
        if (examOf(l.id) && st !== "done" && st !== "skipped") acts.append(button("考一道", "chip", () => openExam(l.id), "会的话考一道，做对了这一课算学过"));
        if (st === "learning") acts.append(button("从头学这一课", "chip", () => openLesson(k, true)));
        li.append(acts);
      }
      ol.append(li);
    });
    box.append(ol);
    const foot = el("p", "pr-foot");
    foot.append(button("整套考一下", "chip", () => openExam("all"), "五道结业题，全对直接去第十课"));
    box.append(foot);
    // 选着的那一行滚进来
    requestAnimationFrame(() => ol.querySelector(".sel")?.scrollIntoView?.({ block: "nearest" }));
  }

  /** 侧边栏「启蒙」页：这一题、她的话、选项 / 好了、这一课的小圆点、「这条规则再说一遍」「为什么？」。 */
  function renderPage(box) {
    box.textContent = "";
    if (mode === "list") {
      box.append(el("div", "e", "课表"));
      const l = LESSONS[sel];
      box.append(el("p", "pr-goal", `${lessonTitle(sel)}：${l.goal}。`));
      const her = sayText();
      if (her) box.append(sayNode(her));
      box.append(el("p", "note", "↑↓ 挑一课、回车开始。会的课点「考一道」，做对了算学过。"));
      return;
    }
    const q = p();
    const k = LESSONS.findIndex((x) => x.id === (q?.lesson ?? run.lesson));
    box.append(el("div", "e", mode === "exam" ? (examScope === "all" ? `结业题 · 第 ${run.index + 1} / ${run.puzzles.length} 题` : `考一道 · ${lessonTitle(k)}`) : lessonTitle(k)));
    if (run.phase === "talk") {
      const l = LESSONS[k];
      const talk = el("div", "pr-talk");
      for (const t of run.tryRight ? [l.talk[0]] : l.talk) talk.append(el("p", "", t));
      box.append(talk);
      const st = nextStep();
      if (st) box.append(nextStepNode(st, ctx));
      box.append(el("p", "note", "棋盘上摆的是试试看那一题。"));
    } else if (run.phase === "done") {
      box.append(el("p", "pr-ask", "这一课学完了。"));
      const her = sayText();
      if (her) box.append(sayNode(her));
      const st = nextStep();
      if (st) box.append(nextStepNode(st, ctx));
    } else {
      box.append(el("div", "lbl", run.phase === "try" ? "试试看" : "这一题"));
      box.append(el("p", "pr-ask", q.ask));
      const opts = optionsOf();
      if (opts.length && !run.record.done) {
        const g = el("div", "pr-opts");
        g.setAttribute("role", "group");
        g.setAttribute("aria-label", "选一个");
        opts.forEach((o, i) => {
          const b = button(`${i + 1}. ${o.text}`, `chip${showRight === i ? " on" : ""}`, () => pick(i));
          g.append(b);
        });
        box.append(g);
      }
      // 「提示」在题目下面（以前在盘边那一排）：做着题、没在摆的时候才有；H 键照旧
      if (mode === "lesson" && inPuzzle() && !demo) {
        const row = el("div", "pr-acts pr-hint");
        const level = run.record.level;
        row.append(button(level >= 3 ? "再摆一遍" : "提示", "chip", () => (hint(), ctx.render()), "要一点提示（H）：先说方向，再标出来，最后摆一遍"));
        box.append(row);
      }
      const her = sayText();
      if (her) box.append(sayNode(her));
      // 下一步（好了 · 下一题 · 学完这一课）：在她的话正下方，眼睛做完题正看着这里
      const st = nextStep();
      if (st) box.append(nextStepNode(st, ctx, st.label === "好了" ? `点了 ${puzzle?.picked.length ?? 0} 个点` : undefined));
    }
    // 小圆点（不只靠颜色：实心自己做对、空心里一点看过演示、空心做完、虚线还没做）
    const dots = el("div", "pr-dots");
    dots.setAttribute("role", "img");
    const ds = run.dots();
    dots.setAttribute("aria-label", ds.map((d, i) => `第 ${i + 1} 题${DOT_TEXT[d.state]}`).join("，"));
    for (const d of ds) dots.append(el("i", `pr-dot ${d.state}${d.current ? " cur" : ""}`));
    box.append(dots);
    if (mode === "lesson") {
      const acts = el("div", "pr-acts");
      acts.append(button("这条规则再说一遍", "chip", again), button("为什么？", "chip", why, "这一课的规则（W）"));
      box.append(acts);
    }
  }

  function sayNode(s) {
    const n = el("p", `pr-say ${s.tone ?? ""}`, s.text);
    n.setAttribute("aria-live", "polite");
    return n;
  }

  /** 她最新的一句：写死的那几句和插件来的台词、模型的话，哪个新用哪个。 */
  function sayText() {
    if (heard && heardAt > (say?.at ?? 0)) return { text: heard, tone: "her" };
    return say;
  }

  /** 插件来的她的话（台词、模型），页面这边也记一下。 */
  function hear(text) {
    if (!text) return;
    heard = text;
    heardAt = Date.now();
  }

  return {
    start,
    setData,
    hear,
    sayText,
    renderPage,
    get started() {
      return true;
    },
    get over() {
      return false;
    },
    get thinking() {
      return !!demo && !demo.done;
    },
    get moves() {
      return 0;
    },
    get mode() {
      return mode;
    },
    get listMode() {
      return mode === "list";
    },
    get data() {
      return data;
    },
    /** 第十课那一盘下完了：回来接着（插件那边已经记学过）。 */
    openLesson,
    openExam,
    backToList,
    statusText,
    modeLine,
    renderActs,
    nextStep,
    act,
    seal: () => "",
    drawBoard,
    renderPanel(box) {
      box.textContent = "";
      box.hidden = true;
    },
    click,
    down: () => false,
    move: () => false,
    up: () => false,
    leave() {},
    key,
    takeBack() {},
    pause() {
      paused = true;
    },
    resume() {
      paused = false;
    },
    stop() {
      stopDemo();
    },
    inProgress: () => false,
    resize: (px) => view.resize(px),
    refreshColors: () => view.refreshColors(),
    pointOf: (s) => view.pointOf(s),
    /** 截图、测试：点一格（格子名）、点「好了」、选第 i 项、要提示、往下。 */
    test: {
      tap: (name) => {
        choose(name.charCodeAt(0) - 97 + Number(name.slice(1)) * 9);
        ctx.render();
      },
      move: (a, b) => {
        const s = (n) => n.charCodeAt(0) - 97 + Number(n.slice(1)) * 9;
        choose(s(a));
        choose(s(b));
        ctx.render();
      },
      submit,
      pick,
      hint,
      next,
      /** 这一题照正解做对（跳到后面那几题用）。 */
      solveForTest() {
        const q = p();
        if (!q || !puzzle || !inPuzzle()) return;
        const d = demoOf(q);
        if (q.kind === "move") {
          const mine = q.goal?.mate >= 2 ? d.demo.filter((_, k) => k % 2 === 0) : d.demo;
          for (const m of mine) {
            // 她的应手还在等着摆：直接摆上（不等那一会儿）
            if (stage) settleStage();
            choose(fromOf(m)), choose(toOf(m));
          }
          if (stage) settleStage();
        } else if (d.choose !== undefined) pick(d.choose);
        else if (q.all || q.kind === "targets") {
          for (const s of d.points) puzzle.pick(s);
          submit();
        } else choose(d.points[0]);
        ctx.render();
      },
      finishDemo() {
        if (!demo) return;
        if (demo.timer) clearTimeout(demo.timer);
        demo.k = demo.frames.length - 1;
        demo.done = true;
        demo.timer = 0;
        if (demo.hint) sayIt("我摆一遍。……你来。", "hint");
        ctx.render();
      },
    },
    snapshot: () => ({
      mode,
      sel,
      lesson: run?.lesson ?? null,
      phase: run?.phase ?? null,
      index: run?.index ?? null,
      puzzle: p()?.id ?? null,
      ask: p()?.ask ?? null,
      say: sayText()?.text ?? null,
      marks: marks.map(sqName),
      show: p()?.show ?? [],
      picked: puzzle ? puzzle.picked.map(sqName) : [],
      demo: demo ? { k: demo.k, n: demo.frames.length, done: demo.done, ghosts: (demo.frames[demo.k].ghosts ?? []).map((g) => `${g.n}:${sqName(g.s)}`) } : null,
      fen: puzzle ? puzzle.game.pos.fen() : null,
      dots: run ? run.dots().map((d) => d.state) : [],
      records: run ? run.records.map((r) => ({ ...r })) : [],
      flash: flashAt === null ? null : sqName(flashAt),
    }),
  };
}

export { moveOf };
