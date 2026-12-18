// 象棋游历的奇遇格（R5）：揭棋小局、三张揭棋的卡（翻她、士象自由、暗着吃）、插件核对、她不偷看。
import { describe, expect, it } from "vitest";
import { cardById } from "../web/journey/cards.js";
import { makeXqSearch } from "../web/journey/xq-her.js";
import { XqLevelGame, jqRules, leadOf, leadText, replayXq } from "../web/journey/xq-level.js";
import { xqRulesOf } from "../web/journey/xq-rules.js";
import { JQ_LEAD, JQ_LIMIT, choose, levelSpec, newRun, pick, poolAhead, type LevelSpec, type Run } from "../web/journey/run.js";
import { nodeById } from "../web/journey/map.js";
import { HIDDEN, RED, Game, typeOf } from "../web/xiangqi-rules.js";
import { jieqiView } from "../web/jieqi.js";
import { emptyJourney, handle } from "../src/journey.js";

/** 开一趟、出发那一次都不要（底子：开一趟先三选一），直接上地图。 */
const mapRun = (o: Parameters<typeof newRun>[0]): Run => {
  const r = newRun(o);
  return r.phase === "pick" ? pick(r, null) : r;
};

const fixed = { now: () => 0, rng: () => 0.5, maxDepth: 1 };
const oddSpec = (seed = 9): LevelSpec => ({ type: "game", odd: "jieqi", you: RED, fen: null, jieqi: { seed, lead: JQ_LEAD }, limit: JQ_LIMIT, engine: { rung: "X4", jq: "easy" } });
const rules = (cards: string[] = []) => xqRulesOf(cards, { you: RED, type: "game", seed: 1, node: "2-0" });

/** 一关下到底：你、她都用揭棋的引擎（固定层数），回那一关。 */
function playOut(g: XqLevelGame) {
  for (let k = 0; k < 120 && !g.over; k++) {
    const s = makeXqSearch(g, { rung: "X4", jq: "easy" }, g.rules, fixed);
    const best = s.run();
    if (g.turn === g.you) g.play(best.move);
    else g.herPlay(best.move);
  }
  return g;
}

describe("地图和关", () => {
  it("解锁了奇遇：象棋地图上有奇遇格，是一盘揭棋（你执红、20 步、领先 3 分）", () => {
    let found = null;
    for (let seed = 1; seed < 60 && !found; seed++) {
      const run = mapRun({ game: "xiangqi", seed, odd: true });
      const n = run.map.layers.flat().find((x) => x.type === "odd");
      if (n) found = { run, n };
    }
    expect(found).not.toBeNull();
    const spec = levelSpec(found!.run, nodeById(found!.run.map, found!.n.id)!, {} as never);
    expect(spec).toMatchObject({ type: "game", odd: "jieqi", you: RED, limit: JQ_LIMIT });
    expect(spec.jieqi!.lead).toBe(JQ_LEAD);
  });

  it("揭棋的卡只在前面还碰得到奇遇格时出", () => {
    const run = mapRun({ game: "xiangqi", seed: 3, odd: false, pool: ["xThink", "xReveal", "xFree", "xDark"] });
    expect(poolAhead(run, "0-0")).toEqual(["xThink"]);
    for (const id of ["xReveal", "xFree", "xDark"]) expect(cardById(id)!.applies).toEqual(["odd"]);
  });
});

