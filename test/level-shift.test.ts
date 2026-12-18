// 水平突变（docs/adaptive-level.md §6，L3）：门槛、冷却 14 天、两个方向分开、指点 / 试探 / 让子局不算、判了以后 σ 放到 150 但挑级不额外挪；
// 和三档比的说法、下滑的由头；给模型的文字不带数和难度词、下滑不笑他；台词每个阶段都有。
import { describe, expect, it } from "vitest";
import {
  GOMOKU_CONFIG,
  SHIFT_DESIGN,
  XIANGQI_CONFIG as XQ,
  detectShift,
  freshState,
  markShift,
  observe,
  pickRung,
  slumpReasons,
  tierWords,
  type KindState,
  type Observation,
  type YourMove,
} from "../src/level.js";
import { LINES } from "../src/lines.js";
import { shiftTalk } from "../src/talk-text.js";

const DAY = 86_400_000;
/** 设计的门槛（§11 第 10 条 A：和这几局之前的 μ 比、3 局）：门槛、冷却这些通用的规矩用它测；五子棋、象棋调过的在后面。 */
const CFG = { ...GOMOKU_CONFIG, shift: SHIFT_DESIGN };
const ob = (x: number, o: Partial<Observation> = {}): Observation => ({ at: 0, e: 1300, rung: "G4", mu0: 1300, sg0: 100, x, ...o });
/** 之前 μ 1300、σ 100、已经算了 n 局；最近几局的表现是 xs（都从 μ0 = 1300 比）。 */
const state = (xs: number[], o: Partial<KindState> = {}, n = 20): KindState => ({
  ...freshState(0, 1300),
  mu: 1300,
  sigma: 100,
  n,
  rung: "G4",
  recent: xs.map((x, k) => ob(x, { at: k * 3_600_000 })),
  ...o,
});

describe("门槛（§6.1、§11 第 10 条 A）", () => {
  it("最近 3 局平均高 ≥ 150、至少 2 局各高 ≥ 100：飞跃；低的一样是下滑", () => {
    expect(detectShift(state([1300, 1460, 1460, 1460]), CFG, 0)?.dir).toBe("up");
    expect(detectShift(state([1300, 1140, 1140, 1140]), CFG, 0)?.dir).toBe("down");
    // 平均够了，但只有 1 局各高 ≥ 100
    expect(detectShift(state([1750, 1390, 1390]), CFG, 0)).toBeNull();
    // 2 局各高 ≥ 100，平均不够 150
    expect(detectShift(state([1420, 1420, 1350]), CFG, 0)).toBeNull();
    // 正好在线上
    expect(detectShift(state([1400, 1400, 1650]), CFG, 0)?.dir).toBe("up");
  });

  it("这 3 局之前要有把握：σ ≤ 120、已经算了 ≥ 8 局；比的是这 3 局之前的 μ", () => {
    const xs = [1460, 1460, 1460];
    expect(detectShift(state(xs, {}, 11), CFG, 0)?.dir).toBe("up");
    expect(detectShift(state(xs, {}, 10), CFG, 0)).toBeNull();
    const loose = state(xs);
    loose.recent[0] = { ...loose.recent[0], sg0: 121 };
    expect(detectShift(loose, CFG, 0)).toBeNull();
    // 后两局之前的 μ 已经被拉上去了，比的还是第一局之前的 1300
    const moved = state(xs);
    moved.recent[2] = { ...moved.recent[2], mu0: 1400 };
    const d = detectShift({ ...moved, mu: 1420 }, CFG, 0)!;
    expect(d).toMatchObject({ dir: "up", from: 1300, to: 1420 });
  });

  it("指点、试探、让子局不参与：这局本身是的话不判；夹在中间的跳过；凑不够 3 局不判", () => {
    const st = state([1460, 1460, 1460]);
    st.recent.push(ob(1460, { ex: true }));
    expect(detectShift(st, CFG, 0)).toBeNull();
    const mid = state([1460, 1460, 1460]);
    mid.recent.splice(1, 0, ob(900, { ex: true }));
    expect(detectShift(mid, CFG, 0)?.dir).toBe("up");
    const two = state([1460, 1460]);
    two.recent.unshift(ob(1460, { ex: true }));
    expect(detectShift(two, CFG, 0)).toBeNull();
    // L3 以前存的观测（没有 μ0、表现分）不算
    const old = state([1460, 1460, 1460]);
    delete old.recent[0].x;
    expect(detectShift(old, CFG, 0)).toBeNull();
  });

  it("observe 给指点局、试探局、让子局打上「不参与」，存这局之前的 μ、σ 和表现分", () => {
    const moves: YourMove[] = Array.from({ length: 16 }, () => ({ before: 0, diff: 0 }));
    const base: KindState = { ...freshState(0, 1300), sigma: 100, n: 20 };
    const play = observe(base, { at: 1, moves, s: 1, segments: [{ rung: "G4", from: 1 }], turns: 32 }, CFG).recent.at(-1)!;
    expect(play).toMatchObject({ mu0: 1300, sg0: 100 });
    expect(play.ex).toBeUndefined();
    expect(play.x).toBe(play.p! + base.bias);
    for (const flag of [{ guide: true }, { probe: true }, { handicap: true }])
      expect(observe(base, { at: 1, moves, s: 1, segments: [{ rung: "G4", from: 1 }], turns: 32, ...flag }, CFG).recent.at(-1)!.ex).toBe(true);
    // 没有质量那份（太短）：表现分用胜负折（赢 = 对手分 + 400）
    const short = observe(base, { at: 1, moves: moves.slice(0, 6), s: 1, segments: [{ rung: "G4", from: 1 }], turns: 12 }, CFG).recent.at(-1)!;
    expect(short.x).toBe(short.e + 400);
  });
});

