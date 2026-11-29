// 「跟着你」的水平分（docs/adaptive-level.md §3、§4、§8 的 level.test.ts）：更新的数对得上手算的例子、冷启动补算（指导局跳过）、
// 挑级的往弱里偏和一局挪几级、试探局（第一局从 G0、检查点往下只在第一个、一局最多换 2 次）、level.json 读坏了从头来。
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpDir } from "./tmp-dir.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  GOMOKU_CONFIG as CFG,
  XIANGQI_CONFIG as XQ,
  GO9_CONFIG as GO9,
  CONFIGS,
  LevelStore,
  PROBE,
  afterProbe,
  applyQuality,
  applyResult,
  checkpoint,
  decay,
  detectShift,
  expected,
  features,
  freshState,
  guideRung,
  observe,
  opponentOf,
  pickRung,
  planGame,
  quality,
  seedFrom,
  startProbe,
  targetRating,
  yourMoves,
  type KindState,
  type PastGame,
  type YourMove,
} from "../src/level.js";
import { GO, GOMOKU, GOMOKU_QUALITY } from "../web/rungs.js";

const DAY = 86_400_000;
const GOMOKU_CONFIG_PRIOR = CFG.prior;
const st = (o: Partial<KindState> = {}): KindState => ({ ...freshState(0), ...o });
/** n 手一样的着法（下之前局势分 0）。 */
const same = (n: number, diff: number): YourMove[] => Array.from({ length: n }, () => ({ before: 0, diff }));
const rating = (id: string) => GOMOKU.find((r) => r.id === id)!.rating;

describe("一局的观测（§3.2）", () => {
  it("剔掉前 4 手、只有一步的、早就定了的；少于 8 手不出", () => {
    const moves: YourMove[] = [...same(4, 50), { before: 0, diff: 0, only: true }, { before: 95, diff: 50 }, { before: -92, diff: 50 }, ...same(8, 10)];
    expect(features(moves, CFG)).toEqual({ n: 8, m: 10, b: 0, a: 0 });
    expect(features([...same(4, 0), ...same(7, 0)], CFG)).toBeNull();
  });

  it("平均损失截到 35；大错 ≥ 35、好棋 ≤ 3", () => {
    const f = features([...same(4, 0), ...same(5, 100), ...same(5, 2)], CFG)!;
    expect(f.m).toBeCloseTo((5 * 35 + 5 * 2) / 10);
    expect(f.b).toBeCloseTo(0.5);
    expect(f.a).toBeCloseTo(0.5);
  });

  it("p = β · 特征，截在范围里；σ_q 按手数缩、封底 × 0.7，再乘调过的倍数", () => {
    const [b0, b1, b2, b3] = GOMOKU_QUALITY.beta;
    const q = quality({ n: 30, m: 5, b: 0.1, a: 0.6 }, CFG)!;
    expect(q.p).toBeCloseTo(b0 + b1 * Math.log(6) + b2 * 0.1 + b3 * 0.6);
    expect(q.sq).toBeCloseTo(GOMOKU_QUALITY.sigmaQ30 * CFG.tuning.qualityScale);
    expect(quality({ n: 120, m: 0, b: 0, a: 1 }, CFG)!.sq).toBeCloseTo(GOMOKU_QUALITY.sigmaQ30 * 0.7 * CFG.tuning.qualityScale);
    expect(quality({ n: 8, m: 0, b: 0, a: 1 }, CFG)!.p).toBe(GOMOKU_QUALITY.clamp[1]);
    expect(quality({ n: 8, m: 35, b: 1, a: 0 }, CFG)!.p).toBe(GOMOKU_QUALITY.clamp[0]);
  });

  it("对手分：几段按她下的手数加权", () => {
    const o = opponentOf(
      [
        { rung: "G0", from: 1 },
        { rung: "G2", from: 11 },
      ],
      40,
      CFG,
    );
    expect(o.e).toBeCloseTo((rating("G0") * 10 + rating("G2") * 30) / 40);
    expect(o.rung).toBe("G2");
  });
});

