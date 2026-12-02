// @ts-check
// 「跟着你」的梯子（docs/adaptive-level.md §3.1、§5）：每种棋她从很弱到「全力」的几级，每一级是「一个什么样的人」，
// 一整套参数（web/gomoku-ai.js 的 persona）+ 自对弈定的分（「认真」= 1500，bench/ladder.mjs）。
// 原来三档就是梯子上的三级（level 照旧、没有 persona，参数一点不改）。每一级「像什么人」写在注释里（页面上不出现，
// 不进字体子集；bench/ladder.mjs 的 LIKE 那一份给报告、README 用）。
// 五子棋、象棋、围棋 9 路做了（L1）。

/**
 * 五子棋（§5.2）。persona 的字段：
 *   depth（0 / 没有 = 只看一步）、oddOnly（逐层加深只算奇数层）、rootWidth、vcf（连续冲四看几步）、budgetMs、jitter（根上随机 0–jitter）——浅、挑；
 *   noise、pick（只看一步的几级：加 0–noise 的随机，按 pick 的比例挑第 1、2、3 名）——挑；
 *   attack、defense、defenseFour（只看一步的几级里对方成四以上的守的权重）、fourBonus（自己冲四的点加分）——偏好；
 *   miss：three / threeDiag（对方活三看不见的概率，斜线另给）、four / fourDiag（冲四）、far + farDist（离她上一手
 *   ≥ farDist 格的活三另加）、farOnly（只漏远的）——漏看；同一条线一局里只抽一次（§5.1）。
 * rating：bench/ladder.mjs 拟合的分；sigma：拟合误差（§3.3 的 σ_r）。的 1500 局（每一对 100 局），调了 7 轮（README「梯子」）；
 * L2 把 G2 在「跟着你」里也传 safe（ADAPTIVE_SAFE），重下了 G2 那四对（400 局）再拟合：G2 +32，G0、G1 跟着 +20，别的不变。
 */
export const GOMOKU = [
  {
    id: "G0",
    // 刚学会：只顾自己连
    persona: { miss: { three: 0.4, threeDiag: 0.5, four: 0, fourDiag: 0.05 }, defense: 0.3, defenseFour: 0.9, noise: 300, pick: [0.6, 0.25, 0.15] },
    rating: 864,
    sigma: 48,
  },
  {
    id: "G1",
    // 新手：只顾自己连，挡得慢
    persona: { miss: { three: 0.2, threeDiag: 0.3 }, defense: 0.5, defenseFour: 0.9, noise: 200, pick: [0.6, 0.25, 0.15] },
    rating: 983,
    sigma: 43,
  },
  // = 让着你
  { id: "G2", level: "easy", rating: 1106, sigma: 39 },
  {
    id: "G3",
    // 追着挡：只看一步，什么都挡，自己不太做棋
    persona: { miss: { three: 0.04, far: 0.06, farDist: 5 }, attack: 0.8, defense: 1.2, defenseFour: 1.2, noise: 70, pick: [0.9, 0.1] },
    rating: 1191,
    sigma: 35,
  },
  {
    id: "G4",
    // 爱冲四：只看一步，一有冲四就冲，冲完没后手
    persona: { attack: 1.3, defense: 0.9, defenseFour: 0.9, fourBonus: 3000, noise: 0, pick: [1], miss: { three: 0.05, farOnly: true, farDist: 5 } },
    rating: 1275,
    sigma: 30,
  },
  // 稳：看两步，挡得住，偶尔漏一条活三
  { id: "G5", persona: { depth: 2, rootWidth: 4, vcf: 0, budgetMs: 120, jitter: 300, miss: { three: 0.03 } }, rating: 1381, sigma: 26 },
  // = 认真
  { id: "G6", level: "normal", rating: 1500, sigma: 0 },
  // 认真一点的「认真」：只算奇数层，到 5 层
  { id: "G7", persona: { depth: 5, oddOnly: true, rootWidth: 10, vcf: 8, budgetMs: 90, jitter: 20 }, rating: 1647, sigma: 27 },
  // = 全力
  { id: "G8", level: "hard", rating: 1763, sigma: 33 },
];

