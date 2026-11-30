// 「跟着你」的水平分（docs/adaptive-level.md §3、§4.1、§4.7）：纯函数。一局的观测（着法质量 → 表现分 p、胜负 s）、
// 更新（久不下把握变小、卡尔曼式的质量那份、Glicko 单局的胜负那份、偏差 bias）、从对局记录补算、挑梯子上的一级、试探局。
// 尺子是她自己的梯子（web/rungs.js，「认真」= 1500）；水平分 μ 的意思是「她用分是 μ 的那一级和你下，你的胜率 50%」。
// 按种分开存（五子棋、象棋、围棋 9 / 13 / 19 路），五子棋、象棋、围棋 9 路会写（13、19 路没有梯子）。LevelStore 读写 level.json（照 bond.json）。
// 常数都是 bench/adaptive-sim.mjs（§7.2 的重抽模拟）调过的，结果在 docs/features.md「跟着你」。

import { GO, GO_QUALITY, GOMOKU, GOMOKU_DEEP_QUALITY, GOMOKU_QUALITY, XIANGQI, XIANGQI_DEEP_QUALITY, XIANGQI_QUALITY, type Rung } from "../web/rungs.js";
import { JsonFile } from "./json-file.js";

export const KINDS = ["gomoku", "xiangqi", "go9", "go13", "go19"] as const;
export type LevelKind = (typeof KINDS)[number];

/** 一局里她用过的一段：哪一级、从第几手（这一局的手数，从 1 起）起。 */
export interface Segment {
  rung: string;
  from: number;
}

/** 存下来的一局观测（§3.3 第 5 条；L3 的突变要用）。 */
export interface Observation {
  at: number;
  p?: number;
  sq?: number;
  s?: number;
  /** 这局的对手分（几段按手数加权）。 */
  e: number;
  rung: string;
  probe?: true;
  rec?: string;
  /** 突变（§6.1，L3）：这局更新之前的 μ、σ，这局的表现分（质量那份的 p + 当时的 bias；没有就用胜负折的）。 */
  mu0?: number;
  sg0?: number;
  x?: number;
  /** 不参与突变判断：指点局、试探局、让子局（L3）。 */
  ex?: true;
  /** 质量那份用的是局后深算：突变只看这种局（cfg.shift.needDeep）。 */
  dp?: true;
}

export interface KindState {
  mu: number;
  sigma: number;
  /** 算了几局（有观测的）。 */
  n: number;
  /** 上一次更新（毫秒）。 */
  at: number;
  bias: number;
  /** 上一局「棋逢对手」用的那一级（下一局挪几级从它算）。 */
  rung: string | null;
  recent: Observation[];
  /** 试探局（§4.7）：下了几局；null 是不试探了（或者从来不用）。 */
  probe: { games: number } | null;
  /** 突变（L3）：上次说飞跃、下滑的时间。 */
  shift: { up: number | null; down: number | null };
}

export interface LevelData {
  v: 1;
  kinds: Partial<Record<LevelKind, KindState>>;
  /** 已经从对局记录补算过的种（§3.4；「让她重新看你的水平」以后清掉）。 */
  seeded: LevelKind[];
  /** 定品（src/pin.ts）：每一种定到了哪一品（0–8，守拙到入神）、哪天定的。只升不降，「让她重新看你的水平」不清。 */
  pin?: Partial<Record<LevelKind, { rank: number; at: number }>>;
}

// ── 常数 ─────────────────────────────

/** 冷启动、最大的把握（§3.3）。 */
export const SIGMA0 = 350;
/** 久不下：每天 σ² 加 c²。 */
export const DECAY_C = 20;
/** 胜负那份的权重（质量和胜负不独立，§3.3 第 3 条）。 */
export const RESULT_W = 0.5;
/** 目标胜率（§4.1，§11 第 3 条定了 55%）。 */
export const TARGET = 0.55;
/** 把握低时往弱里偏：μ' = μ − SHY · max(0, σ − 80)（§3.5）。 */
export const SHY = 0.25;
/** 存最近几局的观测。 */
export const RECENT = 30;

export interface Tuning {
  /** σ_q 再乘几（§7.2 调的：五子棋的质量那份分不开几级，放大噪声 = 少信它）。 */
  qualityScale: number;
  /** bias 每局走几（§3.3 第 4 条，设计初值 8）和封顶。 */
  biasStep: number;
  biasCap: number;
  /** 胜负那份的权重。 */
  resultW: number;
}

/** 试探局（§4.7）每种棋自己的：第一局从哪一级、检查点（你的第几手；象棋数出了开局库以后的步）、检查点上剔掉前几手、至少几手。 */
export interface ProbeConfig {
  start: string;
  /** 检查点上临时的 σ 要 ≤ 这个才换（设计 250；象棋质量那份噪声大，见 XIANGQI_CONFIG）。 */
  maxSigma: number;
  checkpoints: number[];
  opening: number;
  minPlies: number;
}

/** 每种棋的梯子、质量换算、调过的常数（围棋只有 9 路有梯子）。 */
export interface QualityFit {
  beta: number[];
  sigmaQ30: number;
  clamp: [number, number];
}

export interface KindConfig {
  ladder: Rung[];
  quality: QualityFit | null;
  /**
   * 局后深算的换算（web/deep-review.js；bench/ladder.mjs --deep 拟合）和它的 σ_q 再乘几。
   * 没有就不做局后深算。深算的 p 和浅的同一把尺子（梯子的分），所以两种局能混着更新。
   */
  deep?: {
    quality: QualityFit;
    qualityScale: number;
    mix?: "deep" | "avg" | "max";
  };
  /** 质量那份的规矩：剔掉自己的前几手（象棋另剔开局库里的步）、大错线、好棋线、少于几手不出。 */
  opening: number;
  blunder: number;
  good: number;
  decided: number;
  minPlies: number;
  tuning: Tuning;
  /** 原来三档在梯子上是哪一级。 */
  levels: Record<"easy" | "normal" | "hard", string>;
  /** 指点局她落子最低用哪一级（= 手下留情）。 */
  guideMin: string;
  probe: ProbeConfig;
  /** 冷启动的 μ（§3.4；五子棋 1500 = 认真。象棋梯子 X0 才 48，从认真起三局拉不下来，见 XIANGQI_CONFIG）。 */
  prior: number;
  /** 水平突变的门槛（§6.1；L3 用 bench/adaptive-sim.mjs 的突变那两条调过）。 */
  shift: ShiftConfig;
  /**
   * 一局最多挪多少（§3.5）：没有 = 按级数（σ > 150 往上 2、往下 3 级；之后 1、2 级）；
   * points = 按分差（同样的 2 / 3、1 / 2 乘这么多分；至少能挪一级）。象棋 15 级间隔 44–185 分不匀，按分差。
   */
  stepPoints?: number;
}

