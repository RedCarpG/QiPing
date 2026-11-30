// 棋枰（docs/minigames.md G6、docs/minigames-ai.md §3、docs/go.md、docs/xiangqi.md）：普通小窗里和她下五子棋、围棋、象棋，
// 她用本机的算法下（web/gomoku-ai.js、web/go-engine.js、web/xiangqi-engine.js，不调模型）。围棋这一版（G1）只有规则、自带引擎、
// 点目、台词和对局记录，分析和她说话是 G2；象棋（X1、X2）有规则、自带引擎、记谱、分析、关键时刻、她说话、指导（xiangqi*.ts）。
// 这一半在 sidecar 里：开一局告诉页面；页面每一手报落子和算法的分析（web/gomoku-analysis.js 算的数），这里
//   · 判断「值得说」（moments.ts）、拼给模型的文字（talk-text.ts），叫主线让她说一句（talk-host.ts，接口 1.25；没有就说台词）；
//   · 把局面推给主线（桌宠输入框里问到棋时她看得到），桌面上问到棋的问答记进这一局；
//   · 对局记录（records.ts）、棋风笔记（style-notes.ts）、成绩和胜负（stats.json）、一局完了交代给她（games.round）。
// 小窗页面只拿到她说的字和记录；页面发来的都照外来的数据查一遍。
// 这个文件很大：先 Grep "── " 拿分区目录和行号（分区注释都是「// ── 名字 ──」），再分段读。

import { spawn } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { applyPendingImport, type ApplyResult } from "./saves-io.js";
import { basename } from "node:path";
import { asideIfBad, writeJsonAtomic } from "./json-file.js";
import { cpus } from "node:os";
import { dirname as pathDirname, join as pathJoin } from "node:path";
import type { CirraHost, CirraPlugin, PluginGameStart, PluginReactionLine } from "cirra-plugins-kit/api";
import { handOut, type HandedOut, type SaveAs } from "./hand-out.js";
import { reportAlbum, reportSettled, stageWatcher, type DeedHost } from "./deeds.js";
import { DEBUG_OFF, accessOf, accessView, seedSeenNew } from "./access.js";
import {
  BondStore,
  addGame as bondGame,
  addReview,
  addTeach,
  bondView,
  stageAt,
  type BondGame,
} from "./bond.js";
import {
  LedgerStore,
  type GuideFacts,
  eventsOf,
  guideEvents,
  ledgerView,
  record as recordMemory,
  remove as forgetMemory,
  settle,
  type LedgerItem,
} from "./ledger.js";
import { LINE_KINDS, openingLead, pickLine, tierLine } from "./lines.js";
import { playTalk, withVoice } from "./voice.js";
import { begin as beginTalk, dropStale, dropTalk, finish as finishTalk, noteYourMove, planMoment, type TalkMark } from "./talk-pace.js";
import * as after from "./aftermath.js";
import { bondPlay } from "./bond-play.js";
import { openingsView } from "./openings-name.js";
import { STAKE_TEXT } from "./wager.js";
import { watchSky } from "./sky.js";

import type { Face } from "./finale.js";
import { PrimerStore, needAsk as primerNeedAsk, primerView } from "./primer.js";

import type { PrimerGame } from "./primer-banks.js";

import { PuzzleStore } from "./puzzle.js";
import { JourneyStore, type JourneyMsg } from "./journey.js";
import { createJourneyHost } from "./journey-play.js";
import { findGrudge } from "./go-grudge.js";
import { pinView } from "./pin.js";
import { LevelStore } from "./level.js";

import { THRESHOLDS, freshMoments, judge, mustDone } from "./moments.js";
import { aidedBy, type Ply } from "./plies.js";
import { Records, type GameRecord } from "./records.js";
import { Seals } from "./seals.js";

import { foldTurn } from "./go-moments.js";
import { goContextLine, goStateText } from "./go-talk-text.js";

import { xqUndo } from "./xiangqi.js";

import { xqContextFull, xqContextLine, xqRound } from "./xiangqi-talk-text.js";

import { PikaManager, cleanPikaConfig, findPikafish, type PikaConfig, type SpawnFn, type Timers } from "./pikafish.js";
import { RapfiManager, cleanRapfiConfig, findRapfi, type RapfiConfig } from "./rapfi.js";
import { loadStyle, missedOf, notesLines } from "./style-notes.js";
import { AlbumStore } from "./album.js";
import { bondQ3 } from "./bond-q3.js";

import { talkHost, type PluginTalkRequest, type TalkHost } from "./talk-host.js";
import { LEVEL_NAME, contextFull, contextLine, stateText, ADAPT_STYLE } from "./talk-text.js";
import type { ToPage } from "./protocol.js";
import { WINDOW, SOURCE, type GameId, type AdaptGame, isGame } from "./consts.js";
import { type FromPage, cleanText, gameOfTag, parse } from "./protocol.js";
import { type GameEnd, loadStats } from "./stats.js";
import { loadPrefs } from "./prefs.js";
import type { AdaptLive, Live } from "./live.js";
import { GUIDE_HOW, askText, momentText } from "./ask-text.js";
import { createSavesHost } from "./saves-host.js";
import { createSealHost } from "./seal-host.js";
import { createReviewHost } from "./review-host.js";
import { createGoHost } from "./go-host.js";
import { createXiangqiHost } from "./xiangqi-host.js";
import { createAdaptHost } from "./adapt-host.js";
import { createAftermathHost } from "./aftermath-host.js";
import { createBondOpening } from "./bond-opening.js";
import { createPrimerHost } from "./primer-host.js";
import { createContestHost } from "./contest-host.js";
import { createGoReviewHost } from "./go-review-host.js";
import { createXqReviewHost } from "./xq-review-host.js";
import type { ActivateState, Settled } from "./state.js";
import type { Ctx } from "./ctx.js";

// ── 顶层的常量、消息校验、胜负、偏好在 consts.ts、protocol.ts、stats.ts、prefs.ts ──