describe("更新（§3.3）", () => {
  it("久不下把握变小：σ 60 的人 90 天不下回到约 200，封在 350", () => {
    expect(decay(st({ sigma: 60 }), 90 * DAY).sigma).toBeCloseTo(Math.sqrt(60 * 60 + 400 * 90));
    expect(decay(st({ sigma: 300 }), 1000 * DAY).sigma).toBe(350);
  });

  it("质量那份是卡尔曼：K = σ² / (σ² + σ_q²)，带上 bias", () => {
    const out = applyQuality(st({ mu: 1500, sigma: 300, bias: -20 }), 1300, 400);
    const K = 300 ** 2 / (300 ** 2 + 400 ** 2);
    expect(out.mu).toBeCloseTo(1500 + K * (1300 - 20 - 1500));
    expect(out.sigma).toBeCloseTo(Math.sqrt((1 - K) * 300 ** 2));
  });

  it("胜负那份：同分时 E = 0.5，赢了往上、输了往下；权重 0.5；bias 只看胜负、有封顶", () => {
    expect(expected(1500, 1500)).toBeCloseTo(0.5);
    const base = st({ mu: 1500, sigma: 200 });
    const win = applyResult(base, 1, 1500, 0, CFG.tuning);
    const lose = applyResult(base, 0, 1500, 0, CFG.tuning);
    expect(win.mu).toBeGreaterThan(1500);
    expect(lose.mu).toBeCloseTo(3000 - win.mu);
    // 手算：q = ln10/400，d² = 1 / (q² · 0.25)，Δ = w · q / (1/σ² + 1/d²) · 0.5
    const q = Math.LN10 / 400;
    const d2 = 1 / (q * q * 0.25);
    expect(win.mu - 1500).toBeCloseTo((CFG.tuning.resultW * q * 0.5) / (1 / 200 ** 2 + 1 / d2));
    expect(win.sigma).toBeCloseTo(Math.sqrt(1 / (1 / 200 ** 2 + CFG.tuning.resultW / d2)));
    expect(win.bias).toBeCloseTo(CFG.tuning.biasStep * 0.5);
    expect(applyResult(st({ bias: CFG.tuning.biasCap }), 1, 1500, 0, CFG.tuning).bias).toBe(CFG.tuning.biasCap);
  });

  it("一局：没有质量也没有胜负就不动；存观测（不超过 30 局）", () => {
    const s0 = st();
    expect(observe(s0, { at: 0, s: null, segments: [{ rung: "G6", from: 1 }], turns: 30 }, CFG)).toBe(s0);
    let s = s0;
    for (let k = 0; k < 35; k++) s = observe(s, { at: k, moves: same(20, 2), s: 1, segments: [{ rung: "G6", from: 1 }], turns: 40 }, CFG);
    expect(s.n).toBe(35);
    expect(s.recent).toHaveLength(30);
    expect(s.recent[0]).toMatchObject({ s: 1, e: 1500, rung: "G6" });
  });

  it("指导局不用胜负、σ_q × 1.5", () => {
    const a = observe(st(), { at: 0, moves: same(20, 2), s: 1, segments: [{ rung: "G2", from: 1 }], turns: 40, guide: true }, CFG);
    const b = observe(st(), { at: 0, moves: same(20, 2), s: null, segments: [{ rung: "G2", from: 1 }], turns: 40 }, CFG);
    expect(a.recent[0].s).toBeUndefined();
    expect(a.recent[0].sq).toBe(Math.round(b.recent[0].sq! * 1.5));
    expect(a.bias).toBe(0);
  });
});