/**
 * 水平突变的门槛（§6.1、§11 第 10 条 A）：最近 games 局（这种棋的、算了的、不是指点 / 试探 / 让子局）的表现
 * 平均比这几局之前的 μ 高（低）≥ avg、其中至少 eachCount 局各 ≥ each；之前要有把握（σ ≤ maxSigma、已经算了 ≥ minGames 局）。
 * 同一个方向 cooldownDays 天只说一次。判了以后 σ 放到 sigmaAfter（不超过 150：一局挪多少的上限不变，「棋逢对手」不额外挪）。
 * by：「obs」比每局的表现（p + bias）和这几局之前的 μ；「mu」比 μ 走了多少（each 还是看每局）；
 * 「self」比这几局之前的 base 局（参与判断的）表现的平均——人的质量那份整体偏高偏低（L1、L2：几级的 p 对不上分）在两边一起抵掉。
 * needP：只用有质量那份的局（没有的跳过，不算进窗口；只有胜负折的表现分噪声太大）。
 */
export interface ShiftConfig {
  by: "obs" | "mu" | "self" | "llr" | "cusum";
  base?: number;
  needP?: boolean;
  /** 只用局后深算过的局（没深算完、退回浅分析的局跳过，和没有质量那份的一样）。 */
  needDeep?: boolean;
  /** by = llr：「水平变了 ±delta 分」对「没变」的对数似然比，最近 games 局加起来 ≥ h 才算；质量那份的噪声 noise（实测的单局标准差）。 */
  delta?: number;
  noise?: number;
  h?: number;
  /** 胜负要对得上方向：窗口里（含夹在中间的只有胜负的局）实际得分减预期分，飞跃要 ≥ agree、下滑要 ≤ −agree（五子棋梯子两头质量那份是反的）。 */
  agree?: number;
  /** 这几局之前的 μ 高于这个就不判（五子棋的分析只有「认真」那么深：认真往上几级的质量那份分不开，判出来的常常是反的）。 */
  muMax?: number;
  /** by = llr / cusum：质量那份算不算进去（五子棋的质量那份在梯子两头是反的，见 docs/features.md「水平突变」）。 */
  useQuality?: boolean;
  games: number;
  avg: number;
  each: number;
  eachCount: number;
  maxSigma: number;
  minGames: number;
  cooldownDays: number;
  sigmaAfter: number;
}

/** 设计的初值（§11 第 10 条 A）。 */
export const SHIFT_DESIGN: ShiftConfig = { by: "obs", games: 3, avg: 150, each: 100, eachCount: 2, maxSigma: 120, minGames: 8, cooldownDays: 14, sigmaAfter: 150 };

/**
 * 五子棋（L3，bench/adaptive-sim.mjs 调的，docs/features.md「水平突变」）：设计的初值每 100 局乱判约 18 次（一天 3 局、有冷却也有 4 次）：
 * 一半以上的局没有质量那份（只剩胜负折的 ±400），几级的 p 整体偏低 60–160 分，梯子两头的 p 和水平对不上（G5 → G7 的 p 反而往下）。改成：
 * 只看有质量那份的局；和你自己之前 8 局（有质量那份的）的平均比；最近 2 局平均高（低）≥ 250、两局各 ≥ 100；
 * 这几局的胜负也要往这个方向（得分比预期多 0.3 以上）；μ 高过 1350（认真往下一级多）就不判（分析只有认真那么深，判出来的常常是反的）。
 * 局后深算以后（docs/features.md「局后深算」）：只看深算过的局（needDeep）；「μ 高过 1350 不判」去掉了（深算看得出认真往上几级，
 * G5 → G7、G6 → G8 判得出来、判反 0）；深算的质量那份在 G2–G4 噪声更大，门槛只能收紧（2 局平均 ≥ 300、胜负多 0.5），
 * 每一级乱判 ≤ 1 次 / 100 局（G3 0.97 压线）。发现得没变快：≤ 3 局 2% / 2%（浅的 9% / 3%），≤ 10 局 13% / 12%（浅的 20% / 14%）。
 * 试过「深算更新水平分、突变照旧用浅的表现分」：≤ 3 局 3% / 2%、≤ 10 局 9% / 7%，不比这个好，没留。
 */
const GOMOKU_SHIFT: ShiftConfig = { ...SHIFT_DESIGN, by: "self", needP: true, needDeep: true, base: 8, games: 2, avg: 300, each: 100, eachCount: 2, agree: 0.5 };

/**
 * 五子棋：σ_q × 2、bias 每局 50（封 ±300），胜负权重照设计 0.5。bench/adaptive-sim.mjs 试了 σ_q × 1–5、bias 8–50、
 * 权重 0.5 / 1：× 1 时把握说大了（|μ − E| ≤ 2σ 只有 70% 上下），× 3 以上质量那份几乎不起作用、偏差拉不回来；
 * 哪一组「估得准」（第 8 局）都只有 50–60%（五子棋的质量那份分不开 G1–G3、G5–G6，比认真强的看着像 G1–G3）。结果在 docs/features.md「跟着你」。
 */
export const GOMOKU_CONFIG: KindConfig = {
  ladder: GOMOKU,
  quality: GOMOKU_QUALITY,
  deep: { quality: GOMOKU_DEEP_QUALITY, qualityScale: 1 },
  opening: 4,
  blunder: 35,
  good: 3,
  decided: 90,
  minPlies: 8,
  tuning: { qualityScale: 2, biasStep: 50, biasCap: 300, resultW: RESULT_W },
  levels: { easy: "G2", normal: "G6", hard: "G8" },
  guideMin: "G2",
  probe: { start: "G0", checkpoints: [8, 16], opening: 1, minPlies: 4, maxSigma: 250 },
  prior: 1500,
  shift: GOMOKU_SHIFT,
};

/**
 * 象棋（L2 象棋）：剔掉开局库里的步和前 5 回合（你的前 5 步）、只有一步能走的；大错线 250、好棋线 20（§3.6）。
 * 质量那份分不开几级（L1：σ_q30 = 368，只分得出「X0–X1 | X2 | X3–X6 | X7 | X8+」）；常数是 bench/adaptive-sim.mjs xiangqi 调的，
 * 结果在 docs/features.md「棋逢对手：象棋」。15 级间隔不匀（44–185 分），一局挪多少按分差（stepPoints）。
 */