/**
 * 一局的着法质量 → 表现分（§3.2 (a)）：p = b0 + b1 · ln(1 + m) + b2 · b + b3 · a，
 * m 平均损失（diff 截到 35）、b 大错率（diff ≥ 35）、a 最好率（diff ≤ 3）；噪声 σ_q = sigmaQ30 · √(30 / n)，封底 × 0.7。
 *bench/ladder.mjs 1500 局拟合（L2 重下 G2 那四对以后；每一级的平均特征对那一级的分，只用 G0–G6；分析只有「认真」那么深，
 * 比它强的 p 封在 clamp 上限）。注意：G1–G3、G5–G6 这几级平均特征几乎一样，p 分不开它们（README「梯子」）。
 */
export const GOMOKU_QUALITY = { beta: [1501, -223, -204, 308], sigmaQ30: 153, clamp: [664, 1700] };

/**
 * 局后深算的换算（web/deep-review.js：9 层、每手最多 1.5 秒）：和上面同一个式子，特征用深算的分差。
 *bench/ladder.mjs gomoku play --deep 1 的 304 局（每一对约 20 局）拟合（report --deep 1 --fixed 1 --ceiling G8：
 * 对着上面梯子定好的分，梯子的分不改；深算比全力以赴还深，所以九级都用、上限放到 G8 + 200）。
 * 分开了认真 → 认真一点 → 全力以赴（G6 → G7 → G8，浅的那份是反的）；G0–G6 反而比浅的分得差（README「局后深算」）。
 */
export const GOMOKU_DEEP_QUALITY = { beta: [1486, -267, -214, 791], sigmaQ30: 254, clamp: [664, 1963] };

/**
 * 象棋（§5.3）。persona（web/xiangqi-engine.js）的字段：
 *   depth（最多几层）、budgetMs、qs（静态搜索最多几层吃子；没有 = 不限）、margin（根上和最好的差多少以内的按分随机挑）、
 *   book（开局库只用前几回合）、bookRandom（库里随便挑，不按权重）——浅、挑；
 *   pref：material、position（子力、位置表各乘多少）、kingOwn、kingOpp（她自己的、对方的将的安全）、emptyCannon（空头炮）、
 *   trade（领先 ≥ 200 分时每少一个子加多少：兑子）——偏好；
 *   miss：cannon（炮隔子打）、fork（马的双）、discover（抽将）、longRook（长车）、backRank（底线）——对方那个子那一类着法
 *   看不见的概率；同一个子同一类，那个子没动之前不重抽（§5.1）——漏看。
 * rating、sigma：bench/ladder.mjs 拟合的分和误差（认真 = 1500）。
 */
export const XIANGQI = [
  {
    id: "X0",
    // 刚学会：看三步，对方的炮、马、抽将三成看不见
    persona: { depth: 3, margin: 20, book: 2, bookRandom: true, miss: { cannon: 0.3, fork: 0.3, discover: 0.3, longRook: 0.25, backRank: 0.2 } },
    rating: 48,
    sigma: 121,
  },
  {
    id: "X1",
    // 新手：看四步，常漏炮隔子打、长车、马的双
    persona: { depth: 4, margin: 30, book: 4, bookRandom: true, miss: { cannon: 0.2, fork: 0.2, discover: 0.2, longRook: 0.15, backRank: 0.15 } },
    rating: 208,
    sigma: 113,
  },
  // = 让着你（「跟着你」里不加 noMate：看得到杀就杀）
  { id: "X2", level: "easy", rating: 349, sigma: 106 },
  {
    id: "X3",
    // 稳守：先把家守好，领先就兑子
    persona: { depth: 4, margin: 15, pref: { kingOwn: 1.5, trade: 20 }, miss: { fork: 0.05, discover: 0.05 } },
    rating: 525,
    sigma: 100,
  },
  {
    id: "X4",
    // 稳守，多看一步
    persona: { depth: 5, margin: 40, pref: { kingOwn: 1.5, trade: 20 }, miss: { fork: 0.05, discover: 0.05 } },
    rating: 583,
    sigma: 93,
  },
  {
    id: "X5",
    // 爱进攻：看五步，一心攻将、摆空头炮，但知道顾家
    persona: { depth: 5, margin: 25, pref: { kingOpp: 1.3, kingOwn: 0.8, emptyCannon: 1.3 }, miss: { discover: 0.05 } },
    rating: 704,
    sigma: 92,
  },
  // 会算的业余：看六步，不太挑
  { id: "X6", persona: { depth: 6, margin: 55 }, rating: 748, sigma: 88 },
  // 会算的业余：看六步
  { id: "X7", persona: { depth: 6, margin: 40 }, rating: 834, sigma: 83 },
  // 认真，但想得很快（0.1 秒）
  { id: "X8", persona: { budgetMs: 100, margin: 10 }, rating: 946, sigma: 77 },
  // 认真，但想得快（0.2 秒）
  { id: "X9", persona: { budgetMs: 200, margin: 10 }, rating: 1071, sigma: 70 },
  // 认真，但想得快（0.4 秒）
  { id: "X10", persona: { budgetMs: 400, margin: 10 }, rating: 1214, sigma: 58 },
  // 认真，但想得快（0.8 秒）
  { id: "X11", persona: { budgetMs: 800, margin: 10 }, rating: 1399, sigma: 47 },
  // = 认真
  { id: "X12", level: "normal", rating: 1500, sigma: 0 },
  // 比认真多想一会儿（2.5 秒）
  { id: "X13", persona: { budgetMs: 2500, margin: 5 }, rating: 1601, sigma: 46 },
  // = 全力
  { id: "X14", level: "hard", rating: 1669, sigma: 53 },
];

