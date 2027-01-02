// 棋缘：默契怎么攒、五个阶段（docs/board-games/bond.md §3.1、§3.2、§3.6）。
// 默契是一个整数，只在代码里用（判阶段），不给你看；每一笔记在流水里（最近 2000 笔），对不上时从流水重算。
// 三种棋共用：一局完了把 BondGame（和哪种棋无关的几样数）交进来；哪种棋多少手才算「下完」看 RULES。
// 纯函数 + 一个存储类（BondStore，插件数据目录的 bond.json）。阶段只升不降；不衰减。

import { JsonFile, dayOf, objectOf } from "./json-file.js";
import { emptyInvite, parseInvite, type InviteState } from "./invite.js";
import { emptyWager, parseWager, type WagerData } from "./wager.js";

export type BoardGame = "gomoku" | "go" | "xiangqi";
export type BondLevel = "easy" | "normal" | "hard";
export const BOARD_GAMES: readonly BoardGame[] = ["gomoku", "go", "xiangqi"];
export const GAME_NAME: Record<BoardGame, string> = { gomoku: "五子棋", go: "围棋", xiangqi: "象棋" };
export const LEVEL_TEXT: Record<BondLevel, string> = { easy: "陪你玩", normal: "认真下", hard: "不留手" };

/** §3.1 那张表：一件事加多少。Q1 用到 game、review、good、comeback、first；别的是以后的（邀约、赌注、闯关）。mark 是 0 分的记号（她赢过你「认真」）。 */
/** teach：指导局里「她教你」的一件（docs/board-games/coaching.md §3.9、decisions.md §12 第 1 条：每件 +1，一局最多 2）。 */
export type BondEvent = "game" | "review" | "good" | "comeback" | "teach" | "invite" | "wager" | "level" | "journey" | "first" | "mark" | "contest";
export const POINTS: Record<BondEvent, number> = { game: 3, review: 2, good: 1, comeback: 2, teach: 1, invite: 2, wager: 1, level: 1, journey: 3, first: 3, mark: 0, contest: 1 };

export const LIMITS = {
  /** 一天加起来最多。 */
  dayCap: 20,
  /** 一局里好棋最多算几次。 */
  goodsPerGame: 2,
  /** 一局里「她教你」最多算几件。 */
  teachPerGame: 2,
  /** 出师：同一种棋连着这么多盘指导一次没被拦、没有大错。 */
  graduate: 3,
  /** 翻盘：局势分到过这么低（对你），最后你赢了或者和了。 */
  comeback: -60,
  /** 乱点：平均每手不到这么多毫秒…… */
  spamMs: 1500,
  /** ……而且大错比例超过这么多。 */
  spamBlunders: 1 / 3,
  /** 和最近这么多局里的某一局走子一样，不算。 */
  recent: 20,
  /** 流水留这么多笔。 */
  flow: 2000,
  /** 隔了这么多天再开：她说一句「好久没下了」。 */
  longDays: 14,
  /** 复盘：停过这么多个转折点，或者开着、有操作这么多秒。 */
  reviewPoints: 2,
  reviewSeconds: 60,
} as const;

/** 一天里第 nth 局「下完一局」给多少：前 3 局全算、4–6 局一半（向下取整）、7 局以后 0。 */
export function gamePoints(nth: number): number {
  if (nth <= 3) return POINTS.game;
  if (nth <= 6) return Math.floor(POINTS.game / 2);
  return 0;
}

/** 哪种棋多少手才算下完（开局阶段就认输的也在这里挡掉：五子棋 10 手、象棋 15 回合都在下限以内）。 */
export const MIN_TURNS: Record<BoardGame, (size?: number) => number> = {
  gomoku: () => 10,
  go: (size) => (size === 19 ? 100 : size === 13 ? 60 : 30),
  // 象棋 20 回合 = 40 手
  xiangqi: () => 40,
};

/** 第 100、500、1000 盘是「第一次」。 */
export const MILESTONES = [100, 500, 1000];

export interface Stage {
  name: string;
  points: number;
  days: number;
  /** 还要双方各赢过对方至少一盘「认真」以上。 */
  rivals?: boolean;
  /** 「她和你」页顶上那一句。 */
  line: string;
}

export const STAGES: Stage[] = [
  { name: "初识", points: 0, days: 0, line: "她还在看你怎么下。" },
  { name: "熟识", points: 30, days: 3, line: "她记得你爱下哪了。" },
  { name: "棋友", points: 120, days: 10, line: "她开始挑你的毛病了。" },
  { name: "老对手", points: 300, days: 25, rivals: true, line: "她开始记你赢她的那几盘了。" },
  { name: "知己", points: 600, days: 60, line: "下不下都行，她都在。" },
];