/** 象棋试探局检查点的 σ 门槛、冷启动 μ（bench/adaptive-sim.mjs xiangqi 调的，docs/features.md「棋逢对手：象棋」）。 */
const PROBE_XQ_SIGMA = 320;
/**
 * 象棋的突变门槛（L3，bench/adaptive-sim.mjs xiangqi，docs/features.md「水平突变」）：设计的门槛每 100 局乱判约 18 次、判反最多六成；
 * 质量那份噪声是五子棋的两倍多（σ_q30 约 370），所以比五子棋严：只看有质量那份的局、和自己之前 8 局比，最近 3 局平均高（低）≥ 500、
 * 至少 2 局各 ≥ 200，胜负得分比预期多 0.9 以上。合起来约 0.4 次 / 100 局（一天 3 局有冷却），X8、X9 约 1.2–1.4 次。
 * 局后深算以后只看深算过的局（needDeep），门槛没改：深算的质量那份和浅的差不多，放松了乱判就过线（docs/features.md「局后深算」）。
 * 象棋暂时关掉局后深算（几乎没收益、每局多占 1.5–2.5 分钟 CPU），突变照旧用浅的。
 */
const XQ_SHIFT: ShiftConfig = { ...SHIFT_DESIGN, by: "self", needP: true, base: 8, games: 3, avg: 500, each: 200, eachCount: 2, agree: 0.9 };
const XQ_PRIOR = 550;
export const XIANGQI_CONFIG: KindConfig = {
  ladder: XIANGQI,
  quality: XIANGQI_QUALITY,
  // 局后深算暂时关掉；要开回来把下一行的注释去掉，XQ_SHIFT 加回 needDeep: true
  // deep: { quality: XIANGQI_DEEP_QUALITY, qualityScale: 1.5 },
  opening: 5,
  blunder: 250,
  good: 20,
  decided: 90,
  minPlies: 8,
  tuning: { qualityScale: 1.5, biasStep: 50, biasCap: 300, resultW: RESULT_W },
  levels: { easy: "X2", normal: "X12", hard: "X14" },
  guideMin: "X2",
  probe: { start: "X0", checkpoints: [8, 16], opening: 0, minPlies: 4, maxSigma: PROBE_XQ_SIGMA },
  prior: XQ_PRIOR,
  stepPoints: 120,
  shift: XQ_SHIFT,
};

/** 梯子上原来三档是哪几级（围棋的梯子级数调过几轮，按 level 找）。 */
const levelIds = (ladder: Rung[]) => {
  const id = (lv: string) => ladder.find((r) => r.level === lv)!.id;
  return { easy: id("easy"), normal: id("normal"), hard: id("hard") };
};

/**
 * 围棋 9 路（L1 / L2 围棋）：观测是 go-analysis.js 的 observation(ply)——损失（胜率差的百分点）、战术错（tac，算大错）、
 * 停一手（only）；剔掉你的前 2 手（9 路前 4 手）、局势分 ≥ 90 的（胜率饱和）。大错线 20、好棋线 3（G2a 的分档）。
 * 质量那份噪声大（MCTS 的胜率同一局面换种子差约 2 个百分点、损失是两次相减），分析只有 3000 次模拟（和手下留情差不多深）。
 * 常数是 bench/adaptive-sim.mjs go 调的（docs/features.md「棋逢对手：围棋」）：σ_q × 1.5、冷启动 μ 1000、检查点把握 ≤ 300、一局挪多少按分差 120。
 * 13、19 路没有梯子（按「认真」下）。没有 deep：局后深算评估了没接（docs/features.md「局后深算：围棋值不值」）。
 * 突变（GO9_SHIFT）：最近 3 局平均 ≥ 550、2 局各 ≥ 250、胜负多 0.9；450 / 200 时有三级乱判过 1 次 / 100 局。
 */
export const GO9_SHIFT: ShiftConfig = { ...SHIFT_DESIGN, by: "self", needP: true, base: 8, games: 3, avg: 550, each: 250, eachCount: 2, agree: 0.9 };
export const GO9_CONFIG: KindConfig = {
  ladder: GO,
  quality: GO_QUALITY,
  opening: 2,
  blunder: 20,
  good: 3,
  decided: 90,
  minPlies: 8,
  tuning: { qualityScale: 1.5, biasStep: 50, biasCap: 300, resultW: RESULT_W },
  levels: levelIds(GO),
  guideMin: levelIds(GO).easy,
  probe: { start: GO[0].id, checkpoints: [8, 16], opening: 1, minPlies: 4, maxSigma: 300 },
  prior: 1000,
  stepPoints: 120,
  shift: GO9_SHIFT,
};

export const CONFIGS: Partial<Record<LevelKind, KindConfig>> = { gomoku: GOMOKU_CONFIG, xiangqi: XIANGQI_CONFIG, go9: GO9_CONFIG };

// ── 一局的观测（§3.2）─────────────────────────────

/** 你的一手（按先后）：下之前的局势分（你那边看，−100–100）、差多少、是不是只有一步能下、是不是开局库里的（象棋）。 */
export interface YourMove {
  before: number | null;
  diff: number | null;
  only?: boolean;
  book?: boolean;
  /** 围棋：这一手有战术错（送吃、逃征子……，准的）：算大错，损失按大错线算。 */
  tac?: boolean;
}

export interface Features {
  n: number;
  m: number;
  b: number;
  a: number;
}

/** 三个特征（§3.2 (a)）：剔掉前几手、开局库里的、只有一步的、早就定了的；少于 minPlies 手回 null。 */
export function features(moves: YourMove[], cfg: KindConfig, opts: { opening?: number; minPlies?: number } = {}): Features | null {
  const opening = opts.opening ?? cfg.opening;
  const min = opts.minPlies ?? cfg.minPlies;
  let n = 0;
  let sum = 0;
  let bl = 0;
  let good = 0;
  moves.forEach((mv, k) => {
    if (k < opening || mv.only || mv.book || mv.diff === null || mv.before === null) return;
    if (Math.abs(mv.before) >= cfg.decided) return;
    const d = mv.tac ? Math.max(mv.diff, cfg.blunder) : mv.diff;
    n++;
    sum += Math.min(d, cfg.blunder);
    if (d >= cfg.blunder) bl++;
    if (d <= cfg.good) good++;
  });
  if (n < min || n === 0) return null;
  return { n, m: sum / n, b: bl / n, a: good / n };
}