/**
 * 象棋一局的着法质量 → 表现分（§3.2 (a)，m 是 loss 截到 250、b 大错率、a 最好率 loss ≤ 20）。
 * L1 实测分不开几级：σ_q30 = 368（要 ≤ 250），a 的系数是负的（m、a 几乎共线）；L2 接象棋时质量那份的权重要小（README「梯子」）。
 */
export const XIANGQI_QUALITY = { beta: [3145, -720, -353, -624], sigmaQ30: 368, clamp: [-152, 1700] };

/**
 * 象棋局后深算的换算（每步名义 2.5 秒）：bench/ladder.mjs xiangqi play --deep 1 --safe 1 的 166 局（每对约 6 局）拟合
 * （report --deep 1 --fixed 1 --ceiling X14，对着上面梯子定好的分）。**和浅的差不多**：X9–X14 还是分不开（README「局后深算」）。
 */
export const XIANGQI_DEEP_QUALITY = { beta: [3382, -759, -168, -765], sigmaQ30: 401, clamp: [-152, 1869] };

/**
 * 围棋 9 路（§5.4）。persona（web/go-engine.js）的字段：sims（每手几次模拟）、top / power（访问数前 top 里按访问数的 power 次方抽）——浅、挑；
 *   near、capOne、edge、line3、center、escape、capMin、tactMargin——偏好；miss：ladder（看不出自己逃的块被征吃）、
 *   atari（没注意自己的块被叫吃）——漏看，同一块一直是那个结果。原来三档：Go9 = 手下留情、Go12 = 认真、Go13 = 全力以赴。
 * 13、19 路没有梯子（「棋逢对手」在 13、19 路按「认真」下，README「棋逢对手：围棋」）。
 * rating、sigma：bench/ladder.mjs go 的 679 局（每一对 30 局、--safe 1）拟合（README「梯子：围棋」）。
 * 全力以赴（Go13）对认真 19 局 9-10，拟合 1483 ± 78，分不开；梯子要单调，写成 1520。
 */