/**
 * 到了哪一段解锁什么（docs/board-games/bond.md §3.5；她提过了才在「新得」里出现）。
 * withStage：她说到了这一段时一起算提过（提旧事）；别的在那以后的开局里她一次提一样（nextUnlock），不弹「恭喜解锁」。
 * games：只在这几种棋的开局里提（连珠禁手只有五子棋）。
 */
export interface Unlock {
  id: string;
  stage: number;
  text: string;
  withStage?: boolean;
  games?: BoardGame[];
  /** 她提的时候给模型的一句（这一样是什么）。 */
  hint?: string;
}
export const UNLOCKS: Unlock[] = [
  { id: "recall", stage: 1, text: "提旧事：开局时她偶尔提一件旧事", withStage: true },
  { id: "mimic", stage: 1, text: "学你：差不多好的几手里，她挑像你的那一手", hint: "她开始学主人的下法：在差不多好的几手里挑像主人的那一手" },
  { id: "naming", stage: 2, text: "开局起名：你常下的开局，她给起个名字", hint: "主人常下的开局，她以后会给起个名字" },
  { id: "wager", stage: 2, text: "赌一盘：开局前能赌执后手、不许悔棋、欠一句", hint: "以后开局前可以赌一盘：输的人下一盘执后手、不许悔棋，或者欠一句赢的人挑的话" },
  { id: "critique", stage: 2, text: "评语：一个月一次，她说说你的棋风", hint: "她以后一个月挑一次主人棋风的毛病" },
  { id: "month", stage: 2, text: "这个月：每月第一盘，她说说上个月", hint: "每个月第一盘她会说说上个月下得怎么样" },
  { id: "blitz", stage: 2, text: "限时：开新局时多一行「限时」，你每一手点一炷香，香尽判负", hint: "新局笺里多了「限时」一行：你每一手点一炷香，香尽判负" },
  { id: "series", stage: 2, text: "三局两胜：开新局时「细则」里能开", hint: "新局笺的「细则」里多了三局两胜" },
  { id: "renju", stage: 2, text: "连珠禁手：五子棋黑方三三、四四、长连不能下", games: ["gomoku"], hint: "五子棋新局笺的「细则」里多了连珠禁手：黑方三三、四四、长连不能下" },
  { id: "mirror", stage: 3, text: "镜子局：她整盘用你的下法", hint: "新局笺的「细则」里多了镜子局：她整盘用主人的下法" },
  { id: "jieqi", stage: 3, text: "揭棋：象棋除了将帅都扣着，走一步翻一个", games: ["xiangqi"], hint: "象棋的玩法里多了揭棋：除了将帅都扣着、洗过，扣着的子按位置走一步就翻开，她也不知道下面是什么" },
  { id: "wager2", stage: 3, text: "赌得大些：起外号、把柄、题字", hint: "赌注多了三样：赢的人给那一路开局起外号、攥个把柄以后翻旧账、给那盘题一行字" },
  { id: "wager3", stage: 4, text: "欠一句：多了几句更难开口的", hint: "赌「欠一句」时，主人赢了能让她说更难开口的话（比如「其实我在等你来下」）" },
];

/** 开局名（src/openings-name.ts）：同一路下了几次、名字、谁起的；gone 是你删了的（她不再起）。 */
export interface OpeningEntry {
  key: string;
  game: BoardGame;
  n: number;
  desc: string;
  name?: string;
  by?: "her" | "tpl" | "you";
  at?: number;
  gone?: true;
  /** 她赌赢了「起外号」起的（你改了算赖账）。 */
  nick?: true;
}
export const OPENINGS_KEEP = 60;

export interface FlowEntry {
  at: number;
  ev: BondEvent;
  pts: number;
  /** 「第一次」、记号的名字（win:gomoku:normal、lost:gomoku:hard、game:go、games:100）。 */
  key?: string;
  /** 哪一局（对局记录的 id）。 */
  rec?: string;
  game?: BoardGame;
}