/** 特征 → 表现分 p 和它的噪声 σ_q（§3.2 (a) 3–4）。mult：指导局 × 1.5。 */
export function quality(f: Features, cfg: KindConfig, mult = 1, deep = false): { p: number; sq: number } | null {
  const q = deep ? cfg.deep?.quality : cfg.quality;
  if (!q) return null;
  const [b0, b1, b2, b3] = q.beta;
  const raw = b0 + b1 * Math.log(1 + f.m) + b2 * f.b + b3 * f.a;
  const p = Math.max(q.clamp[0], Math.min(q.clamp[1], raw));
  const scale = deep ? cfg.deep!.qualityScale : cfg.tuning.qualityScale;
  const sq = Math.max(q.sigmaQ30 * Math.sqrt(30 / f.n), q.sigmaQ30 * 0.7) * mult * scale;
  return { p, sq };
}

/** 算数的手是哪几手（mine 里的下标，和 features 剔的一样）：局后深算只算这几手。 */
export function countedIndices(moves: YourMove[], cfg: KindConfig): number[] {
  const out: number[] = [];
  moves.forEach((mv, k) => {
    if (k < cfg.opening || mv.only || mv.book || mv.diff === null || mv.before === null) return;
    if (Math.abs(mv.before) >= cfg.decided) return;
    out.push(k);
  });
  return out;
}

/** 局后深算的一手（mine 里的下标）：下之前的局势分、差多少（算不出是 null）。 */
export interface DeepMove {
  index: number;
  before: number | null;
  diff: number | null;
}

/**
 * 深算以后的着法：深算过的手换成深算的分，没深算的手（本来就不算数的）diff 写成 null（不算）。
 * 深算发现早就定了（局势分 ≥ 90）的手，features 照样剔掉。
 */
export function deepMoves(moves: YourMove[], deep: DeepMove[]): YourMove[] {
  const by = new Map(deep.map((d) => [d.index, d]));
  return moves.map((mv, k) => {
    const d = by.get(k);
    return d ? { ...mv, before: d.before, diff: d.diff } : { ...mv, diff: null };
  });
}

/** 一局她用过的几段 → 对手分和它的误差（按她在每一段下了几手加权，§4.7「记账」）。turns 是这局一共几手。 */
export function opponentOf(segments: Segment[], turns: number, cfg: KindConfig): { e: number; sigmaR: number; rung: string } {
  const segs = segments.length ? segments : [{ rung: cfg.ladder[0].id, from: 1 }];
  let w = 0;
  let e = 0;
  let s2 = 0;
  let main = segs[0];
  let mainLen = -1;
  segs.forEach((sg, k) => {
    const end = k + 1 < segs.length ? segs[k + 1].from : turns + 1;
    const len = Math.max(0, end - sg.from);
    const r = rungOf(cfg, sg.rung);
    if (!r || !len) return;
    w += len;
    e += r.rating * len;
    s2 += r.sigma * r.sigma * len;
    if (len > mainLen) {
      main = sg;
      mainLen = len;
    }
  });
  if (!w) {
    const r = rungOf(cfg, segs[0].rung) ?? cfg.ladder[0];
    return { e: r.rating, sigmaR: r.sigma, rung: r.id };
  }
  return { e: e / w, sigmaR: Math.sqrt(s2 / w), rung: main.rung };
}

export const rungOf = (cfg: KindConfig, id: string | null | undefined) => (id ? (cfg.ladder.find((r) => r.id === id) ?? null) : null);
const indexOf = (cfg: KindConfig, id: string | null | undefined) => (id ? cfg.ladder.findIndex((r) => r.id === id) : -1);

// ── 更新（§3.3）─────────────────────────────

export function freshState(now: number, mu = 1500): KindState {
  return { mu, sigma: SIGMA0, n: 0, at: now, bias: 0, rung: null, recent: [], probe: null, shift: { up: null, down: null } };
}

const Q = Math.LN10 / 400;
const g = (s: number) => 1 / Math.sqrt(1 + (3 * Q * Q * s * s) / (Math.PI * Math.PI));
/** 你对分是 e 的那一级的胜率（Glicko 的 E）。 */
export const expected = (mu: number, e: number, sigmaR = 0) => 1 / (1 + Math.pow(10, (-g(sigmaR) * (mu - e)) / 400));

/** 久不下，把握变小（§3.3 第 1 条）。 */
export function decay(st: KindState, now: number): KindState {
  const days = Math.max(0, (now - st.at) / 86_400_000);
  const s2 = Math.min(SIGMA0 * SIGMA0, st.sigma * st.sigma + DECAY_C * DECAY_C * days);
  return { ...st, sigma: Math.sqrt(s2), at: Math.max(st.at, now) };
}

/** 质量那份（卡尔曼式）。 */
export function applyQuality(st: KindState, p: number, sq: number): KindState {
  const s2 = st.sigma * st.sigma;
  const K = s2 / (s2 + sq * sq);
  return { ...st, mu: st.mu + K * (p + st.bias - st.mu), sigma: Math.sqrt((1 - K) * s2) };
}

/** 胜负那份（Glicko-1 单局，权重 w）和偏差（只看胜负）。 */
export function applyResult(st: KindState, s: number, e: number, sigmaR: number, t: Tuning): KindState {
  const gg = g(sigmaR);
  const E = expected(st.mu, e, sigmaR);
  const d2 = 1 / (Q * Q * gg * gg * E * (1 - E));
  const s2 = st.sigma * st.sigma;
  const w = t.resultW;
  const mu = st.mu + (w * Q * gg * (s - E)) / (1 / s2 + 1 / d2);
  const sigma = Math.sqrt(1 / (1 / s2 + w / d2));
  const bias = Math.max(-t.biasCap, Math.min(t.biasCap, st.bias + t.biasStep * (s - E)));
  return { ...st, mu, sigma, bias };
}

export interface GameObservation {
  at: number;
  /** 你的手（按先后）；没有就只用胜负。 */
  moves?: YourMove[];
  /** 胜负：1 赢、0.5 和、0 输；null 不用胜负（指导局、让子局）。 */
  s: number | null;
  segments: Segment[];
  turns: number;
  /** 指导局：σ_q × 1.5、不用胜负。 */
  guide?: boolean;
  probe?: boolean;
  rec?: string;
  /** 让子局（L3：不参与突变判断）。 */
  handicap?: boolean;
  /** 只给 bench/adaptive-sim.mjs 用：「人那样偏的」——表现分整体挪多少。 */
  pShift?: number;
  /** moves 是局后深算的（deepMoves）：用深算的换算（cfg.deep）。 */
  deep?: boolean;
  /** 深算时对局里的浅着法（cfg.deep.mix 是 avg / max 时和深算的表现分合起来）。 */
  shallow?: YourMove[];
}

