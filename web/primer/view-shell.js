// @ts-check
// 启蒙页的共用壳（docs/optimization-plan.md B4、docs/shared-layer-plan.md S3）：围棋、象棋两个启蒙页（web/go-primer.js、
// web/xiangqi-primer.js）一样的那一大半——课表、开课、考一道、整套结业题、一道题的对错和逐级帮、演示的节拍、键盘和点击的公共分发、
// 上沿两行、「下一步」主按钮、纸签按钮、课表和侧边栏「启蒙」页、她说的话、快照的公共字段。
// 各棋只传进来自己不同的那部分（钩子）：题怎么摆、怎么输入（落子 / 选子走子、光标）、演示怎么一帧帧摆、怎么画、落子 / 走子的动效。
// 一课怎么往下走在 web/primer.js（LessonRun），判题在各棋的 primer-go.js、primer-xq.js；这里不碰。
// 不做闲置动画：题摆好就不动；演示一手 0.5 秒，减少动态效果时一次摆好、标手数。

import { lessonSeals } from "../primer-seals.js";
import { LessonRun } from "../primer.js";
import { nextStepNode, stepKey } from "../next-step.js";
import { heardOver, helpSlip, rightSlip, slipNode } from "../slip.js";

const DEMO_MS = 500;
const STATE_TEXT = { done: "已学", skipped: "已考过", learning: "正在学", todo: "未学" };
const DOT_TEXT = { own: "独立做对", demo: "看过演示", done: "已完成", todo: "未做" };
const ARROWS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]);

/**
 * @param {{ canvas: HTMLCanvasElement, listBox: HTMLElement, send(d: unknown): void, render(): void, prefs(): Record<string, unknown>,
 *   startGame(): void, reduced(): boolean, showPage?(): void }} ctx
 * @param {object} o 各棋的那一半：
 *   game：发给插件的 game；name：界面上的棋名（「围棋」）；view：棋盘（flashAt、resize、refreshColors、pointOf）；
 *   bank：题库（LESSONS、FINAL_EXAM、examOf、lessonPuzzles、lessonTitle、puzzleById）；Puzzle、hintOf、demoOf：判题那一份；
 *   finalNote：结业题全对那一句；finalTip：「整套考一下」的悬停说明；
 *   reset()：回课表时清各棋的输入（悬停、选着的子）；load()：换一题时清棋盘（动效的那一份、闪的点、选着的子）；
 *   resetBoard()：演示前后、回到题上时把棋盘直接摆上（不播）；onWrong()：做错退回去以后各棋清的；
 *   trace(puzzle)：走子题你走的那几手（报给插件）；options(q)：选择题的选项（不是选择题回 null）；multi(q)：多选、点好了按「好了」；
 *   hint1(q, h1)：第一级提示的话（没给就是 h1）；boardSide(q)：棋盘上那一行放哪边；
 *   choose(s, q)：做着题点了一格（演示、不在做题壳先管了；回 true 算接住了）；cellAt(x, y)：点的是哪一格（没有 null）；
 *   stepCursor(cursor, key)：方向键挪光标；cursorCell(cursor)：光标在哪一格；escape()：Esc 先收各棋的（收了回 true）；
 *   frames(q, d)：演示一帧帧摆什么（null：没有可摆的，选择题就指着答案；{ narrated: 帧 }：边数边说的演示，帧带 say、hold）；
 *   intro(lesson)：这一课试试看之前先演示的那几帧（帧带 say、hold，同边数边说的演示）；没有回 null；
 *   sayInTalk：她讲的时候侧边栏也写她边摆边说的那一句；draw(st)：画棋盘（课表以外）；
 *   cellOf(name)：格子名 → 格（测试点格子）；sqName(s)：格 → 格子名；solve(q, d)：测试照正解做对这一题；
 *   snap()：快照里各棋的字段（排在 marks 和 dots 中间）。
 */