export interface BondData {
  v: 1;
  total: number;
  /** 流水满了丢掉的那些笔加起来。total 应当 = carry + 流水的和。 */
  carry: number;
  flow: FlowEntry[];
  /** 算了「下完一局」的本机日期（去重、排好）。 */
  days: string[];
  /** 算了的局数（第 100 盘）。 */
  played: number;
  stage: number;
  /** 每一段到的时间。 */
  stages: { stage: number; at: number }[];
  /** 她开局时提过的最高一段（比 stage 低：下一次开局她说一句）。 */
  told: number;
  /** 拿过的「第一次」和记号。 */
  firsts: string[];
  /** 对弈「认真」「全力」的连胜（各种棋分开）。 */
  streak: Partial<Record<BoardGame, { you: number; her: number }>>;
  /** 最近 20 局走子的指纹（重复的局不算）。 */
  recent: string[];
  /** 复盘算过的局（一局只算一次）。 */
  reviewed: string[];
  /** 今天：第几局、加了多少。 */
  today: { day: string; games: number; points: number };
  lastGameAt?: number;
  /** 她提过的解锁（新的在后）。 */
  unlocked: { id: string; at: number }[];
  /** 每种棋连着几盘指导没被拦、没大错（出师用）。 */
  guideRun: Partial<Record<BoardGame, number>>;
  /** 出过师的棋（一种棋一辈子一次）。 */
  graduated: BoardGame[];
  // ── Q2（docs/board-games/bond.md §3.3、§3.5）：老文件没有这几样，读的时候补上 ──
  /** 开局名（常下的那几路）；openSeeded：从对局记录数过一遍了。 */
  openings: OpeningEntry[];
  openSeeded: boolean;
  /** 赌注（src/wager.ts）。 */
  wager: WagerData;
  /** 学你：每种棋上一盘她照你的习惯挑了几手。 */
  mimic: Partial<Record<BoardGame, { last: number; at: number }>>;
  /** 三局两胜：正在打的那一场。 */
  series: { game: BoardGame; you: number; her: number; at: number } | null;
  /** 话题：上次说评语的时间、说过「这个月」的月份（YYYY-MM）。 */
  topics: { critiqueAt?: number; month?: string };
  // ── Q3（docs/board-games/bond.md §3.8）：老文件没有，读的时候补上（旧版的 mem 不再读，存的时候丢掉） ──
  /** 邀约的状态（src/invite.ts）：约过几次、连着拒了几次、歇到哪天。 */
  invite: InviteState;
}

export const emptyBond = (): BondData => ({
  v: 1,
  total: 0,
  carry: 0,
  flow: [],
  days: [],
  played: 0,
  stage: 0,
  stages: [],
  told: 0,
  firsts: [],
  streak: {},
  recent: [],
  reviewed: [],
  today: { day: "", games: 0, points: 0 },
  unlocked: [],
  guideRun: {},
  graduated: [],
  openings: [],
  openSeeded: false,
  wager: emptyWager(),
  mimic: {},
  series: null,
  topics: {},
  invite: emptyInvite(),
});

/** 一局完了交进来的（和哪种棋无关）。 */
export interface BondGame {
  game: BoardGame;
  size?: number;
  mode: "play" | "guide";
  level: BondLevel;
  result: "you" | "her" | "draw";
  /** 你认输。 */
  resigned: boolean;
  turns: number;
  yourMoves: number;
  /** 你这局一共想了多久（页面量的，毫秒）；旧页面没有就不判「乱点」的快慢。 */
  thinkMs?: number;
  blunders: number;
  /** 好棋：指导局里只算没用帮助的（用了帮助的 you-followed 不算）。 */
  goods: number;
  /** 指导里被拦了几次（出师要 0）。 */
  intercepts?: number;
  /** 指点局中途退出了指点：不算出师（连着的盘数不加也不清）。 */
  guideOff?: boolean;
  undos: number;
  /** 每一手下了以后的局势分（对你：正的你好，±100 是必胜）；没算完的是 null。没有分析的棋给空的。 */
  scores: (number | null)[];
  moves: number[];
  recordId?: string;
  at: number;
}

/** debug：调试模式里下的（docs/board-games/debug-mode.md「调试模式」：照记对局，不涨棋缘）。 */
export type NotCounted = "short" | "spam" | "repeat" | "debug";

export interface GameOutcome {
  counted: boolean;
  why?: NotCounted;
  /** 这一局加的几笔。 */
  gained: FlowEntry[];
  /** 新拿到的「第一次」和记号。 */
  firsts: string[];
  /** 翻盘：第几手扳回来的。 */
  comeback: { turn: number } | null;
  /** 到了新的一段。 */
  stageUp: number | null;
  /** 这局之前的连胜（ledger 判「连输还接着下」用）。 */
  streakBefore: { you: number; her: number };
  streakAfter: { you: number; her: number };
  /** 这局出师了（同一种棋连着 3 盘指导没被拦、没大错；一辈子一次）。 */
  graduated?: boolean;
}