/** 一局下完更新一次（§3.3）；什么观测都没有就原样回。 */
export function observe(st0: KindState, o: GameObservation, cfg: KindConfig): KindState {
  let st = decay(st0, o.at);
  const opp = opponentOf(o.segments, o.turns, cfg);
  const f = o.moves ? features(o.moves, cfg) : null;
  const deep = !!o.deep && !!cfg.deep;
  let q = f ? quality(f, cfg, o.guide ? 1.5 : 1, deep) : null;
  // 深算、浅分析的表现分合起来（cfg.deep.mix）：浅的那份分得开中间几级，深的分得开上面几级
  const mix = deep ? (cfg.deep!.mix ?? "deep") : "deep";
  const fs = deep && o.shallow ? features(o.shallow, cfg) : null;
  const qs = fs ? quality(fs, cfg, o.guide ? 1.5 : 1, false) : null;
  if (q && mix !== "deep" && qs) q = { p: mix === "max" ? Math.max(q.p, qs.p) : (q.p + qs.p) / 2, sq: q.sq };
  const s = o.guide ? null : o.s;
  if (!q && s === null) return st0;
  const before = st;
  if (q) st = applyQuality(st, q.p + (o.pShift ?? 0), q.sq);
  if (s !== null) st = applyResult(st, s, opp.e, opp.sigmaR, cfg.tuning);
  // 突变用的表现分：质量那份（和更新里一样带上 bias）；没有就用胜负折一个（赢 = 对手分 + 400，输 − 400）
  const x = q ? q.p + (o.pShift ?? 0) + before.bias : opp.e + 800 * ((s as number) - 0.5);
  const ob: Observation = {
    at: o.at,
    ...(q ? { p: Math.round(q.p), sq: Math.round(q.sq) } : {}),
    ...(s !== null ? { s } : {}),
    e: Math.round(opp.e),
    rung: opp.rung,
    ...(o.probe ? { probe: true as const } : {}),
    ...(o.rec ? { rec: o.rec } : {}),
    mu0: Math.round(before.mu),
    sg0: Math.round(before.sigma),
    x: Math.round(x),
    ...(o.guide || o.probe || o.handicap ? { ex: true as const } : {}),
    ...(q && deep ? { dp: true as const } : {}),
  };
  return { ...st, n: st.n + 1, recent: [...st.recent, ob].slice(-RECENT) };
}

// ── 挑级（§3.5、§4.1）─────────────────────────────

/** 她该用的分 E*：往弱里偏过的 μ'，再按目标胜率往下挪（55% 时低 35 分）。 */
export function targetRating(st: Pick<KindState, "mu" | "sigma">, target = TARGET): number {
  const shy = st.mu - SHY * Math.max(0, st.sigma - 80);
  return shy - 400 * Math.log10(target / (1 - target));
}

export function nearest(cfg: KindConfig, rating: number): number {
  let best = 0;
  cfg.ladder.forEach((r, i) => {
    if (Math.abs(r.rating - rating) < Math.abs(cfg.ladder[best].rating - rating)) best = i;
  });
  return best;
}

/**
 * 下一局用哪一级：E* 最近的一级，再限一局挪多少（σ > 150 往上 2、往下 3；之后往上 1、往下 2）。
 * 按级数（五子棋）；cfg.stepPoints 有的按分差（象棋）：离上一局那一级的分最多往上 up × stepPoints、往下 down × stepPoints，
 * 窗口里离 E* 最近的一级；窗口里一级都没有时往那个方向挪一级。
 */
export function pickRung(st: KindState, cfg: KindConfig, target = TARGET): Rung {
  const want = targetRating(st, target);
  let i = nearest(cfg, want);
  const last = indexOf(cfg, st.rung);
  if (last >= 0) {
    const [up, down] = st.sigma > 150 ? [2, 3] : [1, 2];
    if (!cfg.stepPoints) i = Math.max(last - down, Math.min(last + up, i));
    else if (i !== last) {
      const base = cfg.ladder[last].rating;
      const lo = base - down * cfg.stepPoints;
      const hi = base + up * cfg.stepPoints;
      const dir = Math.sign(i - last);
      let best = last + dir;
      for (let j = last + dir; j >= 0 && j < cfg.ladder.length && j !== i + dir; j += dir) {
        const r = cfg.ladder[j].rating;
        if (r < lo || r > hi) break;
        best = j;
      }
      i = dir > 0 ? Math.min(i, best) : Math.max(i, best);
    }
  }
  return cfg.ladder[i];
}

/** 指点局她落子用哪一级（§11 第 7 条 A）：水平分最近的一级再高 2 级，最低「手下留情」；没把握（σ > 200）时 null（照旧）。 */
export function guideRung(st: KindState | undefined, cfg: KindConfig): Rung | null {
  if (!st || st.probe || st.sigma > 200) return null;
  const min = Math.max(0, indexOf(cfg, cfg.guideMin));
  const i = Math.min(cfg.ladder.length - 1, Math.max(min, nearest(cfg, st.mu) + 2));
  return cfg.ladder[i];
}

// ── 水平突变（§6，L3）─────────────────────────────

export type ShiftDir = "up" | "down";

export interface Shift {
  dir: ShiftDir;
  /** 这几局之前的 μ、现在的 μ（给「她原来觉得……现在……」用，不给模型看数）。 */
  from: number;
  to: number;
  /** 这几局的时间（下滑的由头「隔了很久」用）、窗口之前那一局的时间。 */
  ats: number[];
  prevAt: number | null;
}

/**
 * 这一局更新完以后判一次（§6.1）：只在这一局本身参与判断时判（指点、试探、让子局不判）；
 * 取最近 cfg.shift.games 局参与判断的观测（中间夹着的指点局这些跳过），和这几局之前的 μ 比。冷却按 st.shift。
 */