describe("挑级（§3.5、§4.1）", () => {
  it("往弱里偏：σ 350 时少 68 分；目标 55% 再低 35 分", () => {
    expect(targetRating({ mu: 1500, sigma: 350 })).toBeCloseTo(1500 - 67.5 - 400 * Math.log10(0.55 / 0.45));
    expect(targetRating({ mu: 1500, sigma: 60 })).toBeCloseTo(1500 - 400 * Math.log10(0.55 / 0.45));
  });

  it("挑 E* 最近的一级；σ > 150 往上最多 2、往下 3，之后往上 1、往下 2", () => {
    expect(pickRung(st({ mu: 1535, sigma: 60 }), CFG).id).toBe("G6");
    expect(pickRung(st({ mu: 1800, sigma: 60, rung: "G4" }), CFG).id).toBe("G5");
    expect(pickRung(st({ mu: 1900, sigma: 200, rung: "G4" }), CFG).id).toBe("G6");
    expect(pickRung(st({ mu: 600, sigma: 60, rung: "G6" }), CFG).id).toBe("G4");
    expect(pickRung(st({ mu: 600, sigma: 200, rung: "G6" }), CFG).id).toBe("G3");
  });

  it("最高、最低一级之外就用两头", () => {
    expect(pickRung(st({ mu: 2400, sigma: 60 }), CFG).id).toBe("G8");
    expect(pickRung(st({ mu: 300, sigma: 60 }), CFG).id).toBe("G0");
  });

  it("指导局她落子：水平分最近的一级再高 2 级，最低让着你；没把握、试探中回 null", () => {
    expect(guideRung(st({ mu: 1276, sigma: 100 }), CFG)!.id).toBe("G6");
    expect(guideRung(st({ mu: 700, sigma: 100 }), CFG)!.id).toBe("G2");
    expect(guideRung(st({ mu: 1760, sigma: 100 }), CFG)!.id).toBe("G8");
    expect(guideRung(st({ mu: 1276, sigma: 250 }), CFG)).toBeNull();
    expect(guideRung(startProbe(st({ sigma: 100 })), CFG)).toBeNull();
    expect(guideRung(undefined, CFG)).toBeNull();
  });
});

describe("试探局（§4.7）", () => {
  it("没下过、试探局第一局从 G0（比让着你低两级）；后面的照水平分挑；σ ≤ 200 就不试探", () => {
    expect(planGame(undefined, CFG)).toMatchObject({ rung: { id: "G0" }, probe: true });
    expect(planGame(startProbe(st()), CFG)).toMatchObject({ rung: { id: PROBE.start }, probe: true });
    const two = { ...startProbe(st({ mu: 1300, sigma: 260, rung: "G0" })), probe: { games: 1 } };
    expect(planGame(two, CFG)).toMatchObject({ rung: { id: "G2" }, probe: true });
    expect(planGame({ ...two, sigma: 150 }, CFG).probe).toBe(false);
  });

  it("最多 3 局，σ ≤ 200 提前结束", () => {
    let s = startProbe(st({ sigma: 300 }));
    s = afterProbe(s);
    expect(s.probe).toEqual({ games: 1 });
    s = afterProbe(afterProbe(s));
    expect(s.probe).toBeNull();
    expect(afterProbe({ ...startProbe(st()), sigma: 190 }).probe).toBeNull();
  });

  it("检查点：下得好就往上，一次最多 2 级", () => {
    const s = startProbe(st());
    expect(checkpoint(s, same(8, 0), "G0", { index: 0, switches: 0 }, CFG)!.id).toBe("G2");
    expect(checkpoint(s, same(16, 0), "G2", { index: 1, switches: 1 }, CFG)!.id).toBe("G4");
  });

  it("往下只在第一个检查点；一局最多换 2 次；临时的 σ 太大不换；同一级不换", () => {
    const s = startProbe(st({ mu: 900, sigma: 300 }));
    const bad = same(16, 60);
    expect(checkpoint(s, bad.slice(0, 8), "G4", { index: 0, switches: 0 }, CFG)!.id).toBe("G2");
    expect(checkpoint(s, bad, "G4", { index: 1, switches: 0 }, CFG)).toBeNull();
    expect(checkpoint(startProbe(st()), same(16, 0), "G2", { index: 1, switches: 2 }, CFG)).toBeNull();
    expect(checkpoint(startProbe(st()), same(5, 0), "G0", { index: 0, switches: 0 }, CFG)).toBeNull();
    const mid = startProbe(st({ mu: rating("G2") + 35, sigma: 60 }));
    expect(checkpoint(mid, same(8, 10), "G2", { index: 0, switches: 0 }, CFG)).toBeNull();
  });
});