export function createPrimerShell(ctx, o) {
  const { LESSONS, FINAL_EXAM, examOf, lessonPuzzles, lessonTitle, puzzleById } = o.bank;
  const view = o.view;
  const GAME = o.game;
  /** 插件给的进度（primer.json 的这种棋那一份，src/primer.ts 的 primerView）。 */
  /** @type {{ lessons: Record<string, any>, current: { lesson: string, puzzle?: number } | null, suggest: string[], doneAt: unknown, examPassed?: boolean, [more: string]: unknown }} */
  let data = { lessons: {}, current: null, suggest: [], doneAt: null, examPassed: false };
  let mode = "list"; // list · lesson · exam
  let sel = 0; // 课表里选着的那一行
  let run = null; // LessonRun
  let examScope = null; // 考一道：课的 id；整套：all
  let puzzle = null; // 各棋判题那一份的 Puzzle
  let cursor = null; // 光标（各棋自己的写法）
  /** 她的话（写死的那几句：题面以外的提示、为什么不对、对了）。tone：ok · no · hint · plain。 */
  let say = null;
  let heardAt = 0;
  let heard = null;
  let marks = [];
  let areaMarks = [];
  let showRight = -1; // 选择题演示：指着那一项
  let demo = null; // { frames, k, timer, done }
  let flashAt = null;
  let paused = false;
  let examNote = null; // 考完的那一句（课表上面）
  let frame = 0; // 演示的帧号（棋盘的滑子动效用）

  const send = ctx.send;
  const puzzlesOf = (id) => lessonPuzzles(id);
  const lessonState = (id) => data.lessons?.[id]?.state ?? "todo";
  const curIdx = () => {
    const c = data.current;
    return c ? LESSONS.findIndex((l) => l.id === c.lesson) : -1;
  };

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
    cursor = null;
    o.reset();
    marks = [];
    areaMarks = [];
    sel = defaultRow();
    sayIt(null);
    send({ type: "primer-list", game: GAME });
    ctx.render();
  }

  /** 开一课（restart：从头学；不然学到哪接着学）。 */
  function openLesson(k, restart = false) {
    const l = LESSONS[k];
    if (!l) return;
    stopDemo();
    const cur = data.current?.lesson === l.id && !restart ? Math.max(0, Math.min(data.current?.puzzle ?? 0, puzzlesOf(l.id).length - 1)) : 0;
    run = new LessonRun({ lesson: l.id, puzzles: puzzlesOf(l.id), start: cur, intro: !!o.intro?.(l.id) });
    mode = "lesson";
    examScope = null;
    examNote = null;
    sel = k;
    send({ type: "primer-open", game: GAME, lesson: l.id, restart: !!restart, puzzle: cur });
    ctx.showPage?.();
    loadPuzzle();
    if (run.phase === "try") sayIt("先试试看，不会也没关系。");
    if (run.phase === "intro") playIntro();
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

  function loadPuzzle() {
    const q = run?.puzzle;
    o.load();
    marks = [];
    areaMarks = [];
    showRight = -1;
    puzzle = q && q.kind !== "game" ? new o.Puzzle(q) : null;
    cursor = null;
  }

  function backToList() {
    stopDemo();
    mode = "list";
    run = null;
    puzzle = null;
    marks = [];
    areaMarks = [];
    // 回课表：题里她说的那一句（提示、对错）不再挂着；课表上她要说的由插件再给
    sayIt(null);
    sel = defaultRow();
    send({ type: "primer-list", game: GAME });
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
    if (q.kind === "move") return { moves: o.trace(puzzle) };
    return { picks: [...puzzle.picked] };
  }

  function right(extra = {}, note) {
    const q = p();
    const rec = run.solved({ ...traceOf(), ...extra });
    marks = [];
    areaMarks = [];
    stopDemo();
    send({
      type: "primer-step",
      game: GAME,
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
    if (run.phase === "try") sayIt(run.tryRight && !run.intro ? "嗯，你已经会了一半。" : (note ?? "对了。"), "ok");
    else sayIt(note ?? "对。", "ok");
    // 做对了：这一句是一张石绿「对」的小笺（web/slip.js）
    if (say) say.slip = rightSlip(rec.errors, say.text);
    ctx.render();
  }

  /** 错了：退回去、那一点闪一下、她说方向和为什么；第 2 次标点；第 3 次演示（再让你自己下）。 */
  function wrong(why, at) {
    const q = p();
    if (at !== undefined && at !== null) flash(at);
    const level = run.wrong();
    o.onWrong();
    if (exam()) {
      sayIt(why ? `不对：${why}` : "不对。", "no");
      send({
        type: "primer-step",
        game: GAME,
        lesson: q.lesson,
        id: q.id,
        own: false,
        demo: false,
        errors: 1,
        trace: null,
        exam: examScope,
        failed: true,
        last: run.last,
      });
      return afterExamPuzzle();
    }
    if (run.stuckNow()) send({ type: "primer-stuck", game: GAME, lesson: run.lesson, id: q.id });
    showLevel(level, why);
  }

  /** 给第 level 级的帮助（错了自动给；点「提示」直接到下一级）。 */
  function showLevel(level, why) {
    const q = p();
    const h1 = o.hintOf(q, 1).text;
    if (level <= 1) {
      const h = o.hint1 ? o.hint1(q, h1) : h1;
      sayIt(why ? `${why}${h ? `${/[。？！]$/.test(why) ? "" : "。"}${h}` : ""}` : h, "hint");
    } else if (level === 2) {
      const h2 = o.hintOf(q, 2);
      marks = h2.mark ?? [];
      areaMarks = h2.area ?? [];
      if (o.options(q) !== null) sayIt(`${why ? `${why} ` : ""}${h1}`, "hint");
      else sayIt(`${why ? `${why} ` : ""}${h2.text ?? "看这里。"}`, "hint");
    } else {
      marks = [];
      areaMarks = [];
      sayIt(`${why ? `${why} ` : ""}我摆一遍。`, "hint");
      playDemo(o.demoOf(q), true);
    }
    // 做错了（不是点的「提示」）：这一句换成小笺，小印是帮到第几步
    if (why && say) say.slip = helpSlip(level, say.text);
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
    areaMarks = [];
    send({
      type: "primer-step",
      game: GAME,
      lesson: p().lesson,
      id: p().id,
      own: false,
      demo: true,
      errors: run.record.errors,
      trace: null,
      skipped: true,
      last: run.last,
    });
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
      sayIt(ph === "try" ? "先试试看，不会也没关系。" : null);
    }
    ctx.render();
  }

  function finishLesson() {
    // 先清，插件回的课末那一句才留得住
    sayIt(null);
    send({ type: "primer-done", game: GAME, lesson: run.lesson, summary: run.summary() });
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
    send({ type: "primer-exam", game: GAME, scope: examScope, results });
    const allOk = results.every((r) => r.ok);
    examNote =
      examScope === "all"
        ? allOk
          ? o.finalNote
          : `结业题错了 ${results.filter((r) => !r.ok).length} 道，那几课标了「建议学一下」。`
        : allOk
          ? `${lessonTitle(LESSONS.findIndex((l) => l.id === examScope))}已跳过。`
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
    const built = o.frames(q, d);
    if (built?.narrated) return playNarrated(built.narrated, d, hint);
    if (!built) {
      if (d.choose === undefined) return;
      showRight = d.choose;
      sayIt(hint ? "是这个。你来选。" : "是这个。", "hint");
      return;
    }
    const frames = built;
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

  /**
   * 边数边说的演示（围棋第七课 · 数）：一帧一帧摆，每帧停的时间不一样（hold），她边摆边说（say）；摆完指着答案（提示里）。
   * 动效「关」直接到最后一帧。
   */
  function playNarrated(frames, d, hint) {
    const finish = () => {
      if (!demo) return;
      demo.done = true;
      demo.timer = 0;
      if (d.choose !== undefined) showRight = d.choose;
      const last = demo.frames[demo.frames.length - 1].say;
      sayIt(hint && d.choose !== undefined ? `${last}你来选。` : last, "hint");
      ctx.render();
    };
    demo = { frames, k: 0, hint, timer: 0, done: false };
    if (ctx.reduced()) {
      demo.k = frames.length - 1;
      return finish();
    }
    if (frames[0].say) sayIt(frames[0].say, "hint");
    ctx.render();
    const tick = () => {
      if (!demo) return;
      if (demo.k >= demo.frames.length - 1) return finish();
      demo.k++;
      const f = demo.frames[demo.k];
      if (f.say) sayIt(f.say, "hint");
      ctx.render();
      if (demo.k >= demo.frames.length - 1) return finish();
      demo.timer = setTimeout(tick, f.hold || DEMO_MS);
    };
    demo.timer = setTimeout(tick, frames[0].hold || DEMO_MS);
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
      o.resetBoard();
      sayIt("你来。", "hint");
    }
    ctx.render();
  }

  /** 她讲的时候摆的例子：用试试看那一题的演示。 */
  function playExample() {
    const q = run.puzzles[0];
    puzzle = q.kind !== "game" ? new o.Puzzle(q) : null;
    o.resetBoard();
    playDemo(o.demoOf(q), false);
  }

  /** 第一课试试看之前先演示的那一遍：边摆边说，看到一半也能直接去做题。 */
  function playIntro() {
    stopDemo();
    puzzle = null;
    o.resetBoard();
    playNarrated(/** @type {any[]} */ (o.intro(run.lesson)), {}, false);
  }
  /** 她在讲（开头先演示、试试看以后讲）：按钮是「再看一遍 · 做题 · 回课表」，摆的例子不挡往下。 */
  const talking = () => run?.phase === "talk" || run?.phase === "intro";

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
    return o.choose(s, p());
  }

  /** 多选的「好了」。 */
  function submit() {
    if (!inPuzzle() || !puzzle || demo) return;
    const r = puzzle.submit();
    if (r.ok) return right();
    puzzle.picked.length = 0;
    // 退回去以后把你点对了的留着看不出差在哪：清空，让你重点
    wrong(r.why, (r.extra ?? [])[0]);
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
    choose(o.cellAt(x, y));
    ctx.render();
  }

  function key(e) {
    if (mode === "list") return listKey(e);
    const k = e.key;
    // 她讲的时候摆的例子不接回车（回车是「做题 →」）
    if (demo && ((k === "Enter" && !talking()) || k === " " || k === "Escape")) {
      e.preventDefault();
      if (demo.done || k === "Escape") backFromDemo();
      return true;
    }
    if (ARROWS.has(k) && puzzle && inPuzzle()) {
      e.preventDefault();
      cursor = o.stepCursor(cursor, k);
      return true;
    }
    // 回车 = 主按钮（下一题、好了……）；在题上挪着光标时回车还是落子 / 点格子（多选题点了以后回车是「好了」，空格点格子）
    const busy = cursor !== null && puzzle && inPuzzle() && !multi();
    if (stepKey(e, nextStep(), busy)) return true;
    if ((k === "Enter" || k === " ") && puzzle && inPuzzle() && cursor !== null) {
      e.preventDefault();
      choose(o.cursorCell(cursor));
      return true;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    if (k === "h" || k === "H") {
      hint();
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
      if (!o.escape()) backToList();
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

  const optionsOf = () => {
    const q = p();
    return (q && o.options(q)) ?? [];
  };

  // ── 上沿 ─────────────────────────────

  function statusText() {
    if (paused) return { text: "已暂停", win: false };
    // 课表、题页上沿不写（大标题、侧栏标题就在旁边），读屏照旧念；题页只留右边「第 1 / 6 题」
    if (mode === "list") return { text: `启蒙 · ${o.name} · 课表`, win: false, quiet: true };
    if (mode === "exam") return { text: examScope === "all" ? `启蒙 · ${o.name} · 结业题` : `启蒙 · ${o.name} · 考一道`, win: false };
    const k = LESSONS.findIndex((l) => l.id === run.lesson);
    return { text: `启蒙 · ${o.name} · ${lessonTitle(k)}`, win: false, quiet: true };
  }

  function modeLine() {
    if (mode === "list") return data.doneAt ? "结业了" : "";
    if (!run) return "";
    if (talking()) return "她讲";
    if (run.phase === "done") return "这一课学完了";
    const n = run.puzzles.length;
    return `第 ${run.index + 1} / ${n} 题${run.phase === "try" ? " · 试试看" : run.last && mode === "lesson" ? " · 收题" : ""}`;
  }

  /**
   * 「下一步」主按钮（web/next-step.js）：侧边栏她的话下面那个大按钮、棋盘边上那一行、回车。没有就 null（题还在做、课表）。
   * 多选题没点点时是灰的「好了」。
   */
  function nextStep() {
    if (mode === "list" || !run) return null;
    const at = o.boardSide(p());
    // 她讲的时候摆的例子不挡「做题」；提示里的演示摆完才有「回到题上」
    if (talking()) return { label: "做题 →", run: () => next(), at };
    if (demo) return demo.done && demo.hint ? { label: "回到题上", lead: "演示结束", run: () => backFromDemo(), at } : null;
    if (run.phase === "done") {
      const k = LESSONS.findIndex((l) => l.id === run.lesson);
      return k + 1 < LESSONS.length
        ? { label: "下一课 →", lead: "本课完成", run: () => openLesson(k + 1), at }
        : { label: "回课表", lead: "本课完成", run: () => backToList(), at };
    }
    const q = p();
    if (!q) return null;
    const rec = run.record;
    if (exam()) {
      if (!rec.done) return null;
      const more = run.index + 1 < run.puzzles.length;
      return { label: more ? "下一题 →" : "看结果", lead: rec.own ? "答对" : "答错", run: () => afterExamPuzzle(true), at };
    }
    if (q.kind === "game") return { label: "开始下", run: () => ctx.startGame(), at };
    if (rec.done) return { label: run.last ? "学完这一课" : "下一题 →", lead: rec.own ? "答对" : "已完成", run: () => next(), at };
    if (multi()) {
      const n = puzzle?.picked.length ?? 0;
      return { label: "确定", lead: n ? `点了 ${n} 个点` : "", disabled: !n, run: () => submit(), at };
    }
    return null;
  }

  /** 多选（点好了按「好了」）。 */
  const multi = () => !!p() && o.multi(p());

  function renderActs(a1, a2, a3, setBtn) {
    if (mode === "list") {
      // 课表：「接着学 / 开始学 / 再学一遍」就在选着的那一课底下，盘边那一排不再写一个
      setBtn(a1, "", { on: false });
      setBtn(a2, "", { on: false });
      setBtn(a3, "", { on: false });
      return;
    }
    if (talking()) {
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
    if (talking()) {
      if (k === 1) run.phase === "intro" ? playIntro() : playExample();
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
    o.draw({
      q: p(),
      f: demo ? demo.frames[demo.k] : null,
      demo,
      frame,
      run,
      puzzle,
      cursor,
      live: inPuzzle(),
      marks: demo ? [] : marks,
      area: demo ? [] : areaMarks,
      picked: puzzle && !demo ? [...puzzle.picked] : [],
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

  /**
   * 课表（棋盘的位置）：一排印就是课表（印下小字第几课，学到哪看印的样子，整句在悬停）；下面只摊开选着的那一课：
   * 大字课名、小字「第四课 · 正在学」、正在学的一排小圆点、按钮。各课的行还在列表里（读屏照旧念课表），没选着的看不见、不进 Tab。
   */
  function renderList(box) {
    box.textContent = "";
    // 课表占棋盘那一整块（棋盘藏起来时 #stage 没有大小）；窄窗口里高一些，各课和「整套考一下」都放得下
    const wrap = box.closest("#wrap");
    // 最宽 56rem（字号跟着窗口变，docs/board-games-ui.md「字号和窗口」）
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 10;
    box.style.width = wrap ? `${Math.max(240, Math.min(wrap.clientWidth - 8, 56 * rem))}px` : ctx.canvas.style.width;
    box.style.height = wrap ? `${Math.max(240, wrap.clientHeight - 8)}px` : ctx.canvas.style.height;
    box.append(el("h2", "pr-title", `启蒙 · ${o.name}`));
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
        (k) => {
          const st = lessonState(LESSONS[k].id);
          return `${lessonTitle(k)} · ${st === "learning" && data.current?.lesson === LESSONS[k].id ? `正在学：第 ${(data.current?.puzzle ?? 0) + 1} 题` : STATE_TEXT[st]}`;
        },
      ),
    );
    const ol = el("ol", "pr-list fold");
    ol.setAttribute("aria-label", "课表");
    LESSONS.forEach((l, k) => {
      const st = lessonState(l.id);
      const li = el("li", `pr-row${k === sel ? " sel" : ""}${st === "learning" ? " cur" : ""}`);
      const head = button("", "pr-pick", () => {
        sel = k;
        ctx.render();
      });
      head.setAttribute("aria-current", k === sel ? "true" : "false");
      if (k !== sel) head.tabIndex = -1;
      // 选着的那一课：大字只写印上那个字，第几课挪到旁边的小字；读屏照旧念整个课名
      const name = el("span", "pr-name", k === sel ? l.name : lessonTitle(k));
      if (k === sel) name.setAttribute("aria-label", lessonTitle(k));
      head.append(name);
      const learning = st === "learning" && data.current?.lesson === l.id;
      const stText = learning ? `正在学：第 ${(data.current?.puzzle ?? 0) + 1} 题` : STATE_TEXT[st];
      // 没学的不写「还没学」（印已经是淡的）；别的照写
      const suggest = (data.suggest ?? []).includes(l.id) && st !== "done" ? "建议学一下" : "";
      const stLine = learning ? stText : st === "todo" ? suggest : [stText, suggest].filter(Boolean).join(" · ");
      const ord = lessonTitle(k).split(" · ")[0];
      // 选着的那一课：学过、正在学不写（上面一排课印的样子分得出，正在学的还带「接着学」），读屏照旧念；「考过了，没学」照写
      const plainSel = k === sel && (learning || st === "done");
      head.append(el("span", `pr-st ${st}`, k === sel ? (plainSel ? ord : [ord, stLine || STATE_TEXT[st]].join(" · ")) : stLine));
      if (plainSel) head.append(el("span", "sr-only", ` · ${stText}`));
      li.append(head);
      if (k === sel && learning) {
        // 学到第几题：一排小圆点（做过的实心、正在做的朱圈）
        const n = lessonPuzzles(l.id).length;
        const at = data.current?.puzzle ?? 0;
        const dots = el("div", "pr-dots");
        dots.setAttribute("aria-hidden", "true");
        for (let j = 0; j < n; j++) dots.append(el("i", j < at ? "on" : j === at ? "cur" : ""));
        li.append(dots);
      }
      if (k === sel) {
        const acts = el("div", "pr-acts");
        acts.append(button(st === "learning" ? "接着学" : st === "todo" ? "开始学" : "再学一遍", "chip ink", () => openLesson(k)));
        if (examOf(l.id) && st !== "done" && st !== "skipped") acts.append(button("考一道", "chip", () => openExam(l.id), "会的话考一道，做对了这一课算学过"));
        if (st === "learning") acts.append(button("从头学这一课", "chip", () => openLesson(k, true)));
        li.append(acts);
      }
      ol.append(li);
    });
    box.append(ol);
    const foot = el("p", "pr-foot");
    foot.append(button("整套考一下", "chip", () => openExam("all"), o.finalTip));
    box.append(foot);
    // 选着的那一行滚进来
    requestAnimationFrame(() => ol.querySelector(".sel")?.scrollIntoView?.({ block: "nearest" }));
  }

  /** 侧边栏「启蒙」页（摆在桌上就是题签）：这一题、提示、她的话、选项 / 好了、这一课的小圆点、这一课的规则。 */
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
    box.append(
      el(
        "div",
        "e",
        mode === "exam" ? (examScope === "all" ? `结业题 · 第 ${run.index + 1} / ${run.puzzles.length} 题` : `考一道 · ${lessonTitle(k)}`) : lessonTitle(k),
      ),
    );
    if (run.phase === "intro") {
      // 说到哪一句就写到哪一句，前面的留着
      const talk = el("div", "pr-talk");
      talk.setAttribute("aria-live", "polite");
      for (const f of demo ? demo.frames.slice(0, demo.k + 1) : []) if (f.say) talk.append(el("p", "", f.say));
      box.append(talk);
      const st = nextStep();
      if (st) box.append(nextStepNode(st, ctx));
    } else if (run.phase === "talk") {
      const l = LESSONS[k];
      const talk = el("div", "pr-talk");
      for (const t of run.tryRight ? [l.talk[0]] : l.talk) talk.append(el("p", "", t));
      box.append(talk);
      // 她边摆边说的（围棋数子的演示一句句说）
      const her = o.sayInTalk && demo ? sayText() : null;
      if (her) box.append(sayNode(her));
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
      // 试试看那一题不再挂「试试看」小标签（上沿写着「第 1 / 6 题 · 试试看」）
      if (run.phase !== "try") box.append(el("div", "lbl", "这一题"));
      box.append(el("p", "pr-ask", q.ask));
      const opts = optionsOf();
      if (opts.length && !run.record.done) {
        const g = el("div", "pr-opts");
        g.setAttribute("role", "group");
        g.setAttribute("aria-label", "选一个");
        opts.forEach((op, i) => {
          const b = button(`${i + 1}. ${op.text}`, `chip${showRight === i ? " on" : ""}`, () => pick(i));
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
      if (st) box.append(nextStepNode(st, ctx, st.label === "确定" ? `点了 ${puzzle?.picked.length ?? 0} 个点` : undefined));
    }
    // 小圆点（不只靠颜色：实心自己做对、空心里一点看过演示、空心做完、虚线还没做）
    const dots = el("div", "pr-dots");
    dots.setAttribute("role", "img");
    const ds = run.dots();
    dots.setAttribute("aria-label", ds.map((d, i) => `第 ${i + 1} 题${DOT_TEXT[d.state]}`).join("，"));
    for (const d of ds) dots.append(el("i", `pr-dot ${d.state}${d.current ? " cur" : ""}`));
    box.append(dots);
    // 这一课的规则直接写着（长了只露一行 +「展开」，web/fold.js）
    // 她讲的时候上面就是她讲的两句，不再重复
    if (mode === "lesson" && !talking()) {
      const l = LESSONS[k];
      if (l?.rule) box.append(el("p", "pr-rule", `规则：${l.rule}`));
    }
  }

  function sayNode(s) {
    // 做错了：她那一句是一张小笺（web/slip.js）
    if (s.slip) return slipNode(s.slip);
    const n = el("p", `pr-say ${s.tone ?? ""}`, s.text);
    n.setAttribute("aria-live", "polite");
    return n;
  }

  /** 她最新的一句：写死的那几句和插件来的台词、模型的话，哪个新用哪个。 */
  function sayText() {
    if (heard && heardAt > (say?.at ?? 0)) return heardOver(say, heard);
    return say;
  }

  /** 插件来的她的话（台词、模型），页面这边也记一下。 */
  function hear(text) {
    if (!text) return;
    heard = text;
    heardAt = Date.now();
  }

  // ── 给 main.js 的 ─────────────────────────────

  /** main.js 用的那一套（两种棋一样的）；extra 是各棋自己的，test 并进测试钩子。 */
  function expose(extra = {}, test = {}) {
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
      /** 最后那一课的一盘下完了：回来接着（插件那边已经记学过）。 */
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
          choose(o.cellOf(name));
          ctx.render();
        },
        ...test,
        submit,
        pick,
        hint,
        next,
        /** 这一题照正解做对（跳到后面那几题用）。 */
        solveForTest() {
          const q = p();
          if (!q || !puzzle || !inPuzzle()) return;
          o.solve(q, o.demoOf(q));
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
        marks: marks.map(o.sqName),
        ...o.snap(),
        dots: run ? run.dots().map((d) => d.state) : [],
        records: run ? run.records.map((r) => ({ ...r })) : [],
        flash: flashAt === null ? null : o.sqName(flashAt),
      }),
      ...extra,
    };
  }

  return {
    expose,
    p,
    inPuzzle,
    sayIt,
    right,
    wrong,
    choose,
    submit,
    pick,
    get puzzle() {
      return puzzle;
    },
    get demo() {
      return demo;
    },
    get areaMarks() {
      return areaMarks;
    },
  };
}