export function detectShift(st: KindState, cfg: KindConfig, now: number): Shift | null {
  const sc = cfg.shift;
  const rec = st.recent;
  const skip = (o: Observation) => !!o.ex || (!!sc.needP && o.p === undefined) || (!!sc.needDeep && !o.dp);
  const last = rec[rec.length - 1];
  if (!last || skip(last) || last.x === undefined) return null;
  if (sc.by === "cusum") return cusum(st, cfg, now);
  const idx: number[] = [];
  let k = rec.length - 1;
  for (; k >= 0 && idx.length < sc.games; k--) {
    const o = rec[k];
    if (skip(o)) continue;
    // 老的观测（L3 以前存的）没有 μ0、表现分：凑不够就不判
    if (o.x === undefined || o.mu0 === undefined || o.sg0 === undefined) return null;
    idx.unshift(k);
  }
  if (idx.length < sc.games) return null;
  const first = rec[idx[0]];
  const nBefore = st.n - (rec.length - idx[0]);
  if (nBefore < sc.minGames || first.sg0! > sc.maxSigma) return null;
  const mu0 = first.mu0!;
  if (sc.muMax !== undefined && mu0 > sc.muMax) return null;
  let base = mu0;
  if (sc.by === "self" || sc.by === "llr") {
    // 这几局之前、参与判断的、有质量那份的 base 局：表现分的平均（人的质量那份整体偏高偏低，两边一起抵掉）
    const prev: number[] = [];
    for (; k >= 0 && prev.length < (sc.base ?? 8); k--) if (!skip(rec[k]) && rec[k].p !== undefined && rec[k].x !== undefined) prev.push(rec[k].x!);
    if (prev.length < (sc.base ?? 8)) {
      if (sc.by === "self") return null;
    } else base = prev.reduce((a, b) => a + b, 0) / prev.length;
  }
  let dir: ShiftDir | null = null;
  if (sc.by === "llr") {
    const D = sc.delta ?? 200;
    const q2 = 2 * (sc.noise ?? 170) ** 2;
    // 每一局：质量那份（高斯，和自己以前比）+ 胜负那份（和这几局之前的 μ 比）
    const one = (o: Observation, sign: number) => {
      let l = 0;
      if (o.p !== undefined) {
        const d = o.x! - base;
        l += (d * d - (d - sign * D) ** 2) / q2;
      }
      if (o.s !== undefined) {
        const e0 = expected(mu0, o.e);
        const e1 = expected(mu0 + sign * D, o.e);
        l += o.s * Math.log(e1 / e0) + (1 - o.s) * Math.log((1 - e1) / (1 - e0));
      }
      return l;
    };
    const per = (sign: number) => idx.map((k) => one(rec[k], sign));
    const up = per(1);
    const down = per(-1);
    const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
    const pickDir = (d: ShiftDir, a: number[]) => sum(a) >= (sc.h ?? 3) && a.filter((v) => v > 0).length >= sc.eachCount;
    dir = pickDir("up", up) ? "up" : pickDir("down", down) ? "down" : null;
  } else {
    const diffs = idx.map((k) => rec[k].x! - base);
    const avg = sc.by === "mu" ? st.mu - base : diffs.reduce((a, b) => a + b, 0) / diffs.length;
    dir = avg >= sc.avg ? "up" : avg <= -sc.avg ? "down" : null;
    if (dir && diffs.filter((d) => (dir === "up" ? 1 : -1) * d >= sc.each).length < sc.eachCount) dir = null;
  }
  if (dir && sc.agree !== undefined) {
    let surplus = 0;
    for (let j = idx[0]; j < rec.length; j++) {
      const o = rec[j];
      if (!o.ex && o.s !== undefined && o.mu0 !== undefined) surplus += o.s - expected(o.mu0, o.e);
    }
    if ((dir === "up" ? 1 : -1) * surplus < sc.agree) dir = null;
  }
  if (!dir) return null;
  const said = st.shift[dir];
  if (said !== null && now - said < sc.cooldownDays * 86_400_000) return null;
  const prev = idx[0] > 0 ? rec[idx[0] - 1].at : null;
  return { dir, from: mu0, to: st.mu, ats: idx.map((k) => rec[k].at), prevAt: prev };
}

/** 一局的对数似然比：「水平是 μ0 + sign · D」对「是 μ0」。胜负那份是 Glicko 的胜率，质量那份是高斯（噪声 noise）。 */
function gameLlr(o: Observation, sign: number, sc: ShiftConfig): number {
  const D = sc.delta ?? 200;
  const mu0 = o.mu0!;
  let l = 0;
  if (sc.useQuality && o.p !== undefined && o.x !== undefined) {
    const d = o.x - mu0;
    l += (d * d - (d - sign * D) ** 2) / (2 * (sc.noise ?? 170) ** 2);
  }
  if (o.s !== undefined) {
    const e0 = expected(mu0, o.e);
    const e1 = expected(mu0 + sign * D, o.e);
    l += o.s * Math.log(e1 / e0) + (1 - o.s) * Math.log((1 - e1) / (1 - e0));
  }
  return l;
}

/**
 * by = cusum：每一局（参与判断的、之前已经有把握的）算一次「变了 ±D」对「没变」的似然比，累加（CUSUM：掉到 0 以下就从 0 起），
 * 到 h 就判；上次判过这个方向的，从那以后重新累加。另要最近 games 局里至少 eachCount 局是往这个方向的（不是很久以前攒下的）。
 */
function cusum(st: KindState, cfg: KindConfig, now: number): Shift | null {
  const sc = cfg.shift;
  const rec = st.recent;
  const result = (dir: ShiftDir): Shift | null => {
    const sign = dir === "up" ? 1 : -1;
    const since = st.shift[dir] ?? -Infinity;
    let S = 0;
    let start = -1;
    const used: number[] = [];
    rec.forEach((o, k) => {
      const nBefore = st.n - (rec.length - k);
      if (o.ex || o.at <= since || o.mu0 === undefined || o.sg0 === undefined || o.x === undefined) return;
      if (nBefore < sc.minGames || o.sg0 > sc.maxSigma) {
        S = 0;
        return;
      }
      const l = gameLlr(o, sign, sc);
      if (S === 0) start = k;
      S = Math.max(0, S + l);
      if (S === 0) start = -1;
      used.push(k);
    });
    if (S < (sc.h ?? 3) || start < 0) return null;
    const lastK = used.slice(-sc.games);
    if (lastK.length < sc.games || lastK.filter((k) => gameLlr(rec[k], sign, sc) > 0).length < sc.eachCount) return null;
    const said = st.shift[dir];
    if (said !== null && now - said < sc.cooldownDays * 86_400_000) return null;
    const runK = used.filter((k) => k >= start);
    return { dir, from: rec[start].mu0!, to: st.mu, ats: runK.map((k) => rec[k].at), prevAt: start > 0 ? rec[start - 1].at : null };
  };
  return result("up") ?? result("down");
}

/** 判了以后：记下这个方向说过的时间；σ 放到至少 sigmaAfter（μ 跟得快一点）。挑级照常（下一局 pickRung 自己会跟上，不额外挪）。 */
export function markShift(st: KindState, dir: ShiftDir, now: number, cfg: KindConfig): KindState {
  return { ...st, sigma: Math.max(st.sigma, cfg.shift.sigmaAfter), shift: { ...st.shift, [dir]: now } };
}

type Tier = "easy" | "normal" | "hard";
const TIER_NAME: Record<Tier, string> = { easy: "手下留情", normal: "认真", hard: "全力以赴" };