describe("一关揭棋", () => {
  it("开局：除了将帅都扣着；同一个种子一样", () => {
    const a = new XqLevelGame(oddSpec(), rules());
    const b = new XqLevelGame(oddSpec(), rules());
    expect(a.fen0).toBe(b.fen0);
    expect(a.game.pos.cells.filter((p) => p & HIDDEN).length).toBe(30);
    expect(a.jq).toEqual({ sides: [true, true], free: [false, false], dark: false, legless: false, pawn: false });
  });

  it("翻她：只扣她那一方；士象自由只给你；暗着吃", () => {
    const g = new XqLevelGame(oddSpec(), rules(["xReveal", "xFree", "xDark"]));
    expect(jqRules(oddSpec(), rules(["xReveal", "xFree", "xDark"]))).toEqual({ sides: [false, true], free: [true, false], dark: true, legless: false, pawn: false });
    const red = g.game.pos.cells.filter((p) => p & HIDDEN && (p >> 3) % 2 === 0).length;
    const black = g.game.pos.cells.filter((p) => p & HIDDEN && (p >> 3) % 2 === 1).length;
    expect([red, black]).toEqual([0, 15]);
    expect(g.xr?.c[RED]?.free).toBe(true);
    expect(g.xr?.c[1]?.free ?? false).toBe(false);
  });

  it("比子力：你吃的减她吃的；暗着吃时你吃的暗子不算", () => {
    const g = new Game({ fen: "3k5/9/9/9/9/9/9/1*n7/9/1R2K4 w - - 0 1" });
    g.play((1) | (19 << 7));
    expect(leadOf(g, RED)).toBe(4);
    expect(leadOf(g, RED, true)).toBe(0);
    expect(typeOf(g.captures[0])).toBe(4);
  });

  it("走满 20 步比子力；插件照事件重放得到同一个结果；她不认输", () => {
    const g = playOut(new XqLevelGame(oddSpec(5), rules()));
    expect(g.over).toBe(true);
    const back = replayXq(oddSpec(5), rules(), g.log);
    expect(back.ok).toBe(true);
    expect(back.game.result).toBe(g.result);
    expect(back.game.why).toBe(g.why);
    expect(g.log.some((e) => e[0] === "r")).toBe(false);
  }, 60_000);

  it("她不偷看：给她的视图里没有真身份", () => {
    const g = new XqLevelGame(oddSpec(), rules());
    g.play(g.game.legalMoves()[0]);
    expect(jieqiView(g.game, g.jq!).fen).not.toMatch(/\*/);
    const s = makeXqSearch(g, { rung: "X4", jq: "easy" }, g.rules, fixed);
    expect(s.constructor.name).toBe("JieqiSearch");
  });
});

describe("插件：奇遇那一关照事件核对", () => {
  it("报赢了要重放真赢；输了的照收", () => {
    const d = emptyJourney();
    d.stats.walked = 2;
    const o = { at: 1, stage: 1, seed: () => 0 };
    // 找一个种子：地图上有奇遇格（天气管奇遇以后奇遇只在下雨的层，第 2 层开头晴天，所以从奇遇格下面那一格走过去）
    let seed = 0;
    for (let k = 1; k < 400; k++) {
      const r = mapRun({ game: "xiangqi", seed: k, odd: true });
      if (r.map.layers.flat().some((n) => n.type === "odd")) {
        seed = k;
        break;
      }
    }
    expect(seed).toBeGreaterThan(0);
    o.seed = () => seed;
    handle(d, { type: "journey-start", serious: 0, game: "xiangqi" }, o);
    handle(d, { type: "journey-pick", id: null, drop: null, game: "xiangqi" }, o);
    const run = d.active!;
    const odd = run.map.layers.flat().find((n) => n.type === "odd")!;
    const from = run.map.layers.flat().find((n) => n.next.includes(odd.id))!;
    // 下面那几关先算过（直接摆到奇遇格下面那一格）
    d.active = { ...run, phase: "map", at: from.id, path: ["0-0", from.id] };
    handle(d, { type: "journey-choose", node: odd.id, game: "xiangqi" }, o);
    const spec = d.active!.level!.spec;
    expect(spec.odd).toBe("jieqi");
    const g = playOut(new XqLevelGame(spec, xqRulesOf(d.active!.cards, { you: RED, type: "game", seed: d.active!.seed, node: odd.id })));
    const lie = g.result === "win" ? "lose" : "win";
    const bad = handle(d, { type: "journey-finish", game: "xiangqi", result: lie, why: "", log: g.log, ms: 1, board: null, moves: g.yourMoves, trapped: false }, o);
    if (lie === "win") expect(bad[0].kind).toBe("error");
    void choose;
  }, 60_000);
});

describe("揭棋比子力那一句（上沿和走满时）", () => {
  it("领先写你多吃了几分，落后写她多吃了几分（不写负数），持平写一样多", () => {
    expect(leadText(2)).toBe("你多吃了 2 分");
    expect(leadText(4.5)).toBe("你多吃了 4.5 分");
    expect(leadText(-13)).toBe("她多吃了 13 分");
    expect(leadText(-0.5)).toBe("她多吃了 0.5 分");
    expect(leadText(0)).toBe("吃的子一样多");
    expect(leadText(0.04)).toBe("吃的子一样多");
    for (const d of [-13, -2.5, 0, 3]) expect(leadText(d)).not.toMatch(/[−-]/);
  });
});