describe("从对局记录补算（§3.4）", () => {
  const past = (o: Partial<PastGame>): PastGame => ({
    at: 0,
    game: "gomoku",
    mode: "play",
    level: "normal",
    you: "black",
    result: "you",
    moves: Array.from({ length: 30 }, (_, k) => ({ by: k % 2 ? "her" : "you", score: 0, diff: k % 2 ? null : 2 })),
    ...o,
  });

  it("你那一手的「下之前」是上一手下完的分", () => {
    expect(
      yourMoves([
        { by: "you", score: 5, diff: 1 },
        { by: "her", score: -20, diff: null },
        { by: "you", score: 0, diff: 30, only: true },
      ]),
    ).toEqual([
      { before: 0, diff: 1 },
      { before: -20, diff: 30, only: true },
    ]);
  });

  it("按时间一局一局喂；指导局、没下完、太短的跳过；三档对上梯子的 G2、G6、G8；跟着你的局用存的几段", () => {
    const s = seedFrom(
      freshState(0),
      [
        past({ at: 3, level: "hard", result: "her" }),
        past({ at: 1 }),
        past({ at: 2, mode: "guide" }),
        past({ at: 4, result: null }),
        past({ at: 5, moves: past({}).moves.slice(0, 8) }),
        past({ at: 6, level: "adaptive", rungs: [{ rung: "G4", from: 1 }] }),
      ],
      CFG,
    );
    expect(s.n).toBe(3);
    expect(s.recent.map((o) => o.rung)).toEqual(["G6", "G8", "G4"]);
    expect(s.sigma).toBeLessThan(200);
  });
});

describe("level.json", () => {
  it("读坏了：放到一边、⚠ 一行、从头来；存的读得回来", () => {
    const dir = tmpDir("level-");
    const file = join(dir, "level.json");
    writeFileSync(file, "{坏的");
    const problems: string[] = [];
    const store = new LevelStore(file, { report: (t) => void problems.push(t), now: () => 7 });
    expect(store.data).toEqual({ v: 1, kinds: {}, seeded: [] });
    expect(problems[0]).toContain("读不出来");
    expect(readdirSync(dir).some((f) => f.startsWith("level.json.bad-7"))).toBe(true);
    store.data.kinds.gomoku = startProbe(st({ mu: 1234, sigma: 222, rung: "G3" }));
    store.data.seeded = ["gomoku"];
    store.save();
    const again = new LevelStore(file, { report: () => {} });
    expect(again.data.kinds.gomoku).toMatchObject({ mu: 1234, sigma: 222, rung: "G3", probe: { games: 0 } });
    expect(again.data.seeded).toEqual(["gomoku"]);
    again.reset("gomoku");
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ v: 1, kinds: {}, seeded: [] });
    expect(existsSync(file)).toBe(true);
  });
});