/**
 * 水平说成和她三档比的话（§6.3；不带数）：按 μ 落在梯子上「手下留情」「认真」「全力以赴」那三级的哪里。
 * 离某一档 near 分以内是「和……差不多」；两档中间靠上的那三成是「快到……了」。
 */
export function tierWords(mu: number, cfg: KindConfig): string {
  const r = (t: Tier) => rungOf(cfg, cfg.levels[t])!.rating;
  const [e, n, h] = [r("easy"), r("normal"), r("hard")];
  const near = 60;
  const between = (lo: number, hi: number, a: Tier, b: Tier, mid: string) =>
    mu >= hi - (hi - lo) * 0.3 ? `快到${TIER_NAME[b]}了` : mu > lo + near ? mid : `和${TIER_NAME[a]}差不多`;
  if (mu < e - near) return `比${TIER_NAME.easy}还弱一点`;
  if (mu <= e + near) return `和${TIER_NAME.easy}差不多`;
  if (mu < n - near) return between(e, n - near, "easy", "normal", `在${TIER_NAME.easy}和${TIER_NAME.normal}之间`);
  if (mu <= n + near) return `和${TIER_NAME.normal}差不多`;
  if (mu < h - near) return between(n, h - near, "normal", "hard", `比${TIER_NAME.normal}强`);
  if (mu <= h + near) return `和${TIER_NAME.hard}差不多`;
  return `比${TIER_NAME.hard}还强`;
}

/** 下滑的由头（§6.1）：插件查，最多挑两件（深夜在前，连着下的盘数 / 时间其次；隔了很久只在别的都没有时）。 */
export interface SlumpFacts {
  /** 现在几点几分（本机）。 */
  hour: number;
  minute: number;
  /** 这一阵（两局之间隔不到 10 分钟算连着）连着下了几盘（算上这盘）、从第一盘开始多少分钟。 */
  runGames: number;
  runMinutes: number;
  /** 这几局之前隔了多少天没下这种棋（没有是 null）。 */
  awayDays: number | null;
}

export const SLUMP = { lateFrom: 23, lateTo: 5, games: 4, minutes: 60, awayDays: 14, runGap: 10 * 60_000 } as const;

export function slumpReasons(f: SlumpFacts): string[] {
  const out: string[] = [];
  if (f.hour >= SLUMP.lateFrom || f.hour < SLUMP.lateTo) out.push(`现在 ${String(f.hour).padStart(2, "0")}:${String(f.minute).padStart(2, "0")}，很晚了`);
  if (f.runGames >= SLUMP.games) out.push(`今天已经连着下了 ${f.runGames} 盘`);
  else if (f.runMinutes >= SLUMP.minutes) out.push(`这一阵已经下了${f.runMinutes < 120 ? "一" : ` ${Math.floor(f.runMinutes / 60)} `}个多小时`);
  if (!out.length && f.awayDays !== null && f.awayDays >= SLUMP.awayDays) out.push(`这几盘之前有 ${f.awayDays} 天没下了，手生`);
  return out.slice(0, 2);
}

// ── 试探局（§4.7）─────────────────────────────

/** 试探局几种棋都一样的（第一局从哪一级、检查点在每种棋的 cfg.probe：五子棋 G0、象棋 X0，都比「手下留情」低两级）。 */
export const PROBE = {
  /** 最多几局。 */
  games: 3,
  /** σ 到这里就不试探了。 */
  doneSigma: 200,
  /** 五子棋的（老代码、测试用；每种棋看 cfg.probe）。 */
  start: GOMOKU_CONFIG.probe.start,
  checkpoints: GOMOKU_CONFIG.probe.checkpoints,
  /** 临时的 σ 要 ≤ 这个才换；一次最多挪几级、一局最多换几次；局面不平静最多顺延几手。 */
  maxSigma: 250,
  maxStep: 2,
  maxSwitches: 2,
  delay: 6,
};

/** 要不要进试探局：这种棋没有把握（补算以后 σ 还 > 200，或者从来没下过）。 */
export function needsProbe(st: KindState | undefined): boolean {
  return !st || st.sigma > PROBE.doneSigma;
}

/** 开一局「跟着你」：这局用哪一级、是不是试探局。st 是 undefined 时（从来没下过）就是试探局第一局。 */
export function planGame(st: KindState | undefined, cfg: KindConfig): { rung: Rung; probe: boolean } {
  if (!st) return { rung: rungOf(cfg, cfg.probe.start) ?? cfg.ladder[0], probe: true };
  if (st.probe && st.sigma > PROBE.doneSigma) {
    if (st.probe.games === 0) return { rung: rungOf(cfg, cfg.probe.start) ?? cfg.ladder[0], probe: true };
    return { rung: pickRung(st, cfg), probe: true };
  }
  return { rung: pickRung(st, cfg), probe: false };
}

/** 开始试探（没有记录、或者补算以后还没把握）。 */
export function startProbe(st: KindState): KindState {
  return { ...st, probe: { games: 0 } };
}

/** 一局试探局下完：数一局；够 3 局或者 σ ≤ 200 就不试探了。 */
export function afterProbe(st: KindState): KindState {
  if (!st.probe) return st;
  const games = st.probe.games + 1;
  return { ...st, probe: games >= PROBE.games || st.sigma <= PROBE.doneSigma ? null : { games } };
}

/**
 * 试探局的检查点（§4.7）：用这一局到这里你的着法（加上前面的试探局，已经在 st 里）重算一个临时的 μ（只有质量那份），
 * 和她现在这一级差 ≥ 1 级、临时 σ ≤ 250 就换；一次最多 2 级；往下只在第一个检查点；一局最多换 2 次。回要换成的那一级，不换回 null。
 */
export function checkpoint(
  st: KindState,
  moves: YourMove[],
  current: string,
  at: { index: number; switches: number },
  cfg: KindConfig,
): Rung | null {
  if (at.switches >= PROBE.maxSwitches) return null;
  const f = features(moves, cfg, { opening: cfg.probe.opening, minPlies: cfg.probe.minPlies });
  // 检查点只是粗分（G0 和会挡活三的人一眼分得出来）：用没放大的 σ_q（§7.2 放大的是「几级分不开」那部分）
  const q = f ? quality(f, cfg, 1 / cfg.tuning.qualityScale) : null;
  if (!q) return null;
  const prov = applyQuality(st, q.p, q.sq);
  if (prov.sigma > cfg.probe.maxSigma) return null;
  const cur = indexOf(cfg, current);
  if (cur < 0) return null;
  const want = nearest(cfg, targetRating(prov));
  if (want === cur) return null;
  if (want < cur && at.index > 0) return null;
  const step = Math.max(-PROBE.maxStep, Math.min(PROBE.maxStep, want - cur));
  return cfg.ladder[cur + step];
}