describe("冷却、判了以后", () => {
  it("同一个方向 14 天只说一次；两个方向分开算", () => {
    const up = state([1460, 1460, 1460]);
    const t = 30 * DAY;
    const said = markShift(up, "up", t, CFG);
    expect(said.shift).toEqual({ up: t, down: null });
    expect(detectShift({ ...said, sigma: 100 }, CFG, t + 13 * DAY)).toBeNull();
    expect(detectShift({ ...said, sigma: 100 }, CFG, t + 14 * DAY)?.dir).toBe("up");
    // 飞跃刚说过，下滑照样能说
    const down = { ...state([1140, 1140, 1140]), shift: { up: t, down: null } };
    expect(detectShift(down, CFG, t + DAY)?.dir).toBe("down");
    expect(detectShift({ ...down, shift: { up: t, down: t } }, CFG, t + DAY)).toBeNull();
  });

  it("判了以后 σ 放到至少 150（不超过：一局挪多少的上限不变）；下一局挑级照常，不额外挪", () => {
    const st = state([1460, 1460, 1460], { mu: 1460, sigma: 95 });
    const after = markShift(st, "up", 0, CFG);
    expect(after.sigma).toBe(150);
    expect(markShift({ ...st, sigma: 200 }, "up", 0, CFG).sigma).toBe(200);
    // 往上照样最多 1 级（σ ≤ 150）
    expect(pickRung(after, CFG).id).toBe("G5");
    expect(pickRung({ ...st, shift: after.shift }, CFG).id).toBe("G5");
  });
});