describe("象棋（L2 象棋）", () => {
  const xr = (id: string) => XQ.ladder.find((r) => r.id === id)!.rating;

  it("质量那份剔掉开局库里的步和你的前 5 步、只有一步能走的；大错线 250、好棋线 20", () => {
    const moves: YourMove[] = [
      ...Array.from({ length: 5 }, () => ({ before: 0, diff: 500 })),
      { before: 0, diff: 0, book: true },
      { before: 0, diff: 300, only: true },
      ...Array.from({ length: 8 }, (_, k) => ({ before: 10, diff: k < 2 ? 400 : 10 })),
    ];
    const f = features(moves, XQ)!;
    expect(f.n).toBe(8);
    expect(f.b).toBeCloseTo(2 / 8);
    expect(f.a).toBeCloseTo(6 / 8);
    expect(f.m).toBeCloseTo((250 * 2 + 10 * 6) / 8);
  });

  it("一局挪多少按分差：σ 小时往上最多 1 × 120 分（X5 704 → X6 748、X7 834 都超了就只到 X6）；窗口里一级都没有也能挪一级", () => {
    // 想要很高：σ ≤ 150 往上 120 分以内 → X6（748）在、X7（834）不在
    expect(pickRung(st({ mu: 1500, sigma: 100, rung: "X5" }), XQ).id).toBe("X6");
    // X0 → X1 差 160（> 120）：也能挪一级
    expect(pickRung(st({ mu: 1500, sigma: 100, rung: "X0" }), XQ).id).toBe("X1");
    // σ > 150 往上 2 × 120 = 240：X3（525）→ 765 以内的 X6（748）在、X7（834）不在
    expect(pickRung(st({ mu: 1500, sigma: 160, rung: "X3" }), XQ).id).toBe("X6");
    // 往下 2 × 120 = 240：X10（1214）→ X9 1071、X8 946 不在 → X9；想要的就在窗口里时照想要的
    expect(pickRung(st({ mu: 0, sigma: 100, rung: "X10" }), XQ).id).toBe("X9");
    expect(pickRung(st({ mu: xr("X9") + 35 + 5, sigma: 100, rung: "X10" }), XQ).id).toBe("X9");
  });

  it("试探局第一局从 X0；补算：让子局只用质量、指点局整局跳过、原来三档对着 X2 / X12 / X14", () => {
    expect(planGame(startProbe(st()), XQ)).toMatchObject({ rung: { id: "X0" }, probe: true });
    // 冷启动从 550（手下留情和稳守之间）起，不是认真的 1500（象棋梯子 X0 才 48，三局拉不下来）
    expect(XQ.prior).toBe(550);
    expect(GOMOKU_CONFIG_PRIOR).toBe(1500);
    const moves = Array.from({ length: 30 }, (_, k) => ({ by: k % 2 ? "her" : "you", score: 0, diff: k % 2 ? null : 20 }));
    const g = (o: Partial<PastGame>): PastGame => ({ at: 1, game: "xiangqi", mode: "play", level: "hard", you: "red", result: "you", moves, ...o });
    const a = seedFrom(st(), [g({})], XQ);
    expect(a.recent[0]).toMatchObject({ rung: "X14", s: 1 });
    const b = seedFrom(st(), [g({ handicap: true })], XQ);
    expect(b.recent[0].s).toBeUndefined();
    expect(b.recent[0].p).toBeDefined();
    expect(seedFrom(st(), [g({ mode: "guide" })], XQ).n).toBe(0);
  });

  it("指点局她落子：水平分最近的一级 + 2，最低 X2；没把握时照旧", () => {
    expect(guideRung(st({ mu: xr("X0"), sigma: 100 }), XQ)?.id).toBe("X2");
    expect(guideRung(st({ mu: xr("X9"), sigma: 100 }), XQ)?.id).toBe("X11");
    expect(guideRung(st({ mu: 2000, sigma: 100 }), XQ)?.id).toBe("X14");
    expect(guideRung(st({ mu: 900, sigma: 250 }), XQ)).toBeNull();
  });
});