export function activate(
  cirra: CirraHost,
  opts: {
    rng?: () => number;
    now?: () => number;
    spawn?: SpawnFn | null;
    timers?: Timers;
    /**
     * 存档、棋谱（象棋、围棋）、棋谱本导出时顺手交给你的（单独运行：浏览器下载）；不给就只写进数据文件夹的 exports/
     * （docs/standalone.md §16、§18）。
     */
    saveFile?: (name: string, text: string) => void;
    /** 同上，桌面版：弹「另存为」写到你选的地方（给了就不用 saveFile；exports/ 照旧写，docs/standalone.md §19、src/hand-out.ts）。 */
    saveAs?: SaveAs;
    /**
     * 能不能开调试模式（默认能）。给 false（单独运行、地址没带 ?debug，docs/standalone.md §21）：设置里不出调试开关，
     * 存档里开着的也当关着，页面发来的调试设置不认。
     */
    debug?: boolean;
    /** 导入以后马上重开（单独运行：重开页面）；不给就等下次插件起来（Cirra 里重开一次）。 */
    reload?: () => void;
    /** 写进导出的包里（只是看的）。 */
    version?: string;
  } = {},
) {
  const S = {} as ActivateState;

  // ── 读存档、建各个 store、共用的状态 S 和 ctx ─────────────────────────────
  const rng = opts.rng ?? Math.random;
  const now = opts.now ?? Date.now;
  // 存档导入（docs/standalone.md §16）：上次放进来等着换的，先换掉（这时各处的存档还没读）
  let importedNow: Extract<ApplyResult, { done: true }> | null = null;
  try {
    const r = applyPendingImport(cirra.data.dir, now());
    if (r.done) importedNow = r;
    else if ("bad" in r) cirra.problems.report("saves-import", `导入的存档没换上：${r.bad}`, "现在的存档没动");
  } catch (e) {
    cirra.log.warn("导入的存档没换上", e);
    cirra.problems.report("saves-import", `导入的存档没换完：${e instanceof Error ? e.message : String(e)}`, "原来的备份在数据文件夹的 backups 里");
  }
  const file = cirra.data.path("stats.json");
  const prefsFile = cirra.data.path("prefs.json");
  const styleFile = cirra.data.path("style.json");
  /**
   * 胜负、设置、棋风笔记、象棋引擎的设置这四个老文件：读不出来的先改名放到一边、⚠ 一行，再用默认的
   * （以前是静默用默认的，下一次存就把读不出来的那份盖掉了）。存的时候先写临时文件再改名；存不了 ⚠ 一行，存成了去掉。
   */
  const oldFile = (key: string, path: string, what: string) => {
    const aside = asideIfBad(path, now);
    if (aside) cirra.problems.report(key, `${what}（${basename(path)}）读不出来，从头开始记`, `原来的放在 ${basename(aside)}`);
    let failed = false;
    return (value: unknown, space: number) => {
      try {
        writeJsonAtomic(path, value, space);
        if (failed) cirra.problems.clear(key);
        failed = false;
      } catch (e) {
        failed = true;
        cirra.log.warn(`${what}没存上`, e);
        cirra.problems.report(key, `${what}存不了：${e instanceof Error ? e.message : String(e)}`, "看看数据文件夹能不能写");
      }
    };
  };
  const writeStats = oldFile("stats", file, "胜负");
  const writePrefs = oldFile("prefs", prefsFile, "设置");
  const writeStyleFile = oldFile("style", styleFile, "棋风笔记");
  S.stats = loadStats(file);
  S.prefs = loadPrefs(prefsFile);
  const debuggable = opts.debug !== false;
  if (!debuggable) S.prefs.debug = { ...DEBUG_OFF };
  S.style = loadStyle(styleFile);
  const records = new Records(cirra.data.path("records"), { rng, now, onError: (e) => cirra.log.warn("对局记录没写上", e) });
  // 封盘（docs/board-games-ui.md U2）：seals.json 存页面摆回来用的样子、记录 id、开局那一条；放下、接着、重建在 src/seal-host.ts
  const seals = new Seals(cirra.data.path("seals.json"), { report: (text, hint) => cirra.problems.report("seals", text, hint), clear: () => cirra.problems.clear("seals"), now });
  /** 现在下着的这一局的开局那一条（重建用）、页面最近报的样子（关窗时封起来用）。 */
  S.activeStart = null;
  S.activeSnap = null;
  /** Cirra 重开以后重建封着的那一局：照开局那一条再开一次、把下过的几手摆回去；这时她不说话、记录不重写。 */
  S.replaying = null;
  // 棋缘（docs/board-games/bond.md §3.6）：读不出来的放到一边、⚠ 一行；存不了也 ⚠
  const problem = (key: string) => ({
    report: (text: string, hint?: string) => cirra.problems.report(key, text, hint),
    clear: () => cirra.problems.clear(key),
  });
  // 棋缘到了新阶段：报给她（接口 1.37，src/deeds.ts；老 Cirra 没有就不报）
  let stageDeeds: () => void = () => {};
  const bond = new BondStore(cirra.data.path("bond.json"), { ...problem("bond"), now, warn: (t) => cirra.log.warn(t), saved: () => stageDeeds() });
  // 调试模式（src/access.ts）：能不能用某样只问 access()；开着时拿住棋缘（不涨、不升段）、不报事迹、对局记录标「调试」
  // 没有模型（宿主没给 games.talk，单独运行）：棋缘藏起来（docs/standalone.md §15）。Cirra 里（接口 1.31 起一直给）照旧
  const access = () => accessOf(bond.data, S.prefs.debug, { noModel: !talk.available });
  bond.hold(S.prefs.debug.on);
  // 旧存档没有 seenNew：已经开了的花样算看过（只有以后新解锁的才自动展开细则、带小点）；有 prefs.json 的顺手存上
  if (!S.prefs.seenNew) {
    S.prefs.seenNew = seedSeenNew(bond.data);
    if (existsSync(prefsFile)) savePrefs();
  }
  /** 报事迹走这个：调试模式开着时没有 deeds（什么都不报）。 */
  const deedHost: DeedHost = {
    get deeds() {
      return S.prefs.debug.on ? undefined : cirra.deeds;
    },
    log: cirra.log,
  };
  stageDeeds = stageWatcher(deedHost, () => bond.data);
  const ledger = new LedgerStore(cirra.data.path("ledger.json"), { ...problem("ledger"), now });
  // 「跟着你」的水平分（docs/adaptive-level.md §3.7）：读不出来的放一边、⚠ 一行、从对局记录重新补算
  const levels = new LevelStore(cirra.data.path("level.json"), { ...problem("level"), now });
  // 启蒙的进度（docs/primer.md §7.1）：读不出来的放一边、⚠ 一行
  const primer = new PrimerStore(cirra.data.path("primer.json"), { ...problem("primer"), now });
  // 五子棋「残局」（R1，src/puzzle.ts）：做到第几档、做过哪几道
  const puzzles = new PuzzleStore(cirra.data.path("puzzles.json"), { ...problem("puzzles"), now });
  // 游历（R2，src/journey.ts）：正在走的一趟、最近 50 趟、局外的
  const journeyStore = new JourneyStore(cirra.data.path("journey.json"), { ...problem("journey"), now });
  // 象棋的游历（R3）：一种棋一份（§4.1「同时每种棋最多一趟在走」）
  const journeyXqStore = new JourneyStore(cirra.data.path("journey-xiangqi.json"), { ...problem("journey"), now });
  // 围棋的游历（R4）
  const journeyGoStore = new JourneyStore(cirra.data.path("journey-go.json"), { ...problem("journey"), now });
  // 一盘下完以后（src/aftermath.ts）：最近一局、连着谁赢、回到桌面那句今天说了几次
  const aft = new after.AftermathStore(cirra.data.path("aftermath.json"), { ...problem("aftermath"), now });
  /** 正在学的那一课：核过的每一道、第 3 次错叫过模型没有（一课最多一次）。 */
  /** 每种棋下一局「跟着你」用哪一级、是不是试探局、指导里她落子用哪一级（插件定，开局前推给页面）。 */
  const plans: Partial<Record<AdaptGame, { rung: string; probe: boolean; first: boolean; guide: string | null }>> = {};
  const talk: TalkHost = talkHost(cirra, {
    level: () => S.prefs.talkLevel,
    setLevel: (l) => {
      S.prefs.talkLevel = l;
      savePrefs();
    },
    say: (line) => pickLine(line.kind, line.values, rng)?.say,
    warn: (what, e) => cirra.log.warn(what, e),
  });
  S.ready = false;
  /** 光影：小窗开着时在听天气（src/sky.ts），关了叫它停。 */
  let stopSky: (() => void) | null = null;
  /** 页面还没准备好时来的「开一局」（tag：聊天里对上的那个标签，接口 1.27）。 */
  let pending: { by: PluginGameStart["by"]; game?: GameId } | null = null;
  S.live = null;
  S.goLive = null;
  /** 正在下的一盘象棋（X1：规则、台词、记录）。 */
  S.xqLive = null;
  /** 页面在看以前的局、复盘（这时不给主线局面）。 */
  S.viewingLive = true;
  let seq = 0;
  /**
   * 你在侧边栏问的、点的（提示、为什么、这步怎么样、打的一句）还没回完的那一句（不然前一句还在念，新问的一句要排在它后面）：再问一句就停掉它（主线停掉那次生成，不再念），小窗里已经出的字留着。
   */
  let asking: { cancel(): void; superseded: boolean } | null = null;
  /** 今天已经说过「今天说太多啦」（本机日期）。 */
  let tiredOn = "";
  // 水平突变的下滑由头（docs/adaptive-level.md §6.1）：这一局什么时候开的、开局说没说「好久没下了」；这一阵连着下了几盘（隔不到 10 分钟算连着，几种棋一起算）
  S.gameStart = 0;
  S.openedAway = null;
  /** 复盘里还在等的那一句（换了一步、问了新的，没出字的撤掉）。 */
  /** 这一局记不记进对局记录（换一手接着下的不记）。 */
  const recording = () => !S.replaying && !S.live?.branch && !S.xqLive?.branch && !S.goLive?.branch;
  /** 开一局的对局记录；重建封着的那一局时接着原来那一份。 */
  const beginRecord = (meta: Parameters<Records["begin"]>[0]) => {
    if (S.replaying && records.resume(S.replaying.recordId)) return;
    records.begin({ ...meta, ...(S.prefs.debug.on ? { debug: true as const } : {}) });
  };

  cirra.notifications.addSource({
    id: SOURCE,
    label: "棋枰",
    lines: LINE_KINDS,
    defaultLevel: "speak",
    // 下棋的话过了就没意义：忙的时候不攒
    whenBusy: "drop",
  });

  // ── 推给页面、外部引擎（Pikafish、Rapfi）、推成绩和棋缘 ─────────────────────────────
  const post = (data: ToPage) => cirra.windows.post(WINDOW, data);
  /** 各块都要的那十几样（src/ctx.ts）；定义在后面的用箭头包一层，建的时候不碰它们。 */
  const ctx: Ctx = {
    cirra,
    post,
    now,
    rng,
    S,
    records,
    talk,
    access,
    bond,
    ledger,
    saveBond: () => saveBond(),
    saveLedger: () => saveLedger(),
    sendBond: () => sendBond(),
    sayLine: (...a) => sayLine(...a),
    speak: (req, extra) => speak(req, extra),
    pushContext: () => pushContext(),
  };
  // 象棋引擎（X4，src/pikafish.ts）：你自己装的 Pikafish；设置存在 engine.json，用到时才起
  const engineFile = cirra.data.path("engine.json");
  let engineFound: string[] | null = null;
  const isFile = (p: string) => {
    try {
      return statSync(p).isFile();
    } catch {
      return false;
    }
  };
  const pika = new PikaManager({
    spawn:
      opts.spawn === null
        ? () => {
            throw new Error("这里起不了别的程序");
          }
        : (opts.spawn ?? ((exe, args, o) => spawn(exe, args, o))),
    ...(opts.timers ? { timers: opts.timers } : {}),
    platform: process.platform,
    isFile,
    dirname: pathDirname,
    cpus: cpus().length,
    log: (t) => cirra.log.warn(t),
    // 小窗开着才报（关着时开局会再报一次）
    onState: () => S.ready && sendEngine(),
  });
  activePika = pika;
  const programs = opts.spawn !== null;
  const sendEngine = () => post({ type: "xq-engine", state: pika.state, config: pika.config, programs, ...(engineFound ? { found: engineFound } : {}) });
  const writeEngine = oldFile("engine", engineFile, "象棋引擎的设置");
  const saveEngine = () => writeEngine(pika.config, 2);
  {
    let raw: unknown = null;
    try {
      if (existsSync(engineFile)) raw = JSON.parse(readFileSync(engineFile, "utf8"));
    } catch {
      raw = null;
    }
    void pika.configure(cleanPikaConfig(raw), false);
  }
  /** 改引擎设置（页面的「象棋引擎」那一块）：存下来、马上检查一遍。 */
  function engineSet(c: Partial<PikaConfig>) {
    void pika.configure({ ...pika.config, ...c }, true);
    saveEngine();
    sendEngine();
  }
  function engineFind() {
    engineFound = findPikafish({ platform: process.platform, env: process.env, isFile, join: pathJoin });
    if (engineFound.length && !pika.config.path) return engineSet({ path: engineFound[0], on: true });
    sendEngine();
  }
  // 五子棋引擎（src/rapfi.ts）：你自己装的 Rapfi，只做分析（复盘、争一手）；设置存在 gomoku-engine.json，用到时才起
  const gmEngineFile = cirra.data.path("gomoku-engine.json");
  let gmFound: string[] | null = null;
  const rapfi = new RapfiManager({
    spawn:
      opts.spawn === null
        ? () => {
            throw new Error("这里起不了别的程序");
          }
        : (opts.spawn ?? ((exe, args, o) => spawn(exe, args, o))),
    ...(opts.timers ? { timers: opts.timers } : {}),
    platform: process.platform,
    isFile,
    dirname: pathDirname,
    cpus: cpus().length,
    log: (t) => cirra.log.warn(t),
    onState: () => S.ready && sendGmEngine(),
  });
  activeRapfi = rapfi;
  const sendGmEngine = () => post({ type: "gm-engine", state: rapfi.state, config: rapfi.config, programs, ...(gmFound ? { found: gmFound } : {}) });
  const writeGmEngine = oldFile("gomoku-engine", gmEngineFile, "五子棋引擎的设置");
  {
    let raw: unknown = null;
    try {
      if (existsSync(gmEngineFile)) raw = JSON.parse(readFileSync(gmEngineFile, "utf8"));
    } catch {
      raw = null;
    }
    void rapfi.configure(cleanRapfiConfig(raw), false);
  }
  /** 改五子棋引擎设置（「对手」页的「五子棋引擎」那一块）：存下来、马上检查一遍。 */
  function gmEngineSet(c: Partial<RapfiConfig>) {
    void rapfi.configure({ ...rapfi.config, ...c }, true);
    writeGmEngine(rapfi.config, 2);
    sendGmEngine();
  }
  function gmEngineFind() {
    gmFound = findRapfi({ platform: process.platform, env: process.env, list: (d) => readdirSync(d), isFile, join: pathJoin });
    if (gmFound.length && !rapfi.config.path) return gmEngineSet({ path: gmFound[0]!, on: true });
    sendGmEngine();
  }
  function rapfiAsk(m: Extract<FromPage, { type: "gm-rapfi" }>) {
    void rapfi
      .analyze({ moves: m.moves, renju: m.renju, ...(m.ms ? { ms: m.ms } : {}) })
      .then((r) => post({ type: "gm-rapfi", id: m.id, raw: r?.raw ?? null, engine: r?.engine ?? null }))
      .catch(() => post({ type: "gm-rapfi", id: m.id, raw: null, engine: null }));
  }
  function pikaAsk(m: Extract<FromPage, { type: "xq-pika" }>) {
    void pika
      .analyze({ startFen: m.fen, moves: m.moves, ...(m.ms ? { ms: m.ms } : {}), purpose: m.purpose })
      .then((r) => post({ type: "xq-pika", id: m.id, raw: r?.raw ?? null, engine: r?.engine ?? null }))
      .catch(() => post({ type: "xq-pika", id: m.id, raw: null, engine: null }));
  }
  const sendStats = () => post({ type: "stats", stats: S.stats });
  /** 「她和你」页：一句话、她记下的事、最近解锁的（不写数）。 */
  /** 能不能用某样（src/access.ts）：页面照这个开关花样、游历入口，挂「调试」印；页面不自己算。 */
  const sendAccess = () => post({ type: "access", access: accessView(access(), S.prefs.debug, debuggable) });
  /** 调试页「升品 / 降品」临时指定的品（只在内存里；关掉调试就清）。 */
  S.debugPin = {};
  const sendBond = () => {
    post({ type: "bond", bond: bondView(bond.data), items: ledgerView(ledger.data, (at) => stageAt(bond.data, at)), openings: openingsView(bond.data.openings), pins: pinView(levels.data, S.prefs.debug.on ? S.debugPin : {}) });
    sendAccess();
  };
  const sendLeft = () => post({ type: "left", left: talk.left(), available: talk.available });
  // 棋缘 Q2（src/bond-play.ts）：学你、开局起名、赌注、解锁的玩法和话题
  const q2 = bondPlay({
    bond,
    access,
    ledger,
    records,
    prefs: () => S.prefs,
    post,
    sayLine: (id, values) => sayLine(id, values),
    youSaid: (text) => {
      if (recording()) records.addTalk({ turn: turnNow(), who: "you", via: "sidebar", text });
      post({ type: "her", id: `l${++seq}`, kind: "you-said", text, via: "you", done: true, turn: turnNow(), you: true });
    },
    last: () => {
      const l = aft.data.last;
      return l && l.mode === "play" ? { result: l.result, close: l.finale === "she-won-close" } : null;
    },
    now,
    log: (t) => cirra.log.warn(t),
    // 赌「题字」：本子里已经有这一页就写上（还没收的，收的时候从赌注记录里带上）
    ink: (rec, ink) => {
      if (album.has(rec)) album.setInk(rec, ink);
    },
  });
  q2.onBond = () => sendBond();
  // 棋缘 Q3（src/bond-q3.ts）：棋谱本、写进她的长期记忆、小结带棋缘的事、邀约
  const album = new AlbumStore(cirra.data.path("album.json"), cirra.data.path("album"), { ...problem("album"), now, onError: (e) => cirra.log.warn("棋谱本没写上", e) });
  const q3 = bondQ3({
    bond,
    access,
    ledger,
    records,
    album,
    prefs: () => S.prefs,
    post,
    talk: (req) =>
      talk.talk(req).done.then(
        (r) => (r.status === "said" ? r.text : null),
        () => null,
      ),
    sayLine: (id, values) => sayLine(id, values),
    last: () => aft.data.last,
    path: (name) => cirra.data.path(name),
    handOut: (files, done) => handOut(files, opts, done),
    onBond: () => sendBond(),
    // 收进棋谱本：报一件小事（接口 1.37，src/deeds.ts；老 Cirra 不报）
    onAlbumAdded: (p) => reportAlbum(deedHost, p),
    now,
    log: (t) => cirra.log.warn(t),
  });
  /** 这一盘赌了什么（终局结算之前看）。 */
  const betNow = () => (bond.data.wager.cur ? STAKE_TEXT[bond.data.wager.cur.stake].what : null);
  /** 下过几盘象棋（第一次选象棋时要不要问「会下吗」）。 */
  const xqPlayed = () => {
    const x = S.stats.xiangqi;
    return !!x && Object.values(x.levels).some((v) => v.you + v.her + v.draw > 0);
  };
  /** 下过几盘围棋。 */
  const goPlayed = () => Object.values(S.stats.go ?? {}).some((g) => g && Object.values(g.levels).some((v) => v.you + v.her + v.draw > 0));
  /** 启蒙的进度、要不要问「会下吗」：不给 game 就两种都发。 */
  const sendPrimer = (game?: PrimerGame) => {
    for (const g of game ? [game] : (["xiangqi", "go"] as const)) {
      const played = (g === "go" ? goPlayed() : xqPlayed()) || records.list(0, 200).rows.some((r) => r.game === g);
      post({ type: "primer", game: g, view: primerView(primer.data, g), needAsk: primerNeedAsk(primer.data, g, played) });
    }
  };
  const save = () => writeStats(S.stats, 2);
  function savePrefs() {
    writePrefs(S.prefs, 2);
  }
  const turnNow = () => S.live?.view.moves.length ?? S.goLive?.view.moves.length ?? S.xqLive?.game.moves.length ?? 0;

  // ── 她说话：台词、叫模型、节奏、对局里的事 ─────────────────────────────
  /** 说一句台词（pet.react），回她实际说的；记进对局记录、写进侧边栏。face：换掉台词自己的表情、时刻（终局照 finale.ts 的表）。 */
  const sayLine = (id: string, values?: Record<string, string | number>, kind = id, record = true, face?: Face, lead?: string): string | null => {
    if (S.replaying) return null;
    // 常用的几种按棋缘换档（lines.ts 的 tierLine）；记进对局记录的 kind 不变
    id = tierLine(id, after.toneOf(access().stage));
    const line = pickLine(id, values, rng);
    if (!line) return null;
    const said = talk.react({ line: { kind: line.kind, values: values ?? {} }, say: line.say, emotion: face?.emotion ?? line.emotion, moment: face ? face.moment : line.moment });
    if (said.said === null) return null;
    if (record && recording()) records.addTalk({ turn: turnNow(), who: "her", via: said.via === "model" ? "model" : said.via, kind, text: said.said });
    post({ type: "her", id: `l${++seq}`, kind, text: said.said, via: said.via, done: true, turn: turnNow(), ...(lead ? { lead } : {}) });
    return said.said;
  };

  const pushContext = () => {
    if (S.xqLive) {
      if (S.xqLive.over || !S.viewingLive) return talk.setContext(null);
      const v = xqView(S.xqLive);
      return talk.setContext({ line: xqContextLine(v), full: xqContextFull(v), turn: xqRound(v, v.moves.length) });
    }
    if (S.goLive) {
      if (S.goLive.over || !S.viewingLive) return talk.setContext(null);
      const v = S.goLive.view;
      return talk.setContext({ line: goContextLine(v), full: goStateText(v), turn: foldTurn(v.moves.length, v.size) });
    }
    if (!S.live || S.live.over || !S.viewingLive) return talk.setContext(null);
    talk.setContext({ line: contextLine(S.live.view), full: contextFull(S.live.view), turn: S.live.view.moves.length });
  };

  /**
   * 叫她说一句（主线管叫不叫模型）。onEnd 拿到她实际说的（没说是 null）。
   * 开局、关键时刻（extra.moment）照 src/talk-pace.ts 管时机：同时只留最新的一句；关键时刻说的那一手（extra.at，默认现在）
   * 已经过去了不说，你下得快时不要紧的不说、要紧的直接说台词；先垫的那句用这个时刻自己的台词（不垫主线通用的「嗯……」）。
   */
  function speak(
    req: Omit<PluginTalkRequest, "onText">,
    extra: { moment?: boolean; at?: number; question?: { text: string; via: "sidebar" }; onEnd?: (text: string | null) => void; see?: { recordId: string; turn: number }; lead?: string } = {},
  ) {
    if (S.replaying) return;
    const id = `t${++seq}`;
    // 围棋、象棋报给主线的是折算手数、回合数（节奏），小窗、对局记录里写真的手数、步数
    const turn = S.goLive || S.xqLive ? turnNow() : (req.turn ?? turnNow());
    const game = S.live;
    const xq = S.xqLive;
    const holder: { pending: TalkMark | null; yours?: number[]; lineAt?: number } | null = S.live ?? S.xqLive ?? S.goLive;
    const paced = !!holder && (extra.moment || req.kind === "opening");
    const weight = req.kind === "moment" && req.weight === "must" ? "must" : "normal";
    // 这一手走完已经说过一句（将军、被将、吃子）：关键时刻不再说（一个时刻只说一句）；要紧的那句当作说过了
    if (paced && extra.moment && holder!.lineAt === (extra.at ?? turn)) {
      extra.onEnd?.(null);
      return;
    }
    if (paced && extra.moment) {
      const plan = planMoment(holder!, { weight, turn: extra.at ?? turn }, turnNow());
      if (plan === "skip") return;
      if (plan === "line") {
        // 你下得快：要紧的这句不等模型，马上说台词（sayLine 自己按棋缘换档、记进对局记录）
        const fb = req.fallback;
        if (fb && "kind" in fb) sayLine(fb.kind, fb.values);
        else if (fb) talk.react({ say: fb.say, ...(req.emotion ? { emotion: req.emotion } : {}) });
        return;
      }
    }
    // 「跟着你」：别说难度、档、让你，别报数（§4.4）
    const adaptOn = S.xqLive ? S.xqLive.mode === "play" && !!S.xqLive.adapt : S.goLive ? S.goLive.mode === "play" && !!S.goLive.adapt : S.live?.view.mode === "play" && S.live.view.level === "adaptive";
    if (adaptOn && !(req.style ?? "").includes(ADAPT_STYLE)) req = { ...req, style: (req.style ?? "") + ADAPT_STYLE };
    // 对弈里（不是指点局）她自己开口的只说短反应（src/voice.ts 的 playTalk）
    const modeNow = S.xqLive ? S.xqLive.mode : S.goLive ? S.goLive.mode : S.live?.view.mode;
    if (modeNow === "play") req = playTalk(req);
    // 她的口气（src/voice.ts）：每句带上，开局、关键时刻收短，退回的台词按棋缘换档
    req = withVoice(req, access().stage);
    // 关键时刻不垫（一个时刻只说一句：原来先垫这个时刻的台词、模型那句跟在后面，说两句）；叫不了模型时说 fallback 那句
    if (req.kind === "moment" && req.filler === undefined) req = { ...req, filler: false };
    const mark: TalkMark = { cancel: () => h.cancel(), turn: extra.at ?? turn, kind: req.kind === "opening" ? "opening" : "moment", weight };
    // 开局的官话：小窗先写它，三个点跳着，她的话接在后面
    const lead = extra.lead ? { lead: extra.lead } : {};
    post({ type: "her", id, kind: req.kind, thinking: true, turn, ...lead });
    // 先撤掉还没说完的旧的那句（同时只留最新的一句；主线那边旧的在排、在生成都会停，不冒气泡）
    if (paced) dropTalk(holder);
    // 再问一句：还没回完的上一问停掉（同时只等最新的一问）
    if (extra.question && asking) {
      asking.superseded = true;
      asking.cancel();
      asking = null;
    }
    const h = talk.talk({
      ...req,
      onText: (delta) => {
        post({ type: "her", id, kind: req.kind, delta, turn });
      },
    });
    if (paced) beginTalk(holder!, mark);
    const ask = extra.question ? { cancel: () => h.cancel(), superseded: false } : null;
    if (ask) asking = ask;
    void h.done.then(
      (r) => {
        finishTalk(holder, mark);
        if (ask && asking === ask) asking = null;
        if (r.status === "fallback" && r.reason === "rate" && extra.question) {
          post({ type: "slow", id, text: extra.question.text, line: pickLine("ask-slow", {}, rng)?.say ?? "慢一点" });
          return;
        }
        const rec = xq ? xq === S.xqLive : game === S.live && !game?.branch && (!!game || !!S.goLive);
        if (extra.question && rec) records.addTalk({ turn, who: "you", via: "sidebar", text: extra.question.text });
        const text = r.status === "said" ? r.text : r.status === "fallback" ? (r.text ?? null) : null;
        const via = r.status === "said" ? "model" : "line";
        if (text && rec) records.addTalk({ turn, who: "her", via, kind: req.kind, text });
        // 撤掉的（过时了）：小窗里已经出的半句也收掉（dropped）
        // 被你的下一问顶掉的：已经出的字留在小窗里（不 dropped）；过时撤掉的照旧收掉
        post({ type: "her", id, kind: req.kind, text, via, done: true, turn, ...(r.status === "fallback" ? { reason: r.reason } : {}), ...(r.status === "cancelled" && !ask?.superseded ? { dropped: true } : {}), ...(extra.see && text ? { see: extra.see } : {}), ...lead });
        if (r.status === "fallback" && r.reason === "day") tired();
        sendLeft();
        extra.onEnd?.(text);
      },
      () => post({ type: "her", id, kind: req.kind, text: null, done: true, turn }),
    );
    return h;
  }

  /**
   * 开局只说一句（原来先说台词、再叫 opening，每局开头她都说两句）：
   * 要你答的、得原话说的（问换不换「跟着你」、让不让子，赌输了「欠一句」，ask）只说那句台词、不叫模型；
   * 别的叫 opening，那句台词当退路（棋缘要提的事、引诗的退路优先），叫不了模型、被限住时说它。
   */
  function openWith(line: { id: string; values?: Record<string, string | number>; ask: boolean }, req: Omit<PluginTalkRequest, "onText">, onEnd?: (text: string | null) => void, lead?: string) {
    // 没有 games.talk（旧主线、单独运行）：直接说台词（同时记进对局记录、写进小窗）
    if (line.ask || !talk.available) {
      sayLine(line.id, line.values, line.id, true, undefined, lead);
      return;
    }
    speak({ ...req, fallback: req.fallback ?? { kind: line.id, values: line.values ?? {} } }, { ...(onEnd ? { onEnd } : {}), ...(lead ? { lead } : {}) });
  }

  /**
   * 终局也只说一句（原来先说输赢那句台词、再叫 ending「接着刚才那句说」）：
   * 她的表情、动作（finale.ts 的表）马上做（不说话），叫 ending，输赢那句台词当退路；
   * 出师、升品、水平突变、关键一手有自己的退路时用那句（输赢盘面上写着；关键一手那句带「看那一手」）。
   * 没有 games.talk 又没有别的要说：直接说输赢那句。
   */
  function endWith(line: { id: string; values: Record<string, string | number> }, face: Face, req: Omit<PluginTalkRequest, "onText">, extra: Parameters<typeof speak>[1] = {}) {
    if (S.replaying) return;
    if (!talk.available && !req.fallback) {
      sayLine(line.id, line.values, undefined, true, face);
      return;
    }
    talk.react({ emotion: face.emotion, ...(face.moment ? { moment: face.moment } : {}) });
    speak({ ...req, fallback: req.fallback ?? { kind: line.id, values: line.values } }, extra);
  }

  function tired() {
    // 「今天说累了」说的是主线每天的上限：没有模型（单独运行）时没有这回事，不说（docs/standalone.md §13）
    if (!talk.available) return;
    const day = new Date(now()).toDateString();
    if (tiredOn === day) return;
    tiredOn = day;
    // 一局完了（复盘里）用完的：不记进那一局
    sayLine("talk-tired", undefined, "talk-tired", !!S.live && !S.live.over);
  }

  const notes = () => notesLines(S.style);

  function onPly(ply: Ply) {
    if (!S.live || S.live.over) return;
    const view = S.live.view;
    if (ply.turn > view.moves.length || view.moves[ply.turn - 1] !== ply.cell) return; // 悔过棋、过时的
    view.plies[ply.turn - 1] = ply;
    if (recording()) records.scoreMove(ply.turn, ply.score, ply.diff, !!ply.only);
    pushContext();
    adaptCheck();
    // 指导（§3.9）：你最近一手（这一手是你的就是这一手）用没用帮助
    const guide = view.mode === "guide";
    const yourTurn = ply.by === "you" ? ply.turn : ply.turn - 1;
    const aided = guide && aidedBy(view.help?.[yourTurn - 1]);
    if (guide && ply.by === "you") {
      const help = view.help?.[ply.turn - 1] ?? [];
      // 被拦下以后收回、改下的这一手没问题
      if (help.includes("retracted") && (ply.diff ?? 0) < THRESHOLDS.blunder) S.live.guideFacts.fixed++;
      // 用了帮助，挡掉了她的必胜
      if (aided && ply.before <= -100 && ply.score > -100) S.live.guideFacts.hint = true;
    }
    // 亲手下：她在罚你，一路不说话
    if (S.live.hand) return;
    const m = judge(ply, view.plies, S.live.moments, { guide, aided });
    if (!m) return;
    if (m.id === "you-blunder") {
      S.live.blunders++;
      const miss = missedOf(view.plies[ply.turn - 2], ply);
      if (miss) S.live.missed.push(miss);
    }
    if (m.id === "you-good") {
      S.live.goods++;
      if (guide) S.live.guideFacts.ownGood = true;
    }
    // 前一句还没说完：speak 里按 talk-pace 定（新的顶掉旧的；要紧的不让不要紧的顶掉）
    const { event, style: how } = momentText(m, view, ply);
    const turn = ply.turn;
    const moments = S.live.moments;
    speak(
      {
        kind: "moment",
        weight: m.weight,
        turn,
        state: stateText(view, { at: turn, notes: notes() }),
        event,
        style: how,
        maxChars: 60,
        ...(m.line ? { fallback: { kind: m.line } as PluginReactionLine } : {}),
      },
      { moment: true, onEnd: () => m.weight === "must" && mustDone(moments, turn) },
    );
  }

  // ── 「跟着你」（src/adapt-host.ts，docs/adaptive-level.md §3、§4）────────────
  const adaptHost = createAdaptHost({ ...ctx, levels, plans, recording, notes, xqNotes: () => xqNotes(), xqView: (x) => xqView(x), deepKey: (id, plies, unit) => deepKey(id, plies, unit) });
  const { sendPlan, adaptCheck, rungUsed, dropDeep, forgetDeep, levelEnd, debugPinStep, takePin, deepResult, noteRun, shiftEnd } = adaptHost;

  // ── 开局（五子棋在这里开；围棋、象棋转给 startGo、startXiangqi）─────────────────────────────
  function startGame(m: Extract<FromPage, { type: "game-start" }>) {
    if (!m.from) {
      S.gameStart = now();
      S.openedAway = null;
      S.activeStart = m;
      S.activeSnap = null;
      // 在封着的那种棋上开了新局（页面确认过一次）：封着的那盘作废（记录里还是「没下完」）
      if (!S.replaying) dropSeal(m.game);
    }
    dropTalk(S.live);
    dropTalk(S.goLive);
    S.goLive = null;
    S.xqLive = null;
    stopReview();
    // 上一局的局后深算还没算完：放弃（浅的那份留着）
    dropDeep();
    if (m.game === "go") return startGo(m);
    // 五子棋：填了 Rapfi 还没检查过的，趁开局检查一遍（复盘时就能用）
    if (m.game !== "xiangqi") rapfi.wake();
    if (m.game === "xiangqi") {
      pika.wake();
      return startXiangqi(m);
    }
    const herColor = m.herColor === "black" ? "black" : "white";
    const you = herColor === "black" ? "white" : "black";
    // 「跟着你」：这局照插件推给页面的那一级（页面说它用的是哪一级）；试探局第一局开局说「先看看你怎么下」
    const adaptive = !!m.adaptive && m.mode === "play" && !m.from;
    if (adaptive && !plans.gomoku) sendPlan("gomoku");
    const plan = plans.gomoku;
    const first = adaptive && !!plan?.first;
    const adapt: AdaptLive | undefined = adaptive
      ? { probe: !!plan?.probe, segments: [{ rung: m.rung ?? plan!.rung, from: 1 }], done: [], switches: 0, pending: null, raised: false }
      : undefined;
    S.live = {
      view: {
        mode: m.mode,
        level: adaptive ? "adaptive" : m.level,
        you,
        moves: m.from ? [...m.from] : [],
        plies: [],
        help: [],
        ...(adapt ? { adapt: { probe: adapt.probe } } : {}),
      },
      herColor,
      moments: freshMoments(),
      missed: [],
      blunders: 0,
      goods: 0,
      intercepts: 0,
      guideFacts: { fixed: 0, hint: false, ownGood: false },
      pending: null,
      over: false,
      undoSaid: false,
      branch: !!m.from,
      ...(m.hand ? { hand: true } : {}),
      ...(adapt ? { adapt } : {}),
    };
    S.viewingLive = true;
    if (m.from) {
      // 换一手：不开记录、不叫开局那一句（省着今天的句数），说一句台词就开始
      pushContext();
      // 亲手下：她开口一句就不再说话（结果比完了页面报 contest）
      sayLine(m.hand ? "contest-hand-open" : "try-open", { turn: m.from.length + 1 });
      sendLeft();
      return;
    }
    beginRecord({ mode: m.mode, level: S.live.view.level, you, ...(adapt ? { rungs: adapt.segments.map((x) => ({ ...x })), ...(adapt.probe ? { probe: true as const } : {}) } : {}) });
    post({ type: "record-id", id: records.current?.id });
    pushContext();
    // 开局只说一句（openWith）：叫 opening（带棋风笔记、棋缘），挑好的那句台词当退路；问换不换「跟着你」、「欠一句」的只说那句台词
    // 隔了两周以上：开局那句台词换成「好久没下了」
    const b = bondOpening("gomoku", { mode: m.mode, handicap: false });
    S.openedAway = b.away;
    // 老玩家（选过难度的）：第一次开对弈时她问一句要不要换「跟着你」，设置里那一档点一下（§4.6）
    const offer = !b.away && !adaptive && m.mode === "play" && S.prefs.level !== "adaptive" && !S.prefs.adaptOffered;
    if (offer) {
      S.prefs.adaptOffered = true;
      savePrefs();
      post({ type: "prefs", prefs: S.prefs, talkLevel: talk.level() });
    }
    // 情绪延续：上一局的事（隔太久、指点、头一回跟着你下、问换难度那一局不提）
    const mood = !b.away && !offer && !first && m.mode === "play" ? moodFor("gomoku") : null;
    const lineId = b.away
      ? "bond-long-time"
      : offer
        ? "adapt-offer"
        : m.mode === "guide"
          ? "open-guide"
          : first
            ? "adapt-first"
            : mood
              ? mood.line
              : m.by === "chat"
              ? "open-chat"
              : adaptive
                ? "open-normal"
                : `open-${m.level}`;
    const n = notes();
    openWith(
      { id: b.line ?? lineId, values: b.away ? { days: b.away } : b.lineValues, ask: offer || b.verbatim },
      {
        kind: "opening",
        turn: 0,
        state: [stateText(S.live.view, { notes: n }), ...b.state].join("\n"),
        event:
          m.mode === "guide"
            ? `开了一局指点：${GUIDE_HOW.gomoku(!!plans.gomoku?.guide)}`
            : `开了一局对弈（${LEVEL_NAME[S.live.view.level]}），${m.by === "chat" ? "是主人在聊天里叫的" : "主人开的"}。${first ? "这是她头一回跟着主人的水平下：先看看主人怎么下。" : ""}${mood?.event ?? ""}`,
        style: (n.length ? "一两句开局斗嘴。可以提一句他的棋风，也可以不提。" : "一两句开局斗嘴。") + (mood?.style ?? "") + b.style,
        filler: false,
        maxChars: 60,
        ...(b.fallback ? { fallback: b.fallback } : {}),
      },
      b.onEnd,
      openingLead("gomoku", m.herColor === "black", rng),
    );
    sendLeft();
  }

  // ── 封盘（src/seal-host.ts，docs/board-games-ui.md §2、U2）：每种棋各留一局，切走时放下、切回来接着 ──────
  const { activeOf, parkActive, unpark, dropSeal } = createSealHost({ S, records, seals, now, pushContext, sayLine, startGame, xqYou: (x) => xqYou(x) });

  // ── 棋缘（docs/board-games/bond.md §3）：五子棋先接，围棋、象棋以后用同一套 ──────

  const saveBond = () => bond.save();
  const saveLedger = () => ledger.save();

  // 开局时棋缘多给她的（交情、新的一段、提旧事、引诗）在 src/bond-opening.ts
  const { bondOpening, resetDebugTold } = createBondOpening({ ...ctx, q2, q3 });

  /** 棋谱导出回给页面的那一条（r 是 null：没存成）。 */
  function exported(type: "xq-exported" | "go-exported", id: string, r: HandedOut | null) {
    return r ? { type, id, files: r.files, how: r.how, ...(r.where ? { where: r.where } : {}) } : { type, id, files: null };
  }

  // ── 存档导出、导入（src/saves-host.ts，docs/standalone.md §16） ──
  const { savesExport, savesImport } = createSavesHost({ cirra, post, now, out: opts, version: opts.version, reload: opts.reload });

  /** 一局完了：默契、她记下的事（只看算了的局；不算的什么都不改）。 */
  function bondEnd(game: Live, m: GameEnd): Settled {
    const g: BondGame = {
      game: "gomoku",
      mode: m.mode,
      // 「跟着你」当「认真」（§4.5，level 已经是 normal）；试探局按「让着你」（§4.7）
      level: m.probe ? "easy" : m.level,
      result: m.result,
      resigned: m.resigned,
      turns: m.moves,
      yourMoves: m.yourMoves,
      ...(m.thinkMs !== undefined ? { thinkMs: m.thinkMs } : {}),
      blunders: game.blunders,
      goods: game.goods,
      intercepts: game.intercepts,
      undos: m.undos,
      scores: Array.from({ length: game.view.moves.length }, (_, k) => game.view.plies[k]?.score ?? null),
      moves: [...game.view.moves],
      ...(records.current ? { recordId: records.current.id } : {}),
      at: now(),
    };
    return bondSettle(g, game.guideFacts);
  }

  let keptNow: LedgerItem[] = [];
  /** 一局（哪种棋都行）交给棋缘：默契、她记下的事（只看算了的局；不算的什么都不改）。 */
  function bondSettle(g: BondGame, guide?: GuideFacts): Settled {
    const out = bondGame(bond.data, g);
    reportSettled(deedHost, g.game, out);
    if (out.counted) {
      settle(ledger.data, S.gameStart || g.at);
      // 指导局（§3.9）不记仇、不记「她笑你」，只记教和学的事；真记下的「她教你」每件 +1 默契（一局最多 2）
      const events = [...eventsOf(g, out), ...(g.mode === "guide" && guide ? guideEvents(g.game, guide, ledger.data) : [])];
      const kept = recordMemory(ledger.data, events, { at: g.at, game: g.game, ...(g.recordId ? { rec: g.recordId } : {}) });
      if (g.mode === "guide") addTeach(bond.data, g, kept.filter((i) => i.kind === "shi").length);
      saveLedger();
      keptNow = kept;
    } else keptNow = [];
    saveBond();
    sendBond();
    if (out.graduated) post({ type: "graduated", game: g.game });
    return { counted: out.counted, graduated: !!out.graduated, out, kept: keptNow };
  }

  // ── 一盘下完以后（src/aftermath-host.ts）：五子棋终局、关键一手、情绪延续、回到桌面后她提一句 ──────
  const afterHost = createAftermathHost({ ...ctx, save, aft, q2, q3, betNow, bondEnd: (g, m) => bondEnd(g, m), endWith, levelEnd, shiftEnd, takePin, sendPlan, noteRun, notes, sendLeft, sendStats, writeStyleFile });
  const { moodFor, deepKey, desk, endGame, writeStyle } = afterHost;

  // ── 象棋（src/xiangqi-host.ts，docs/xiangqi.md，X1、X2）─────────────────────────────
  const { xqYou, xqView, xqNotes, startXiangqi, xqMoveMsg, xqPlyMsg, xqConfirm, xqAsk, xqIllegal, drawAsked, xqDraw, endXiangqi } = createXiangqiHost({ ...ctx, adapt: adaptHost, after: afterHost, primer, primerGameEnd: (g, id) => primerGameEnd(g, id), savePrimer: () => savePrimer(), q2, q3, plans, recording, beginRecord, betNow, bondOpening, bondSettle, openWith, endWith, save, savePrefs, sendLeft, sendStats });

  // ── 围棋（src/go-host.ts，docs/go.md，G1）─────────────────────────────
  const { startGo, goMove, goPlyMsg, goConfirm, goUndo, goScore, endGo, goAsk } = createGoHost({ ...ctx, adapt: adaptHost, after: afterHost, primer, primerGameEnd: (g, id) => primerGameEnd(g, id), savePrimer: () => savePrimer(), q2, q3, plans, recording, beginRecord, betNow, bondOpening, bondSettle, openWith, endWith, save, sendLeft, sendStats, notes });

  // ── 问她（三种棋都从这里进，围棋、象棋转给 goAsk、xqAsk）─────────────────────────────
  function ask(m: Extract<FromPage, { type: "ask" }>) {
    if (S.xqLive) return xqAsk(m);
    if (S.goLive && !S.goLive.over) return goAsk(m);
    if (!S.live) return;
    const view = S.live.view;
    const a = askText(m.preset, m.text, view, { hypo: m.ply });
    // 「为什么？」：讲的是还没落的那一手，局面里先摆上它
    const stateView =
      m.ply && m.preset === "why" ? { ...view, moves: [...view.moves, m.ply.cell], plies: [...view.plies.slice(0, view.moves.length), m.ply] } : view;
    const plainLine = a.kind === "hint" ? "hint-plain" : "ask-plain";
    speak(
      {
        kind: a.kind,
        turn: view.moves.length,
        state: stateText(stateView, { recommend: a.recommend, notes: notes() }),
        event: a.event,
        question: a.question,
        style: a.style,
        maxChars: a.maxChars,
        fallback: { kind: plainLine, values: { why: a.plain.slice(0, 20) } },
      },
      { question: { text: a.question, via: "sidebar" } },
    );
  }

  // ── 复盘（src/review-host.ts，§3.6）─────────────────────────────
  const { stopReview, reviewView, reviewTalk, reviewSay, reviewAsk } = createReviewHost({
    post,
    records,
    talk,
    access,
    rng,
    nextSeq: () => ++seq,
    sendLeft,
    tired,
    notes,
  });

  // ── 争一手、亲手下（src/contest-host.ts，docs/board-games/gufeng-refs.md §4）──────
  const { contestSay, handSay } = createContestHost({ ...ctx, reviewTalk, reviewView, xqReviewView: (r, raws) => xqReviewView(r, raws) });

  // ── 象棋复盘（src/xq-review-host.ts，docs/xiangqi.md §3.4，X3）─────────────────────────────
  const { xqReviewView, xqReviewSay, xqReviewAsk, xqExport } = createXqReviewHost({ cirra, out: opts, post, records, reviewTalk, exported, xqNotes });

  // ── 围棋复盘（src/go-review-host.ts，docs/go.md §3.4，G4）─────────────────────────────
  const { goReviewSay, goReviewAsk, goExport } = createGoReviewHost({ cirra, out: opts, post, records, reviewTalk, exported, notes });

  // ── 启蒙、残局（src/primer-host.ts，docs/primer.md）─────────────────────────────
  const primerHost = createPrimerHost({ ...ctx, primer, puzzles, deedHost, savePrefs, sendLeft, sendPrimer });
  const { savePrimer, leaveGames, primerGameEnd, onPuzzle, onPrimer, resetPrimerRun } = primerHost;

  // ── 主线叫开局、叫停、关窗 ─────────────────────────────
  cirra.games.onStart((how) => {
    // 小窗已经开好了；页面准备好了就让它开一局（正下着的不打断，页面自己看）。
    // 聊天里「来一盘围棋」：主线 1.27 起带 tag，按它开哪一种；没有（旧主线、按名字找到的、「扩展 ▸ 小游戏」点的）开上次选的那种
    // 邀约里点了「来一盘」（主线 games.invite，接口 1.NEXT 以后）：payload 是插件约的时候给的「哪种棋:由头」
    const inv = how as { by: string; payload?: string };
    const fromInvite = inv.by === "invite" && typeof inv.payload === "string" ? inv.payload.split(":")[0] : null;
    const game = fromInvite && isGame(fromInvite) ? fromInvite : gameOfTag(how.tag);
    const msg = { by: how.by, ...(game ? { game } : {}) };
    if (S.ready) post({ type: "start", ...msg });
    else pending = msg;
  });

  cirra.games.onStop(() => {
    S.ready = false;
    stopSky?.();
    stopSky = null;
    pika.shutdown();
    rapfi.shutdown();
    pending = null;
    forgetDeep();
    dropTalk(S.live);
    stopReview();
    records.flush();
    talk.setContext(null);
  });

  cirra.windows.onClosed(WINDOW, () => {
    S.ready = false;
    stopSky?.();
    stopSky = null;
    // 关小窗时正下着的那一局：封起来（开窗时回到那盘）
    if (S.activeSnap) parkActive(S.activeSnap.game, S.activeSnap.snap);
    // 关小窗：Pikafish 一定结束（quit，2 秒不退就杀）
    pika.shutdown();
    rapfi.shutdown();
    forgetDeep();
    // 回到桌面后她提一句刚才那盘（过 3–10 分钟，src/aftermath.ts 的 DESK）
    desk.closed();
    stopReview();
    records.flush();
    talk.setContext(null);
  });

  talk.onChat((e) => {
    // 桌面上问到棋的那一问一答：记进这一局，侧边栏里也出现（标「在桌面上问的」）
    if (!(S.live && !S.live.over) && !(S.xqLive && !S.xqLive.over)) return;
    const question = cleanText(e.question);
    const answer = typeof e.answer === "string" ? e.answer.slice(0, 400) : "";
    if (!question || !answer) return;
    const turn = typeof e.turn === "number" ? e.turn : turnNow();
    if (recording()) {
      records.addTalk({ turn, at: e.at, who: "you", via: "pet", text: question });
      records.addTalk({ turn, at: e.at, who: "her", via: "pet", text: answer });
    }
    post({ type: "chat", question, answer, turn });
  });

  talk.onOpenRecord((id) => {
    const r = records.load(id);
    post({ type: "open-record", id, record: r ? recordForPage(r) : null });
  });

  // ── 游历的接线 ─────────────────────────────
  // 游历（docs/board-games/journey-design.md §4，R2 五子棋、R3 象棋）：编排在 src/journey-play.ts，一种棋一个
  const journeyDeps = {
    cirra,
    post,
    now,
    seed: () => Math.floor(rng() * 0xffffffff) >>> 0,
    access,
    bond: () => bond.data,
    saveBond,
    sendBond,
    line: (id: string, values?: Record<string, string | number>) => sayLine(id, values, id, false),
    speak: (req: Parameters<typeof speak>[0], onEnd?: (text: string | null) => void) => {
      speak(req, onEnd ? { onEnd } : {});
      sendLeft();
    },
    round: (summary: string) => talk.round({ summary }),
    setContext: (line: string | null) => talk.setContext(line ? { line, full: line, turn: 0 } : null),
    leave: () => leaveGames(),
  };
  const journey = createJourneyHost({ ...journeyDeps, store: journeyStore, game: "gomoku" });
  const journeyXq = createJourneyHost({ ...journeyDeps, store: journeyXqStore, game: "xiangqi" });
  // 围棋的游历（R4）：关主「记仇」从旧事里找一盘「仇」（src/go-grudge.ts）
  const journeyGo = createJourneyHost({ ...journeyDeps, store: journeyGoStore, game: "go", grudge: () => findGrudge(ledger.data.items, (id) => records.load(id)) });
  /**
   * 调试模式开关、「当作」换了：拿住 / 放开棋缘，所有按棋缘开的东西重推一遍（关掉后一切回原样：存档没动过）。
   * 打开、关掉各记一行日志；换了「当作」那一段，下一局开局她照新的那段说一次。
   */
  function debugChanged(wasOn: boolean) {
    bond.hold(S.prefs.debug.on);
    resetDebugTold();
    if (!S.prefs.debug.on) S.debugPin = {};
    if (wasOn !== S.prefs.debug.on) cirra.log.info(S.prefs.debug.on ? "棋枰：调试模式打开了（不改棋缘、水平分，不报事迹）" : "棋枰：调试模式关了");
    sendBond();
    journey.send();
    journeyXq.send();
    journeyGo.send();
    q2.sendAll();
    q3.sendAll();
  }
  const journeyOf = (m: JourneyMsg) => (m.game === "xiangqi" ? journeyXq : m.game === "go" ? journeyGo : journey);

  // ── 收页面的消息：parse() 查过以后分给各块 ─────────────────────────────
  cirra.windows.onMessage(WINDOW, (raw) => {
    const m = parse(raw);
    if (!m) return;
    if (m.type.startsWith("journey-")) return journeyOf(m as JourneyMsg).onMessage(m as JourneyMsg);
    switch (m.type) {
      case "ready":
        S.ready = true;
        desk.opened();
        S.viewingLive = true;
        sendStats();
        sendBond();
        post({ type: "prefs", prefs: S.prefs, talkLevel: talk.level() });
        // 光影（src/sky.ts）：城市、天气报给页面；小窗开着时听天气变
        stopSky?.();
        stopSky = watchSky(cirra, post);
        // 封着的局（关了窗、Cirra 重开都还在）：页面摆回去
        post({ type: "seals", seals: seals.forPage() });
        journey.send();
        journeyXq.send();
        journeyGo.send();
        q2.sendAll();
        q3.sendAll();
        sendPlan();
        sendLeft();
        // 这次起来时换上了导入的存档：说一声（只说一次）
        if (importedNow) {
          post({ type: "saves-applied", files: importedNow.files, backup: importedNow.backup });
          importedNow = null;
        }
        // 启蒙的进度、第一次选象棋要不要问（「开一局」之前给，页面才知道先问）
        sendPrimer();
        // 象棋引擎：填过路径才报（没填的页面默认就是「没装」）；起不了程序的（网页版）也报，页面才知道不出 Pikafish 那几项
        if (pika.config.path || !programs) sendEngine();
        if (S.prefs.game === "xiangqi") pika.wake();
        // 五子棋引擎：同上
        if (rapfi.config.path || !programs) sendGmEngine();
        if (S.prefs.game === "gomoku") rapfi.wake();
        if (pending) {
          post({ type: "start", ...pending });
          pending = null;
        }
        return;
      case "game-start":
        resetPrimerRun();
        startGame(m);
        return;
      case "primer-asking":
      case "primer-ask":
      case "primer-list":
      case "primer-open":
      case "primer-step":
      case "primer-stuck":
      case "primer-done":
      case "primer-exam":
      case "primer-reset":
      case "primer-q":
        onPrimer(m);
        return;
      case "puzzle-want":
      case "puzzle-done":
      case "puzzle-checked":
      case "puzzle-bad":
      case "puzzle-stuck":
        onPuzzle(m);
        return;
      case "rung-used":
        rungUsed(m);
        return;
      case "deep-result":
        deepResult(m);
        return;
      case "debug-pin":
        debugPinStep(m);
        return;
      case "level-reset":
        // 「让她重新看你的水平」：五子棋、象棋的都清掉，下一局从对局记录重新补算（还没把握就再试探一次）
        dropDeep();
        levels.reset();
        sendPlan();
        return;
      case "go-move":
        goMove(m);
        return;
      case "go-ply":
        goPlyMsg(m);
        return;
      case "go-confirm":
        goConfirm(m);
        return;
      case "go-score":
        goScore(m);
        return;
      case "xq-move":
        xqMoveMsg(m);
        return;
      case "xq-illegal":
        xqIllegal(m);
        return;
      case "xq-ply":
        xqPlyMsg(m);
        return;
      case "xq-confirm":
        xqConfirm(m);
        return;
      case "xq-draw":
        xqDraw(m);
        return;
      case "draw":
        drawAsked(m);
        return;
      case "move": {
        if (!S.live || S.live.over) return;
        const v = S.live.view;
        if (m.turn !== v.moves.length + 1 || v.moves.includes(m.cell)) return;
        v.moves.push(m.cell);
        const help = v.mode === "guide" && m.by === "you" ? (m.help ?? []) : [];
        v.help = [...(v.help ?? []).slice(0, v.moves.length - 1), help];
        if (recording()) records.addMove({ cell: m.cell, by: m.by, score: null, diff: null, ...(help.length ? { help } : {}) });
        // 她的一句还没说完、说的那一手已经过去了：撤掉（src/talk-pace.ts）
        if (m.by === "you") noteYourMove(S.live, now());
        dropStale(S.live, v.moves.length);
        pushContext();
        if (!S.live.branch) q2.onMoves("gomoku", { you: v.you, moves: v.moves });
        return;
      }
      case "ply":
        onPly(m.ply);
        return;
      case "undo":
        if (S.xqLive) {
          if (!S.xqLive.over) {
            xqUndo(S.xqLive, m.turn);
            if (recording()) records.truncate(m.turn);
            dropTalk(S.xqLive);
            pushContext();
          }
          if (m.left !== null && !S.xqLive.undoSaid) {
            S.xqLive.undoSaid = true;
            sayLine("undo", { left: m.left });
          }
          return;
        }
        if (S.goLive) return goUndo(m);
        if (S.live && !S.live.over) {
          S.live.view.moves.length = Math.min(S.live.view.moves.length, m.turn);
          S.live.view.plies.length = Math.min(S.live.view.plies.length, m.turn);
          if (S.live.view.help) S.live.view.help.length = Math.min(S.live.view.help.length, m.turn);
          if (recording()) records.truncate(m.turn);
          dropTalk(S.live);
          pushContext();
        }
        // 限了次数的那两档说一次
        if (m.left !== null && S.live && !S.live.undoSaid) {
          S.live.undoSaid = true;
          sayLine("undo", { left: m.left });
        }
        return;
      case "seal":
        parkActive(m.game, m.snap);
        return;
      case "unseal":
        unpark(m.game);
        return;
      case "snap": {
        const l = activeOf(m.game);
        if (l && !l.over && !l.branch) S.activeSnap = { game: m.game, snap: m.snap };
        return;
      }
      case "game-end":
        // 一局真下完了：封着的这种棋的那一份不要了
        if (isGame(m.game)) seals.delete(m.game);
        S.activeSnap = null;
        if (m.game === "go") endGo(m);
        else if (m.game === "xiangqi") endXiangqi(m);
        else endGame(m);
        return;
      case "ask":
        ask(m);
        return;
      case "confirm":
        // 指导里拦一下：台词（马上，不叫模型），侧边栏记一行
        if (S.live && S.live.intercepts < THRESHOLDS.intercepts) {
          S.live.intercepts++;
          sayLine("confirm");
        }
        return;
      case "prefs": {
        const was = S.prefs.debug;
        S.prefs = { ...S.prefs, ...m.prefs };
        if (!debuggable) S.prefs.debug = { ...DEBUG_OFF };
        savePrefs();
        if (was.on !== S.prefs.debug.on || was.as !== S.prefs.debug.as) debugChanged(was.on);
        q2.prefsChanged();
        if (S.prefs.game === "xiangqi") pika.wake();
        if (S.prefs.game === "gomoku") rapfi.wake();
        return;
      }
      case "wager-set":
        q2.setWager(m.stake);
        return;
      case "wager-welch":
        q2.welchWager();
        return;
      case "wager-said":
        q2.owned();
        return;
      case "wager-swap":
        q2.swapOffer();
        return;
      case "wager-skip":
        q2.skipClaim();
        return;
      case "wager-grip":
        q2.flipGrip();
        return;
      case "wager-line":
        q2.pickWagerLine(m.line);
        return;
      case "wager-nick":
        q2.nameNick(m.name);
        return;
      case "wager-ink":
        q2.writeInk(m.text);
        return;
      case "opening-rename":
        q2.rename(m.key, m.name);
        return;
      case "opening-forget":
        q2.forget(m.key);
        return;
      case "talk-level":
        talk.setLevel(m.level);
        if (!talk.available) S.prefs.talkLevel = m.level;
        savePrefs();
        sendLeft();
        return;
      case "view":
        S.viewingLive = m.live;
        // 换一手没下完就回复盘了：那一盘不要了
        if (!m.live && S.live?.branch && !S.live.over) {
          S.live.over = true;
          dropTalk(S.live);
        }
        if (!m.live && S.xqLive?.branch && !S.xqLive.over) {
          S.xqLive.over = true;
          dropTalk(S.xqLive);
        }
        if (!m.live && S.goLive?.branch && !S.goLive.over) {
          S.goLive.over = true;
          dropTalk(S.goLive);
        }
        pushContext();
        return;
      case "xq-review-say":
        xqReviewSay(m);
        return;
      case "xq-review-ask":
        xqReviewAsk(m);
        return;
      case "xq-export":
        xqExport(m.id);
        return;
      case "xq-pika":
        pikaAsk(m);
        return;
      case "xq-pika-stop":
        pika.cancel();
        return;
      case "xq-pika-off":
        pika.shutdown();
        return;
      case "xq-engine-set":
        engineSet(m.config);
        return;
      case "xq-engine-find":
        engineFind();
        return;
      case "xq-engine-check":
        void pika.check();
        return;
      case "gm-rapfi":
        rapfiAsk(m);
        return;
      case "gm-rapfi-stop":
        rapfi.cancel();
        return;
      case "gm-rapfi-off":
        rapfi.shutdown();
        return;
      case "gm-engine-set":
        gmEngineSet(m.config);
        return;
      case "gm-engine-find":
        gmEngineFind();
        return;
      case "gm-engine-check":
        void rapfi.check();
        return;
      case "go-review-say":
        goReviewSay(m);
        return;
      case "go-review-ask":
        goReviewAsk(m);
        return;
      case "go-export":
        goExport(m.id);
        return;
      case "review-say":
        reviewSay(m);
        return;
      case "review-ask":
        reviewAsk(m);
        return;
      case "contest":
        contestSay(m);
        return;
      case "contest-hand":
        handSay(m);
        return;
      case "review-stop":
        stopReview();
        return;
      case "records":
        post({ type: "records", offset: m.offset, ...records.list(m.offset, 30) });
        return;
      case "record": {
        const r = records.load(m.id);
        post({ type: "record", id: m.id, record: r ? recordForPage(r) : null });
        return;
      }
      case "clear-records":
        records.clear();
        post({ type: "records", offset: 0, ...records.list(0, 30) });
        return;
      case "clear-notes":
        S.style = { v: 1, games: [] };
        writeStyle();
        post({ type: "notes-cleared" });
        return;
      case "bond":
        sendBond();
        return;
      case "bond-forget":
        if (forgetMemory(ledger.data, m.id)) saveLedger();
        sendBond();
        return;
      case "clear-bond":
        bond.reset();
        ledger.reset();
        sendBond();
        q2.reset();
        q3.reset();
        return;
      case "album-add":
        q3.albumAdd(m.recordId, m.replace);
        return;
      case "album-decline":
        q3.albumDecline();
        return;
      case "album-page":
        q3.albumPage(m.id);
        return;
      case "album-open":
        q3.albumOpen(m.id, m.how);
        return;
      case "album-export":
        q3.albumExport(m.id);
        return;
      case "saves-export":
        savesExport();
        return;
      case "saves-import":
        savesImport(m.text);
        return;
      case "album-remove":
        q3.albumRemove(m.id);
        return;
      case "album-inscribe":
        q3.albumInscribe(m.id);
        return;
      case "clear-album":
        q3.albumClear();
        return;
      case "bond-review": {
        // 真复盘过：只认对局记录里下完了的五子棋
        const r = records.load(m.id);
        if (!r || (r.meta.game ?? "gomoku") !== "gomoku" || r.meta.result === null) return;
        if (addReview(bond.data, { recordId: m.id, points: m.points, seconds: m.seconds, at: now(), game: "gomoku" }).added) {
          saveBond();
          sendBond();
        }
        return;
      }
    }
  });

  // ── 邀约、关插件 ─────────────────────────────
  // 邀约（docs/board-games/bond.md §3.8）：主线有 games.invite（接口 1.NEXT，还没有）才在桌面上约；没有就只在你开局时提一句（bondOpening）
  q3.startInvites({
    games: cirra.games,
    status: () => {
      try {
        return cirra.status.get();
      } catch {
        return null;
      }
    },
    onStatus: (fn) => {
      try {
        return cirra.status.onChange(fn);
      } catch {
        return () => {};
      }
    },
    starts: () => records.list(0, 30).rows.map((r) => r.startedAt),
    lastGameAt: () => bond.data.lastGameAt,
    game: () => S.prefs.game,
    setInterval: (fn, ms) => (opts.timers ? opts.timers.set(fn, ms) : setInterval(fn, ms)),
    clearInterval: (h) => (opts.timers ? opts.timers.clear(h) : clearInterval(h as ReturnType<typeof setInterval>)),
  });
  activeQ3 = q3;
  // 关插件时：没写完的对局记录马上写、「局后她提一句」的钟停掉
  activeClose = () => {
    records.flush();
    desk.opened();
  };

  // 局后深算（另一个会话在做）合进来以前，测试和它从这里拿关键一手的接口
  return { deepKey, desk };
}

/** 给页面的一局记录（就是文件里的那份，字都截过）。 */
function recordForPage(r: GameRecord) {
  return { id: r.id, meta: r.meta, moves: r.moves, talk: r.talk, review: r.review ?? null };
}

/** 插件里那一个 Pikafish（关插件时结束进程）。 */
let activePika: PikaManager | null = null;
/** 插件里那一个 Rapfi（同上）。 */
let activeRapfi: RapfiManager | null = null;
/** 棋缘 Q3（关插件时停掉邀约的钟）。 */
let activeQ3: { stop(): void } | null = null;
/** 关插件时要收的尾（对局记录、局后那句的钟）。 */
let activeClose: (() => void) | null = null;

const plugin: CirraPlugin = {
  activate: (cirra) => {
    activate(cirra);
  },
  deactivate: () => {
    activePika?.shutdown();
    activePika = null;
    activeRapfi?.shutdown();
    activeRapfi = null;
    activeQ3?.stop();
    activeQ3 = null;
    activeClose?.();
    activeClose = null;
  },
};
export default plugin;