/** 走子的指纹（FNV-1a）。 */
export function fingerprint(game: BoardGame, moves: number[]): string {
  let h = 0x811c9dc5;
  for (const c of `${game}:${moves.join(",")}`) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${moves.length}-${h.toString(16)}`;
}

/** 这局算不算「下完一局」（不算的话为什么）。 */
export function notCounted(g: BondGame, recent: string[]): NotCounted | null {
  if (g.turns < MIN_TURNS[g.game](g.size)) return "short";
  if (typeof g.thinkMs === "number" && g.yourMoves > 0 && g.thinkMs / g.yourMoves < LIMITS.spamMs && g.blunders / g.yourMoves > LIMITS.spamBlunders) return "spam";
  if (recent.includes(fingerprint(g.game, g.moves))) return "repeat";
  return null;
}

/** 翻盘：局势分到过 ≤ −60，最后没输。回扳回来的那一手（最后一次从负的变成 ≥ 0 的那手；没扳回到 0 的给最低那手）。 */
export function comebackOf(g: BondGame): { turn: number } | null {
  if (g.result === "her") return null;
  let min = Infinity;
  let minTurn = 0;
  g.scores.forEach((s, k) => {
    if (s !== null && s < min) {
      min = s;
      minTurn = k + 1;
    }
  });
  if (min > LIMITS.comeback) return null;
  let turn = 0;
  let prev: number | null = null;
  g.scores.forEach((s, k) => {
    if (s === null) return;
    if (k + 1 > minTurn && prev !== null && prev < 0 && s >= 0) turn = k + 1;
    prev = s;
  });
  return { turn: turn || minTurn };
}

/** 老对手要的：双方各赢过对方至少一盘「认真」以上（对弈）。 */
export function rivals(d: Pick<BondData, "firsts">): boolean {
  const strong = (p: string) => d.firsts.some((k) => new RegExp(`^${p}:[a-z]+:(normal|hard)$`).test(k));
  return strong("win") && strong("lost");
}

/** 照现在的默契、天数，最高能到哪一段（只升不降：从现在这一段往上看）。 */
export function stageFor(d: BondData): number {
  let s = d.stage;
  for (let k = s + 1; k < STAGES.length; k++) {
    const st = STAGES[k];
    if (d.total >= st.points && d.days.length >= st.days && (!st.rivals || rivals(d))) s = k;
    else break;
  }
  return s;
}

/** 从流水重算：默契 = 丢掉的 + 流水的和；「第一次」= 流水里的 ∪ 已经有的。ok：和存着的对得上。 */
export function recompute(d: BondData): { total: number; firsts: string[]; ok: boolean } {
  const total = d.carry + d.flow.reduce((s, e) => s + e.pts, 0);
  const firsts = [...new Set([...d.firsts, ...d.flow.filter((e) => e.key).map((e) => e.key as string)])];
  return { total, firsts, ok: total === d.total && firsts.length === d.firsts.length };
}

function rollDay(d: BondData, at: number) {
  const day = dayOf(at);
  if (d.today.day !== day) d.today = { day, games: 0, points: 0 };
}

// ── 调试模式：拿住（不涨、不升段、不记「提过」） ─────────────────────────────
// 调试模式开着时（src/access.ts），BondStore 把它的 data 拿住：下面所有加默契、升段、记「她提过」的函数都不改它。
// 只记在内存里（WeakSet），不进 bond.json；关掉调试就放开。

const held = new WeakSet<BondData>();
/** 拿住 / 放开这一份（BondStore.hold 用；测试也能直接用）。 */
export function holdBond(d: BondData, on: boolean) {
  if (on) held.add(d);
  else held.delete(d);
}
export const isHeld = (d: BondData) => held.has(d);

/** 记一笔（一天最多 20）。回实际加的那一笔（0 分又没有 key 的不记）。拿住的不记。 */
function add(d: BondData, e: FlowEntry): FlowEntry | null {
  if (held.has(d)) return null;
  rollDay(d, e.at);
  const pts = Math.max(0, Math.min(e.pts, LIMITS.dayCap - d.today.points));
  if (!pts && !e.key) return null;
  const entry = { ...e, pts };
  d.today.points += pts;
  d.total += pts;
  d.flow.push(entry);
  if (d.flow.length > LIMITS.flow) {
    for (const gone of d.flow.splice(0, d.flow.length - LIMITS.flow)) d.carry += gone.pts;
  }
  if (entry.key && !d.firsts.includes(entry.key)) d.firsts.push(entry.key);
  return entry;
}

function first(d: BondData, key: string, ev: "first" | "mark", base: Omit<FlowEntry, "ev" | "pts" | "key">, out: GameOutcome) {
  if (d.firsts.includes(key)) return;
  const e = add(d, { ...base, ev, pts: POINTS[ev], key });
  if (e) out.gained.push(e);
  out.firsts.push(key);
}

function setStage(d: BondData, at: number): number | null {
  if (held.has(d)) return null;
  const s = stageFor(d);
  if (s <= d.stage) return null;
  for (let k = d.stage + 1; k <= s; k++) d.stages.push({ stage: k, at });
  d.stage = s;
  return s;
}

/** 一局完了（改 d）。不算的局：什么都不加、不改连胜，只回为什么。 */
export function addGame(d: BondData, g: BondGame): GameOutcome {
  const key = g.game;
  const before = { ...(d.streak[key] ?? { you: 0, her: 0 }) };
  const out: GameOutcome = { counted: false, gained: [], firsts: [], comeback: null, stageUp: null, streakBefore: before, streakAfter: before };
  if (held.has(d)) return { ...out, why: "debug" };
  const why = notCounted(g, d.recent);
  if (why) return { ...out, why };
  out.counted = true;
  rollDay(d, g.at);
  const base = { at: g.at, game: g.game, ...(g.recordId ? { rec: g.recordId } : {}) };
  d.today.games++;
  const e = add(d, { ...base, ev: "game", pts: gamePoints(d.today.games) });
  if (e) out.gained.push(e);
  const day = dayOf(g.at);
  if (!d.days.includes(day)) d.days = [...d.days, day].sort();
  d.played++;
  d.recent = [...d.recent, fingerprint(g.game, g.moves)].slice(-LIMITS.recent);
  d.lastGameAt = g.at;

  const goods = Math.min(g.goods, LIMITS.goodsPerGame);
  if (goods > 0) {
    const ge = add(d, { ...base, ev: "good", pts: goods * POINTS.good });
    if (ge) out.gained.push(ge);
  }
  out.comeback = comebackOf(g);
  if (out.comeback) {
    const ce = add(d, { ...base, ev: "comeback", pts: POINTS.comeback });
    if (ce) out.gained.push(ce);
  }

  // 第一次：赢她（每种棋、每一档）、她第一次赢你「认真」以上（0 分，老对手要的）、第一次下完一种棋、第 100 盘
  if (g.mode === "play" && g.result === "you") first(d, `win:${g.game}:${g.level}`, "first", base, out);
  if (g.mode === "play" && g.result === "her" && g.level !== "easy") first(d, `lost:${g.game}:${g.level}`, "mark", base, out);
  first(d, `game:${g.game}`, "first", base, out);
  for (const n of MILESTONES) if (d.played === n) first(d, `games:${n}`, "first", base, out);

  // 连胜（对弈「认真」「全力」）
  if (g.mode === "play" && g.level !== "easy") {
    const s = { ...before };
    if (g.result === "you") Object.assign(s, { you: s.you + 1, her: 0 });
    else if (g.result === "her") Object.assign(s, { you: 0, her: s.her + 1 });
    d.streak = { ...d.streak, [key]: s };
    out.streakAfter = s;
  }
  // 出师（§3.9）：同一种棋连着 3 盘指导一次没被拦、没有大错
  if (g.mode === "guide" && !g.guideOff) {
    const clean = g.blunders === 0 && (g.intercepts ?? 0) === 0;
    const run = clean ? (d.guideRun[key] ?? 0) + 1 : 0;
    d.guideRun = { ...d.guideRun, [key]: run };
    if (run >= LIMITS.graduate && !d.graduated.includes(key)) {
      d.graduated = [...d.graduated, key];
      out.graduated = true;
    }
  }
  out.stageUp = setStage(d, g.at);
  return out;
}

/** 指导局里「她教你」真记下了 n 件（她记下的事去重以后）：每件 +1，一局最多 2，算进每天 20。回加的那一笔。 */
export function addTeach(d: BondData, g: Pick<BondGame, "at" | "game" | "recordId">, n: number): { entry: FlowEntry | null; stageUp: number | null } {
  const k = Math.min(n, LIMITS.teachPerGame);
  if (k <= 0) return { entry: null, stageUp: null };
  const entry = add(d, { at: g.at, ev: "teach", pts: k * POINTS.teach, game: g.game, ...(g.recordId ? { rec: g.recordId } : {}) });
  return { entry, stageUp: setStage(d, g.at) };
}

/**
 * 启蒙（docs/primer.md §6.2）：学完一课 +1（记一笔 teach；一天最多 3 课由 src/primer.ts 管）、结业 +3（「第一次」那一类，key primer:<棋>，
 * 一生一次）。都算进每天 20。课不算「下完一局」。回加的那一笔、到没到新的一段。
 */
export function addPrimer(d: BondData, e: { at: number; game: BoardGame; kind: "lesson" | "done" }): { entry: FlowEntry | null; stageUp: number | null } {
  if (e.kind === "done") {
    const key = `primer:${e.game}`;
    if (d.firsts.includes(key)) return { entry: null, stageUp: null };
    return { entry: add(d, { at: e.at, ev: "first", pts: POINTS.first, key, game: e.game }), stageUp: setStage(d, e.at) };
  }
  return { entry: add(d, { at: e.at, ev: "teach", pts: POINTS.teach, game: e.game }), stageUp: setStage(d, e.at) };
}

/**
 * 「残局」做完（docs/board-games/bond.md §3.1「闯关」那一行、§3.7 休息提醒那一行；R1）：+1，记一笔 level，算进每天 20。
 * 一道题只算第一次、一天最多 3 道、跳过不算，由 src/puzzle.ts 的 recordPuzzle 管。
 */
export function addPuzzleBond(d: BondData, e: { at: number; game?: "gomoku" | "go" | "xiangqi" }): { entry: FlowEntry | null; stageUp: number | null } {
  return { entry: add(d, { at: e.at, ev: "level", pts: POINTS.level, game: e.game ?? "gomoku" }), stageUp: setStage(d, e.at) };
}

/**
 * 游历（docs/board-games/bond.md §3.1「闯关」那一行，R2）：过一关 +1（关主那关算两关），打通一趟 +3，第一次打通 +3（「第一次」，一生一次）。
 * 同一趟里一关只算一次（「再来一次」再过不重复算）由 src/journey-play.ts 管；都算进每天 20。
 */
export function addJourney(d: BondData, e: { at: number; kind: "level" | "boss" | "clear" }): { entries: FlowEntry[]; stageUp: number | null } {
  const entries: FlowEntry[] = [];
  const push = (x: FlowEntry | null) => x && entries.push(x);
  if (e.kind === "level") push(add(d, { at: e.at, ev: "level", pts: POINTS.level, game: "gomoku" }));
  if (e.kind === "boss") push(add(d, { at: e.at, ev: "level", pts: POINTS.level * 2, game: "gomoku" }));
  if (e.kind === "clear") {
    push(add(d, { at: e.at, ev: "journey", pts: POINTS.journey, game: "gomoku" }));
    if (!d.firsts.includes("journey:gomoku")) push(add(d, { at: e.at, ev: "first", pts: POINTS.first, key: "journey:gomoku", game: "gomoku" }));
  }
  return { entries, stageUp: setStage(d, e.at) };
}

/** 兑现了一注赌注（谁输都算）：+1，算进每天 20。 */
export function addWager(d: BondData, e: { at: number; game: BoardGame; recordId?: string }): { entry: FlowEntry | null; stageUp: number | null } {
  return { entry: add(d, { at: e.at, ev: "wager", pts: POINTS.wager, game: e.game, ...(e.recordId ? { rec: e.recordId } : {}) }), stageUp: setStage(d, e.at) };
}

/** 争一手翻了案（docs/board-games/gufeng-refs.md §4）：+1，算进每天 20；一局最多争 2 手由插件管。 */
export function addContest(d: BondData, e: { at: number; game: BoardGame; recordId: string }): { entry: FlowEntry | null; stageUp: number | null } {
  return { entry: add(d, { at: e.at, ev: "contest", pts: POINTS.contest, game: e.game, rec: e.recordId }), stageUp: setStage(d, e.at) };
}

/** 接了她的邀约、下完了（一天最多一次由 src/invite.ts 管）：+2，算进每天 20。 */
export function addInvite(d: BondData, e: { at: number; game: BoardGame; recordId?: string }): { entry: FlowEntry | null; stageUp: number | null } {
  return { entry: add(d, { at: e.at, ev: "invite", pts: POINTS.invite, game: e.game, ...(e.recordId ? { rec: e.recordId } : {}) }), stageUp: setStage(d, e.at) };
}

/** 真复盘过（停过 ≥ 2 个转折点，或者开着、有操作 ≥ 60 秒）：一局只算一次。回加了没有。 */
export function addReview(d: BondData, r: { recordId: string; points: number; seconds: number; at: number; game?: BoardGame }): { added: boolean; stageUp: number | null } {
  if (held.has(d)) return { added: false, stageUp: null };
  if (r.points < LIMITS.reviewPoints && r.seconds < LIMITS.reviewSeconds) return { added: false, stageUp: null };
  if (d.reviewed.includes(r.recordId)) return { added: false, stageUp: null };
  d.reviewed = [...d.reviewed, r.recordId].slice(-200);
  add(d, { at: r.at, ev: "review", pts: POINTS.review, rec: r.recordId, ...(r.game ? { game: r.game } : {}) });
  return { added: true, stageUp: setStage(d, r.at) };
}

/** 开局时她要说的：到了新的一段（还没提过）、隔了很久。 */
export function openingNews(d: BondData, now: number): { stage: number | null; awayDays: number | null } {
  const away = d.lastGameAt ? Math.floor((now - d.lastGameAt) / 86_400_000) : 0;
  return { stage: d.stage > d.told ? d.stage : null, awayDays: away >= LIMITS.longDays ? away : null };
}

/** 她提过这一段了：这一段（和跳过的）解锁的东西进「最近解锁的」。 */
export function markTold(d: BondData, stage: number, at: number) {
  if (held.has(d)) return;
  for (const u of UNLOCKS) if (u.withStage && u.stage > d.told && u.stage <= stage && !d.unlocked.some((x) => x.id === u.id)) d.unlocked.push({ id: u.id, at });
  d.told = Math.max(d.told, stage);
}

/** 她提过的解锁有没有这一样（页面、插件都按这个开关玩法；没提过的不出现）。 */
export const hasUnlock = (d: Pick<BondData, "unlocked">, id: string) => d.unlocked.some((u) => u.id === id);

/** 这一盘开局她可以顺口提的下一样（已经说过的那一段里、还没提过的；一次一样）。 */
export function nextUnlock(d: BondData, game: BoardGame): Unlock | null {
  return UNLOCKS.find((u) => !u.withStage && u.stage <= d.told && !hasUnlock(d, u.id) && (!u.games || u.games.includes(game))) ?? null;
}

/** 她提了这一样：进「新得」。 */
export function markUnlock(d: BondData, id: string, at: number) {
  if (held.has(d)) return;
  if (!hasUnlock(d, id)) d.unlocked.push({ id, at });
}

/** 那个时候走到了哪一段（棋缘页手卷上，旧事挂在哪一段下面）。 */
export function stageAt(d: Pick<BondData, "stages">, at: number): number {
  let s = 0;
  for (const x of d.stages) if (x.at <= at && x.stage > s) s = x.stage;
  return s;
}

const md = (t: number) => {
  const x = new Date(t);
  return `${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
};

/**
 * 「她和你」页（不写数、不写还差多少）。stages：手卷上的五处落款，
 * 走过的带到的那天（「初识」和存档里没记日子的是 null）。
 */
export function bondView(d: BondData) {
  const st = STAGES[d.stage];
  const unlocked = [...d.unlocked]
    .reverse()
    .slice(0, 3)
    .map((u) => UNLOCKS.find((x) => x.id === u.id)?.text)
    .filter((t): t is string => !!t);
  const pending = UNLOCKS.some((u) => !hasUnlock(d, u.id));
  const stages = STAGES.map((s, k) => {
    const at = k > 0 && k <= d.stage ? d.stages.find((x) => x.stage === k)?.at : undefined;
    return { name: s.name, date: at === undefined ? null : md(at) };
  });
  return { stage: d.stage, name: st.name, line: st.line, stages, unlocked, ids: d.unlocked.map((u) => u.id), more: pending };
}

// ── 读、存 ─────────────────────────────

const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const strs = (v: unknown, max: number) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(-max) : []);
const isBoardGame = (v: unknown): v is BoardGame => typeof v === "string" && (BOARD_GAMES as readonly string[]).includes(v);
const EVENTS = Object.keys(POINTS) as BondEvent[];