describe("围棋 9 路（L2 围棋）", () => {
  const easy = GO.find((r) => r.level === "easy")!.id;
  const normal = GO.find((r) => r.level === "normal")!.id;
  const hard = GO.find((r) => r.level === "hard")!.id;

  it("只有 9 路有配置；原来三档按 level 对上梯子；试探局从最低一级、检查点是你的第 8、16 手", () => {
    expect(CONFIGS.go9).toBe(GO9);
    expect(CONFIGS.go13).toBeUndefined();
    expect(CONFIGS.go19).toBeUndefined();
    expect(GO9.levels).toEqual({ easy, normal, hard });
    expect(GO9.guideMin).toBe(easy);
    expect(GO9.probe.start).toBe(GO[0].id);
    expect(GO9.probe.checkpoints).toEqual([8, 16]);
    expect(GO9.deep).toBeUndefined();
    expect(planGame(undefined, GO9)).toEqual({ rung: GO[0], probe: true });
  });

  it("质量那份：剔掉你的前 2 手、停一手、局势分 ≥ 90 的；大错线 20、好棋线 3；战术错算大错", () => {
    const moves: YourMove[] = [
      { before: 0, diff: 30 }, // 前 2 手不算
      { before: 0, diff: 30 },
      ...same(6, 0),
      { before: 95, diff: 40 }, // 早就定了
      { before: 0, diff: 0, only: true }, // 停一手
      { before: 0, diff: null }, // 没算出来（指点局用了帮助的手）
      { before: 0, diff: 2, tac: true }, // 损失小但送吃了一块：大错
      { before: 0, diff: 25 },
      { before: 0, diff: 10 },
    ];
    const f = features(moves, GO9)!;
    expect(f.n).toBe(9);
    expect(f.b).toBeCloseTo(2 / 9);
    expect(f.a).toBeCloseTo(6 / 9);
    expect(f.m).toBeCloseTo((20 + 20 + 10) / 9);
    // 五子棋、象棋没有 tac，照旧
    expect(features(same(14, 2), CFG)!.b).toBe(0);
  });

  it("补算：记录里的战术错（tactical）带进来；让子局只用质量；指点局整局跳过", () => {
    const mv = (k: number, o: Record<string, unknown> = {}) => ({ by: k % 2 ? "her" : "you", score: 0, diff: k % 2 ? null : 0, ...o });
    const moves = Array.from({ length: 40 }, (_, k) => mv(k, k === 20 ? { tactical: 1 } : {}));
    expect(yourMoves(moves)[10]).toMatchObject({ tac: true });
    const game = (o: Partial<PastGame>): PastGame => ({ at: DAY, game: "go", mode: "play", level: "normal", you: "black", result: "you", moves, ...o });
    const a = seedFrom(freshState(0, GO9.prior), [game({})], GO9);
    expect(a.n).toBe(1);
    expect(a.recent[0]).toMatchObject({ rung: normal, s: 1 });
    const b = seedFrom(freshState(0, GO9.prior), [game({ handicap: true })], GO9);
    expect(b.recent[0].s).toBeUndefined();
    expect(b.recent[0].ex).toBe(true);
    expect(seedFrom(freshState(0, GO9.prior), [game({ mode: "guide" })], GO9).n).toBe(0);
  });

  it("指点局她落子：水平分最近的一级 + 2，最低手下留情；没把握时照旧", () => {
    expect(guideRung(st({ mu: GO[0].rating, sigma: 90 }), GO9)!.id).toBe(GO[Math.max(2, GO.findIndex((r) => r.id === easy))].id);
    const top = GO.length - 1;
    expect(guideRung(st({ mu: GO[top].rating, sigma: 90 }), GO9)!.id).toBe(hard);
    expect(guideRung(st({ mu: 1500, sigma: 260 }), GO9)).toBeNull();
  });

  it("突变（L3）：只看有质量那份的局、和自己之前 8 局比；最近 3 局平均 ≥ 550、2 局各 ≥ 250、胜负也往那边才判；不用局后深算", () => {
    expect(GO9.shift).toMatchObject({ by: "self", needP: true, base: 8, games: 3, avg: 550, each: 250, eachCount: 2, agree: 0.9 });
    expect(GO9.shift.needDeep).toBeUndefined();
    const ob = (k: number, x: number, s2: number) => ({ at: k * DAY, p: x, sq: 300, s: s2, e: 900, rung: GO[4].id, mu0: 900, sg0: 80, x });
    const base = Array.from({ length: 12 }, (_, k) => ob(k, 900, k % 2));
    const with3 = (x: number, s2: number) => st({ mu: 950, sigma: 80, n: 15, recent: [...base, ob(12, x, s2), ob(13, x, s2), ob(14, x, s2)] });
    expect(detectShift(with3(1500, 1), GO9, 15 * DAY)).toMatchObject({ dir: "up" });
    expect(detectShift(with3(300, 0), GO9, 15 * DAY)).toMatchObject({ dir: "down" });
    // 差得不够、或者胜负不往那边：不判
    expect(detectShift(with3(1300, 1), GO9, 15 * DAY)).toBeNull();
    expect(detectShift(with3(1500, 0), GO9, 15 * DAY)).toBeNull();
    // 说过了：同一个方向 14 天里不再说
    expect(detectShift({ ...with3(1500, 1), shift: { up: 10 * DAY, down: null } }, GO9, 15 * DAY)).toBeNull();
  });
});