export const GO = [
  // 刚学会：你下哪她跟到哪，征子看不见
  { id: "Go0", persona: { sims: 300, top: 6, power: 1, near: 3, capOne: 2, edge: false, miss: { ladder: 0.6, atari: 0.2 } }, rating: 277, sigma: 132 },
  { id: "Go1", persona: { sims: 350, top: 5, power: 1.25, near: 2.75, capOne: 2, edge: false, miss: { ladder: 0.55, atari: 0.2 } }, rating: 429, sigma: 124 },
  { id: "Go2", persona: { sims: 400, top: 5, power: 1.5, near: 2.5, capOne: 2, edge: false, miss: { ladder: 0.5, atari: 0.2 } }, rating: 568, sigma: 120 },
  // 爱吃子：见了能提的就提
  { id: "Go3", persona: { sims: 500, top: 5, power: 1.8, near: 2.2, capMin: 1, tactMargin: 0.2, miss: { ladder: 0.5, atari: 0.15 } }, rating: 614, sigma: 116 },
  { id: "Go4", persona: { sims: 570, top: 4, power: 2, near: 1.8, capMin: 1, tactMargin: 0.2, miss: { ladder: 0.45, atari: 0.05 } }, rating: 780, sigma: 110 },
  { id: "Go5", persona: { sims: 750, top: 4, power: 2, near: 1.5, capMin: 1, tactMargin: 0.2, miss: { ladder: 0.4 } }, rating: 868, sigma: 105 },
  // 守边：怕死，爱在边上围小地
  { id: "Go6", persona: { sims: 870, top: 4, power: 2, line3: 1.5, center: 0.6, escape: 1.5, miss: { ladder: 0.3 } }, rating: 994, sigma: 100 },
  { id: "Go7", persona: { sims: 1000, top: 4, power: 2, line3: 1.5, center: 0.6, escape: 1.5, miss: { ladder: 0.25 } }, rating: 1069, sigma: 95 },
  // 入门：想得快
  { id: "Go8", persona: { sims: 1800, top: 3, power: 2.5 }, rating: 1180, sigma: 90 },
  // = 手下留情
  { id: "Go9", level: "easy", rating: 1257, sigma: 83 },
  // 入门，多想一点、挑得准一点
  { id: "Go10", persona: { sims: 3500, top: 3, power: 2.5 }, rating: 1321, sigma: 82 },
  { id: "Go11", persona: { sims: 5000, top: 3, power: 3 }, rating: 1432, sigma: 64 },
  // = 认真
  { id: "Go12", level: "normal", rating: 1500, sigma: 0 },
  // = 全力
  { id: "Go13", level: "hard", rating: 1520, sigma: 78 },
];

/**
 * 围棋 9 路一局的着法质量 → 表现分（m 是损失〔胜率差的百分点〕截到 20、b 大错率〔损失 ≥ 20 或战术错〕、a 最好率〔损失 ≤ 3〕）。
 * 同一批 679 局、Go0–Go11 每一级的平均特征对那一级的分拟合（report --ceiling Go11）；分析是 3000 次模拟，认真、全力以赴的 p 封在上限。
 */
export const GO_QUALITY = { beta: [1928, -797, -126, 618], sigmaQ30: 250, clamp: [77, 1632] };

export const LADDERS = { gomoku: GOMOKU, xiangqi: XIANGQI, go: GO };

/** 一级 → new Search(cells, color, level, opts) 的 level 和 opts 里的 persona（原来三档没有 persona）。 */
export function rungSearch(rung) {
  if (rung.level) return { level: rung.level, persona: null };
  return { level: "normal", persona: rung.persona };
}

/**
 * 开关：「跟着你」用到原来三档的哪几级时也传页面分析的 safe（赢定了只在保得住的几步里挑，§4.4）。
 * L1 量过：G2（让着你）到过 ≥ 90 的 201 局里被翻盘 8 局（4.0%）、下成和 4 局；persona 的几级和 G6、G8 都是 0。
 * 默认：G2 开（L2 重下 G2 那几对后的数在 README「跟着你」）。手动选「让着你」时不传，照旧。
 * 要关掉就把 G2 改成 false（不用改别处）。
 */
export const ADAPTIVE_SAFE = { G2: true, G6: false, G8: false, X2: true, X12: false, X14: false, Go9: false, Go12: false, Go13: false };

/** 「跟着你」里的一级：rungSearch 再加上这一级看不看 safe（persona 的几级一直看；原来三档照 ADAPTIVE_SAFE）。 */
export function adaptiveSearch(rung) {
  return { ...rungSearch(rung), safeLevel: !!rung.level && !!ADAPTIVE_SAFE[rung.id] };
}

export function findRung(game, id) {
  return LADDERS[game]?.find((r) => r.id === id) ?? null;
}