/** bond.json → BondData（格式不对抛错，JsonFile 把它放到一边）。 */
export function parseBond(raw: unknown): BondData {
  const o = objectOf(raw);
  if (o.v !== 1) throw new Error(`不认得的版本 ${String(o.v)}`);
  if (!Array.isArray(o.flow)) throw new Error("没有流水");
  const d = emptyBond();
  d.carry = num(o.carry);
  d.flow = o.flow
    .filter((e): e is Record<string, unknown> => !!e && typeof e === "object")
    .filter((e) => EVENTS.includes(e.ev as BondEvent) && typeof e.at === "number")
    .map((e) => ({
      at: e.at as number,
      ev: e.ev as BondEvent,
      pts: Math.max(0, Math.round(num(e.pts))),
      ...(typeof e.key === "string" ? { key: e.key } : {}),
      ...(typeof e.rec === "string" ? { rec: e.rec } : {}),
      ...(isBoardGame(e.game) ? { game: e.game } : {}),
    }))
    .slice(-LIMITS.flow);
  d.total = Math.max(0, Math.round(num(o.total)));
  d.days = [...new Set(strs(o.days, 10_000).filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s)))].sort();
  d.played = Math.max(0, Math.round(num(o.played)));
  d.stage = Math.max(0, Math.min(STAGES.length - 1, Math.round(num(o.stage))));
  d.stages = Array.isArray(o.stages)
    ? o.stages
        .filter((s): s is { stage: number; at: number } => !!s && typeof s.stage === "number" && typeof s.at === "number")
        .map((s) => ({ stage: s.stage, at: s.at }))
    : [];
  d.told = Math.max(0, Math.min(d.stage, Math.round(num(o.told))));
  d.firsts = [...new Set(strs(o.firsts, 1000))];
  const streak = o.streak && typeof o.streak === "object" ? (o.streak as Record<string, unknown>) : {};
  for (const g of BOARD_GAMES) {
    const s = streak[g] as { you?: unknown; her?: unknown } | undefined;
    if (s && typeof s === "object") d.streak[g] = { you: Math.max(0, Math.round(num(s.you))), her: Math.max(0, Math.round(num(s.her))) };
  }
  d.recent = strs(o.recent, LIMITS.recent);
  d.reviewed = strs(o.reviewed, 200);
  const t = o.today && typeof o.today === "object" ? (o.today as Record<string, unknown>) : {};
  d.today = { day: typeof t.day === "string" ? t.day : "", games: Math.max(0, Math.round(num(t.games))), points: Math.max(0, Math.round(num(t.points))) };
  if (typeof o.lastGameAt === "number") d.lastGameAt = o.lastGameAt;
  d.unlocked = Array.isArray(o.unlocked)
    ? o.unlocked.filter((u): u is { id: string; at: number } => !!u && typeof u.id === "string" && typeof u.at === "number").map((u) => ({ id: u.id, at: u.at }))
    : [];
  const run = o.guideRun && typeof o.guideRun === "object" ? (o.guideRun as Record<string, unknown>) : {};
  for (const g of BOARD_GAMES) if (typeof run[g] === "number") d.guideRun[g] = Math.max(0, Math.round(num(run[g])));
  d.graduated = [...new Set(strs(o.graduated, 10).filter(isBoardGame))];
  if (Array.isArray(o.openings))
    d.openings = o.openings
      .filter((x): x is Record<string, unknown> => !!x && typeof x === "object" && typeof x.key === "string" && isBoardGame(x.game))
      .map((x) => ({
        key: (x.key as string).slice(0, 200),
        game: x.game as BoardGame,
        n: Math.max(0, Math.round(num(x.n))),
        desc: typeof x.desc === "string" ? x.desc.slice(0, 80) : "",
        ...(typeof x.name === "string" && /^[\u4e00-\u9fff]{1,6}$/.test(x.name) ? { name: x.name } : {}),
        ...(x.by === "her" || x.by === "tpl" || x.by === "you" ? { by: x.by as "her" | "tpl" | "you" } : {}),
        ...(typeof x.at === "number" ? { at: x.at } : {}),
        ...(x.gone === true ? { gone: true as const } : {}),
        ...(x.nick === true ? { nick: true as const } : {}),
      }))
      .slice(-OPENINGS_KEEP);
  d.openSeeded = o.openSeeded === true;
  d.wager = parseWager(o.wager);
  const mim = o.mimic && typeof o.mimic === "object" ? (o.mimic as Record<string, unknown>) : {};
  for (const g of BOARD_GAMES) {
    const x = mim[g] as { last?: unknown; at?: unknown } | undefined;
    if (x && typeof x.last === "number" && typeof x.at === "number") d.mimic[g] = { last: Math.max(0, Math.round(x.last)), at: x.at };
  }
  const se = o.series as Record<string, unknown> | null | undefined;
  if (se && isBoardGame(se.game) && typeof se.at === "number") d.series = { game: se.game, you: Math.max(0, Math.min(2, Math.round(num(se.you)))), her: Math.max(0, Math.min(2, Math.round(num(se.her)))), at: se.at };
  const tp = o.topics && typeof o.topics === "object" ? (o.topics as Record<string, unknown>) : {};
  d.invite = parseInvite(o.invite);
  d.topics = { ...(typeof tp.critiqueAt === "number" ? { critiqueAt: tp.critiqueAt } : {}), ...(typeof tp.month === "string" && /^\d{4}-\d{2}$/.test(tp.month) ? { month: tp.month } : {}) };
  return d;
}