describe("给她的话（§6.3）", () => {
  it("水平说成和三档比：五子棋手下留情 G2、认真 G6、全力以赴 G8", () => {
    const r = (id: string) => CFG.ladder.find((x) => x.id === id)!.rating;
    expect(tierWords(r("G2") - 100, CFG)).toBe("比陪你玩还弱一点");
    expect(tierWords(r("G2"), CFG)).toBe("和陪你玩差不多");
    expect(tierWords(r("G4"), CFG)).toBe("在陪你玩和认真下之间");
    expect(tierWords(r("G6") - 70, CFG)).toBe("快到认真下了");
    expect(tierWords(r("G6"), CFG)).toBe("和认真下差不多");
    expect(tierWords(r("G8") + 100, CFG)).toBe("比不留手还强");
    // 象棋 X2 / X12 / X14
    expect(tierWords(XQ.ladder.find((x) => x.id === "X12")!.rating, XQ)).toBe("和认真下差不多");
  });

  it("下滑的由头：深夜在前、连着几盘其次，最多两件；隔了很久只在别的都没有时", () => {
    expect(slumpReasons({ hour: 0, minute: 40, runGames: 5, runMinutes: 70, awayDays: null })).toEqual(["现在 00:40，很晚了", "今天已经连着下了 5 盘"]);
    expect(slumpReasons({ hour: 15, minute: 0, runGames: 2, runMinutes: 130, awayDays: 20 })).toEqual(["这一阵已经下了 2 个多小时"]);
    expect(slumpReasons({ hour: 15, minute: 0, runGames: 1, runMinutes: 10, awayDays: 20 })).toEqual(["这几盘之前有 20 天没下了，手生"]);
    expect(slumpReasons({ hour: 22, minute: 59, runGames: 3, runMinutes: 30, awayDays: 3 })).toEqual([]);
  });

  const SCORE = /\d{3,}|水平分|难度|升档|降档/;
  it("飞跃：不带数、不说难度；手动选档的提一句换高一档，「棋逢对手」不提；全力以赴没有更高的", () => {
    const a = shiftTalk({ dir: "up", before: "和陪你玩差不多", after: "快到认真下了", stage: 1, manual: null, reasons: [] });
    expect(a.event).toContain("她原来觉得主人和陪你玩差不多，现在快到认真下了");
    expect(a.event).not.toMatch(/\d/);
    expect(a.event).not.toMatch(SCORE);
    expect(a.event).not.toContain("换成");
    expect(a.style).toContain("偷偷练了");
    expect(a.fallback).toBe("adapt-up-1");
    const m = shiftTalk({ dir: "up", before: "和认真下差不多", after: "和认真下差不多", stage: 3, manual: { level: "normal", offer: "hard" }, reasons: [] });
    expect(m.event).toContain("强了一截");
    expect(m.event).toContain("要不要换成「不留手」");
    expect(m.style).toContain("下战书");
    expect(shiftTalk({ dir: "up", before: "a", after: "b", stage: 0, manual: { level: "hard", offer: null }, reasons: [] }).event).toContain("已经是「不留手」");
  });

  it("下滑：温和、照由头问是不是累了；不笑他、不说变差、不说让着他；不写和三档比的话；开局说过好久没下就不再说", () => {
    const d = shiftTalk({ dir: "down", before: "和认真下差不多", after: "在陪你玩和认真下之间", stage: 4, manual: null, reasons: ["现在 00:40，很晚了", "今天已经连着下了 5 盘"] });
    expect(d.event).toBe("（插件判断）主人最近这几盘下得比平常差不少。现在 00:40，很晚了；今天已经连着下了 5 盘。");
    expect(d.event).not.toMatch(SCORE);
    expect(d.event).not.toContain("陪你玩");
    expect(d.style).toContain("不要说他变差了、不要笑他、不要说你会让着他");
    expect(d.fallback).toBe("adapt-down-4");
    const m = shiftTalk({ dir: "down", before: "", after: "", stage: 2, manual: { level: "hard", offer: "normal" }, reasons: ["这几盘之前有 20 天没下了，手生"], awaySaid: true });
    expect(m.event).not.toContain("没下了");
    expect(m.event).toContain("要不要先换成「认真下」");
    expect(m.style).toContain("开局已经说过好久没下了");
  });

  it("台词：五个阶段的飞跃、下滑都有；下滑的里没有「变差」「菜」这类", () => {
    for (const dir of ["up", "down"])
      for (let s = 0; s < 5; s++) {
        const line = LINES.find((l) => l.id === `adapt-${dir}-${s}`);
        expect(line, `adapt-${dir}-${s}`).toBeTruthy();
        for (const t of line!.defaults) expect(t.length).toBeLessThanOrEqual(30);
      }
    const downs = LINES.filter((l) => l.id.startsWith("adapt-down-")).flatMap((l) => l.defaults);
    for (const t of downs) expect(t).not.toMatch(/变差|菜|退步|不行|笨|弱/);
  });
});