// ── 从对局记录补算（§3.4）─────────────────────────────

/** 对局记录里的一局（records.ts 的 GameRecord 的一部分）。 */
export interface PastGame {
  at: number;
  game: string;
  mode: string;
  level: string;
  you: string;
  result: "you" | "her" | "draw" | null;
  moves: { by: string; score: number | null; diff: number | null; only?: boolean; tactical?: number }[];
  rungs?: Segment[];
  probe?: boolean;
  /** 让子局（象棋）：只用质量、不用胜负（§3.2、§11 第 9 条）。 */
  handicap?: boolean;
  id?: string;
}

/** 原来三档在梯子上是哪一级（五子棋；每种棋看 cfg.levels）。 */
export const LEVEL_RUNG: Record<string, string> = GOMOKU_CONFIG.levels;

/** 你的一手：下之前的局势分是上一手下完的分（你那边看）。象棋另带「是不是开局库里的」。 */
export function yourMoves(moves: (PastGame["moves"][number] & { book?: boolean })[]): YourMove[] {
  const out: YourMove[] = [];
  moves.forEach((m, k) => {
    if (m.by !== "you") return;
    const before = k === 0 ? 0 : moves[k - 1].score;
    out.push({ before, diff: m.diff, ...(m.only ? { only: true } : {}), ...(m.book ? { book: true } : {}), ...(m.tactical ? { tac: true } : {}) });
  });
  return out;
}

/** 至少几手的局才算（和棋缘的「不到 10 手不算」一样）。 */
export const MIN_TURNS = 10;

/**
 * 最近的对局记录（旧的在前）一局一局喂进去：只要这种棋、对弈、下完了、够手数的；指点局整局跳过
 * （旧记录没存每一手用没用帮助，分不出来；正在下的指点局只跳过用了帮助的手，见 index.ts）。让子局只用质量。
 */
export function seedFrom(st0: KindState, games: (PastGame & { moves: (PastGame["moves"][number] & { book?: boolean })[] })[], cfg: KindConfig): KindState {
  let st = st0;
  for (const r of [...games].sort((a, b) => a.at - b.at)) {
    if (r.mode !== "play" || !r.result || r.moves.length < MIN_TURNS) continue;
    const lv = cfg.levels[r.level as keyof KindConfig["levels"]];
    const segments = r.rungs?.length ? r.rungs : lv ? [{ rung: lv, from: 1 }] : null;
    if (!segments) continue;
    const s = r.handicap ? null : r.result === "you" ? 1 : r.result === "draw" ? 0.5 : 0;
    st = observe(
      st,
      { at: r.at, moves: yourMoves(r.moves), s, segments, turns: r.moves.length, ...(r.id ? { rec: r.id } : {}), ...(r.handicap ? { handicap: true } : {}), ...(r.probe ? { probe: true } : {}) },
      cfg,
    );
  }
  return st;
}

// ── level.json ─────────────────────────────

export function emptyLevel(): LevelData {
  return { v: 1, kinds: {}, seeded: [] };
}

const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);

function parseState(raw: unknown): KindState | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.mu !== "number" || typeof r.sigma !== "number") throw new Error("水平分缺 mu / sigma");
  const recent = Array.isArray(r.recent)
    ? (r.recent as Observation[]).filter((o) => o && typeof o.at === "number" && typeof o.e === "number" && typeof o.rung === "string").slice(-RECENT)
    : [];
  const probe = r.probe && typeof r.probe === "object" ? { games: num((r.probe as { games?: unknown }).games, 0, PROBE.games, 0) } : null;
  const shift = (r.shift ?? {}) as { up?: unknown; down?: unknown };
  return {
    mu: num(r.mu, 0, 4000, 1500),
    sigma: num(r.sigma, 1, SIGMA0, SIGMA0),
    n: Math.round(num(r.n, 0, 1e6, 0)),
    at: num(r.at, 0, 1e15, 0),
    bias: num(r.bias, -500, 500, 0),
    rung: typeof r.rung === "string" ? r.rung : null,
    recent,
    probe,
    shift: { up: typeof shift.up === "number" ? shift.up : null, down: typeof shift.down === "number" ? shift.down : null },
  };
}

/** level.json 里的 pin（定品）：只留认得的种、0–8 的整数。 */
export function parsePin(raw: unknown): LevelData["pin"] {
  if (!raw || typeof raw !== "object") return undefined;
  const out: NonNullable<LevelData["pin"]> = {};
  for (const k of KINDS) {
    const p = (raw as Record<string, unknown>)[k] as { rank?: unknown; at?: unknown } | undefined;
    if (!p || typeof p !== "object" || !Number.isInteger(p.rank)) continue;
    out[k] = { rank: Math.max(0, Math.min(8, p.rank as number)), at: typeof p.at === "number" && Number.isFinite(p.at) ? p.at : 0 };
  }
  return Object.keys(out).length ? out : undefined;
}

export function parseLevel(raw: unknown): LevelData {
  const r = raw as Partial<LevelData> | null;
  if (!r || r.v !== 1 || typeof r.kinds !== "object" || !r.kinds) throw new Error("不是 level.json v1");
  const out = emptyLevel();
  for (const k of KINDS) {
    const st = parseState((r.kinds as Record<string, unknown>)[k]);
    if (st) out.kinds[k] = st;
  }
  out.seeded = Array.isArray(r.seeded) ? KINDS.filter((k) => (r.seeded as unknown[]).includes(k)) : [];
  const pin = parsePin(r.pin);
  if (pin) out.pin = pin;
  return out;
}

export interface LevelHooks {
  report(text: string, hint?: string): void;
  clear?(): void;
  now?: () => number;
}

export class LevelStore {
  data: LevelData;
  private readonly file: JsonFile<LevelData>;

  constructor(path: string, hooks: LevelHooks) {
    this.file = new JsonFile({ path, fallback: emptyLevel, parse: parseLevel, what: "她看你的水平", report: hooks.report, clear: hooks.clear, now: hooks.now });
    this.data = this.file.load();
  }

  save() {
    return this.file.save(this.data);
  }

  /** 「让她重新看你的水平」：清掉，下一局从对局记录重新补算。定过的品留着（只升不降，src/pin.ts）。 */
  reset(kind?: LevelKind) {
    if (kind) {
      delete this.data.kinds[kind];
      this.data.seeded = this.data.seeded.filter((k) => k !== kind);
    } else this.data = { ...emptyLevel(), ...(this.data.pin ? { pin: this.data.pin } : {}) };
    this.save();
  }
}