export interface StoreHooks {
  report(text: string, hint?: string): void;
  clear?(): void;
  warn?(text: string): void;
  now?: () => number;
  /** 存了以后叫一下（报事迹：棋缘到了新阶段）。 */
  saved?: () => void;
}

/** bond.json：读的时候对一遍流水（对不上照流水的改，记一行日志）。 */
export class BondStore {
  data: BondData;
  private readonly file: JsonFile<BondData>;

  constructor(path: string, private readonly hooks: StoreHooks) {
    this.file = new JsonFile({ path, fallback: emptyBond, parse: parseBond, what: "棋缘", report: hooks.report, clear: hooks.clear, now: hooks.now });
    this.data = this.file.load();
    const r = recompute(this.data);
    if (!r.ok) {
      hooks.warn?.(`棋缘的默契和流水对不上（存的 ${this.data.total}，流水算出 ${r.total}），照流水的改`);
      this.data.total = r.total;
      this.data.firsts = r.firsts;
    }
  }

  private holding = false;

  /** 调试模式：拿住 data（不涨默契、不升段、不记「提过」）；false 放开。 */
  hold(on: boolean) {
    this.holding = on;
    holdBond(this.data, on);
  }
  get held() {
    return this.holding;
  }

  save() {
    const ok = this.file.save(this.data);
    this.hooks.saved?.();
    return ok;
  }

  /** 「清掉棋缘」：回到初识。 */
  reset() {
    this.data = emptyBond();
    holdBond(this.data, this.holding);
    this.save();
  }
}