describe("调过的门槛（docs/features.md「水平突变」）", () => {
  const G = GOMOKU_CONFIG;
  /** 之前 8 局有质量那份的表现 1300（μ 是 1100：人的质量那份整体偏高也不要紧，和自己比）；最近几局赢（输）了对手分 1100 的那一级。 */
  const withBase = (xs: number[], o: Partial<Observation> = {}) => {
    const s = xs.length && xs[0] < 1300 ? 0 : 1;
    return {
      ...state([]),
      mu: 1100,
      recent: [...Array.from({ length: 8 }, () => 1300), ...xs].map((x, k) => ob(x, { at: k, p: x, mu0: 1100, e: 1100, dp: true, ...(k >= 8 ? { s } : {}), ...o })),
    };
  };
  it("五子棋（0.17.0 局后深算以后）：只看深算过、有质量那份的局，和自己之前 8 局的平均比；最近 2 局平均高 ≥ 300、两局各 ≥ 100", () => {
    expect(detectShift(withBase([1610, 1610]), G, 0)?.dir).toBe("up");
    expect(detectShift(withBase([990, 990]), G, 0)?.dir).toBe("down");
    expect(detectShift(withBase([1590, 1590]), G, 0)).toBeNull();
    expect(detectShift(withBase([1350, 1900]), G, 0)).toBeNull();
    // 中间夹着没有质量那份的局（只有胜负）、没深算完的局（退回浅的）：跳过
    const st = withBase([1610, 1610]);
    st.recent.splice(9, 0, ob(500, { at: 8.5, mu0: 1100, e: 1100, s: 1 }), ob(2000, { at: 8.6, p: 2000, mu0: 1100, e: 1100, s: 1 }));
    expect(detectShift(st, G, 0)?.dir).toBe("up");
    // 这局本身没深算：不判
    st.recent.push(ob(2000, { at: 20, p: 2000, mu0: 1100, s: 1 }));
    expect(detectShift(st, G, 0)).toBeNull();
    // 之前凑不够 8 局
    const few = withBase([1610, 1610]);
    few.recent.splice(0, 1);
    expect(detectShift(few, G, 0)).toBeNull();
    // 「她原来觉得……」用的是这几局之前的 μ，不是表现的平均
    expect(detectShift(withBase([1610, 1610]), G, 0)!.from).toBe(1100);
  });

  it("五子棋：胜负要往同一个方向（得分比预期多 0.5 以上）；μ 高也判（L3 的 1350 上限去掉了）", () => {
    // 质量说好了，可两盘都输了
    expect(detectShift(withBase([1610, 1610], { s: 0 }), G, 0)).toBeNull();
    // 一赢一和：0.5 + 1 − 2 × 0.5 = 0.5 ≥ 0.5
    const st = withBase([1610, 1610]);
    st.recent[8] = { ...st.recent[8], s: 0.5 };
    expect(detectShift(st, G, 0)?.dir).toBe("up");
    // 两和：0，不够
    const draws = withBase([1610, 1610], { s: 0.5 });
    expect(detectShift(draws, G, 0)).toBeNull();
    expect(detectShift(withBase([1610, 1610], { mu0: 1600, e: 1600 }), G, 0)?.dir).toBe("up");
  });

  it("象棋：最近 3 局（有质量那份的）比之前 8 局平均高 ≥ 500、至少 2 局各 ≥ 200，胜负得分比预期多 0.9 以上", () => {
    const base = (xs: number[], s = 1) => ({
      ...state([]),
      mu: 900,
      recent: [...Array.from({ length: 8 }, () => 900), ...xs].map((x, k) => ob(x, { at: k, p: x, mu0: 900, e: 900, dp: true, ...(k >= 8 ? { s } : {}) })),
    });
    expect(detectShift(base([1450, 1450, 1450]), XQ, 0)?.dir).toBe("up");
    expect(detectShift(base([1350, 1350, 1350]), XQ, 0)).toBeNull();
    expect(detectShift(base([350, 350, 350], 0), XQ, 0)?.dir).toBe("down");
    // 三盘里两赢一输：得分比预期多 0.5，不够 0.9
    const st = base([1450, 1450, 1450]);
    st.recent[9] = { ...st.recent[9], s: 0 };
    expect(detectShift(st, XQ, 0)).toBeNull();
  });
});
