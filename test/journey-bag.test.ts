// 棋袋（游历五子棋的新底子）：一盘里从袋里抽子下——手上三颗挑一颗、袋空没连成就输、带本事的子、换一手、重放。
import { describe, expect, it } from "vitest";
import { judge } from "../src/journey.js";
import { BAG_HAND, BAG_SWAPS, GROW_ADD, START_BAG, STONE_COPIES, bagFor, stoneById, swapIn } from "../web/journey/bag.js";
import { START_POOLS, STONE_CARDS, cardById } from "../web/journey/cards.js";
import { LevelGame, replayLevel } from "../web/journey/level.js";
import { ROCK, rulesOf } from "../web/journey/rules.js";
import { finishLevel, isBag, levelSpec, newRun, pick, type LevelSpec, type Run } from "../web/journey/run.js";

const B = 1;
const W = 2;
const at = (x: number, y: number) => y * 15 + x;
const rules = (seed = 7) => rulesOf([], { you: B, seed });
const spec = (bag: string[], more: Partial<LevelSpec> = {}): LevelSpec => ({ type: "game", you: B, limit: 0, setup: [], engine: { rung: "G2" }, bag, ...more });
/** 一袋同一种子（抽到哪颗都一样），好写用例。 */
const all = (id: string, n = 6) => Array(n).fill(id);

describe("棋袋：一盘里的袋子", () => {
  it("袋子：出发 20 颗；不够这一盘限的手数拿素子补齐；不认识的子不要", () => {
    expect(START_BAG.length).toBe(20);
    expect(START_BAG.every((id) => stoneById(id))).toBe(true);
    expect(bagFor(["twin", "nope"], 4)).toEqual(["twin", "plain", "plain", "plain"]);
    const g = new LevelGame(spec(START_BAG, { limit: 30 }), rules());
    expect([g.limit, g.stonesLeft, g.hand.length]).toEqual([0, 30, BAG_HAND]);
    // 没有袋子的一盘照旧数限手
    const old = new LevelGame({ type: "game", you: B, limit: 20, setup: [], engine: { rung: "G2" } }, rules());
    expect([old.limit, old.bag0, old.hand]).toEqual([20, null, []]);
  });

  it("每手用掉手上挑的那一颗、再补一颗；同一个种子洗出来一样；手上和袋里都空了没连成就输", () => {
    const a = new LevelGame(spec(START_BAG), rules(3));
    const b = new LevelGame(spec(START_BAG), rules(3));
    expect(a.hand).toEqual(b.hand);
    expect(a.pile).toEqual(b.pile);
    const g = new LevelGame(spec(all("plain", 3)), rules());
    const mine = [at(0, 0), at(2, 0), at(4, 0)];
    const hers = [at(0, 14), at(2, 14)];
    expect(g.play(mine[0]).ok).toBe(true);
    expect(g.stonesLeft).toBe(2);
    g.herPlay(hers[0]);
    g.play(mine[1]);
    g.herPlay(hers[1]);
    expect(g.play(mine[2])).toMatchObject({ over: true, result: "lose", why: "袋子空了，没连成" });
  });

  it("挑第几颗：下的是那一颗；连着改主意只记最后一次；重放回到同一手", () => {
    const g = new LevelGame(spec(START_BAG), rules(11));
    const k = g.hand.findIndex((id) => id === "plain");
    const before = g.hand.slice();
    expect([g.pick(9), g.pick(0), g.pick(k)]).toEqual([false, true, true]);
    expect(g.log).toEqual([["k", k]]);
    g.play(at(7, 7));
    expect(g.hand.length).toBe(BAG_HAND);
    expect(g.stonesLeft).toBe(19);
    expect(before.length).toBe(BAG_HAND);
    g.herPlay(at(8, 8));
    const back = replayLevel(spec(START_BAG), rules(11), g.log);
    expect([back.ok, back.game.hand, back.game.pile]).toEqual([true, g.hand, g.pile]);
  });

  it("双子：下完再跟一颗素子（不从手上出），两颗不在同一条线上隔 4 格以内", () => {
    const g = new LevelGame(spec(all("twin")), rules());
    expect(g.play(at(7, 7))).toMatchObject({ ok: true, again: true });
    expect(g.stonesLeft).toBe(5);
    expect(g.play(at(8, 7)).ok).toBe(false);
    expect(g.play(at(8, 9)).ok).toBe(true);
    expect([g.stonesLeft, g.yourMoves, g.turn]).toEqual([5, 1, W]);
  });

  it("磐石：落下的是石头，算你下了一手", () => {
    const g = new LevelGame(spec(all("rock")), rules());
    expect(g.play(at(7, 7)).ok).toBe(true);
    expect([g.cells[at(7, 7)], g.yourMoves, g.turn, g.rocks.at(-1)]).toEqual([ROCK, 1, W, { at: 0, cell: at(7, 7), by: "bag" }]);
  });

  it("破子、化子：落下后点旁边一颗她的子（拿掉 / 变成石头），点完她才能下；旁边没有她的子就照常", () => {
    for (const [id, after] of [["break", 0], ["turn", ROCK]] as const) {
      const g = new LevelGame(spec(all(id)), rules());
      g.play(at(7, 7));
      expect(g.placing).toBeNull();
      g.herPlay(at(8, 8));
      g.play(at(8, 7));
      expect(g.placing).toMatchObject({ kind: id === "break" ? "take" : "petrify", at: at(8, 7) });
      expect(g.herPlay(at(0, 0)).ok).toBe(false);
      expect(g.place(at(0, 0)).ok).toBe(false);
      expect(g.place(at(8, 8)).ok).toBe(true);
      expect([g.cells[at(8, 8)], g.placing]).toEqual([after, null]);
      expect(g.herPlay(at(0, 0)).ok).toBe(true);
      const back = replayLevel(spec(all(id)), rules(), g.log);
      expect([back.ok, Array.from(back.game.cells)]).toEqual([true, Array.from(g.cells)]);
    }
  });

  it("养子：这一手连成三个以上，袋里添两颗素子", () => {
    const g = new LevelGame(spec(all("grow", 5)), rules());
    g.play(at(5, 5));
    g.herPlay(at(0, 14));
    g.play(at(6, 5));
    expect([g.stonesLeft, g.grew]).toEqual([3, 0]);
    g.herPlay(at(2, 14));
    g.play(at(7, 5));
    expect([g.stonesLeft, g.grew]).toEqual([2 + GROW_ADD, 1]);
  });

  it("换一手：手上的放回去、洗过、重抽；一盘两次；重放得一样", () => {
    const g = new LevelGame(spec(START_BAG), rules(5));
    expect(g.swapLeft).toBe(BAG_SWAPS);
    expect(g.swap()).toBe(true);
    expect([g.stonesLeft, g.hand.length, g.swapLeft]).toEqual([20, BAG_HAND, BAG_SWAPS - 1]);
    g.play(at(7, 7));
    g.herPlay(at(8, 8));
    expect(g.swap()).toBe(true);
    expect(g.swap()).toBe(false);
    const back = replayLevel(spec(START_BAG), rules(5), g.log);
    expect([back.ok, back.game.hand, back.game.pile]).toEqual([true, g.hand, g.pile]);
  });
});

describe("棋袋和别的卡叠着用", () => {
  const cells = (g: LevelGame) => Array.from(g.cells);
  const back = (g: LevelGame, s: LevelSpec, r: ReturnType<typeof rules>) => cells(replayLevel(s, r, g.log).game);

  it("悔一手：对子的两颗一起退；上一手是磐石也退得了", () => {
    const r = { ...rules(), undo: 1 };
    const twin = new LevelGame(spec(all("twin")), r);
    const empty = cells(twin);
    twin.play(at(7, 7));
    twin.play(at(8, 9));
    twin.herPlay(at(0, 0));
    expect(twin.undo()).toBe(true);
    expect([cells(twin), twin.doubling, twin.yourMoves, twin.stonesLeft]).toEqual([empty, 0, 0, 6]);
    expect(back(twin, spec(all("twin")), r)).toEqual(empty);

    const rock = new LevelGame(spec(all("rock")), r);
    rock.play(at(7, 7));
    rock.herPlay(at(0, 0));
    expect(rock.undo()).toBe(true);
    expect([cells(rock), rock.stonesLeft]).toEqual([empty, 6]);
  });

  it("双子那一手的第一颗是磐石：落下的一样是石头，再跟一颗你的子", () => {
    const r = { ...rules(), double: 1 };
    const g = new LevelGame(spec(all("rock")), r);
    g.startDouble();
    expect(g.play(at(7, 7))).toMatchObject({ ok: true, again: true });
    expect(g.shutCells()).toContain(at(8, 8));
    expect(g.play(at(8, 9)).ok).toBe(true);
    expect([g.cells[at(7, 7)], g.cells[at(8, 9)], g.yourMoves, g.stonesLeft]).toEqual([ROCK, B, 1, 5]);
    expect(back(g, spec(all("rock")), r)).toEqual(cells(g));
  });

  it("双子那一手的第一颗是破子、养子：看它自己落的那一格", () => {
    const r = { ...rules(), double: 1 };
    const g = new LevelGame(spec(all("break")), r);
    g.play(at(2, 2));
    g.herPlay(at(8, 8));
    g.startDouble();
    g.play(at(8, 7));
    g.play(at(1, 12));
    expect(g.placing).toMatchObject({ kind: "take", at: at(8, 7) });
    expect(g.placeable()).toEqual([at(8, 8)]);

    const w = new LevelGame(spec(all("grow", 8)), r);
    w.play(at(5, 5));
    w.herPlay(at(0, 14));
    w.play(at(6, 5));
    w.herPlay(at(2, 14));
    w.startDouble();
    w.play(at(7, 5));
    w.play(at(1, 12));
    expect(w.grew).toBe(1);
  });

  it("盲下：破子拿掉的那颗不再算淡掉的子，后来下在那一格的看得见", () => {
    const s = spec(all("break", 12), { fade: 4 });
    const g = new LevelGame(s, rules());
    g.play(at(2, 2));
    g.herPlay(at(8, 8));
    g.play(at(8, 7));
    g.place(at(8, 8));
    g.herPlay(at(0, 14));
    g.play(at(4, 12));
    g.herPlay(at(2, 14));
    g.play(at(12, 2));
    expect(g.hidden().has(at(8, 8))).toBe(false);
    g.herPlay(at(8, 8));
    expect(g.hidden().has(at(2, 2))).toBe(true);
    expect(g.hidden().has(at(8, 8))).toBe(false);
  });
});

describe("棋袋：整趟的袋子", () => {
  const POOL = ["first", "charge", "rocks", "roomy", "jieju"];
  it("新开的五子棋一趟带着出发的那一袋；象棋、围棋没有袋子", () => {
    const run = newRun({ seed: 5, pool: POOL });
    expect([run.v, run.bag, isBag(run)]).toEqual([3, START_BAG, true]);
    expect(isBag(newRun({ game: "xiangqi", seed: 5, pool: [] }))).toBe(false);
    expect(isBag(newRun({ game: "go", seed: 5, pool: [] }))).toBe(false);
  });

  it("三选一里每次有一样棋子（出发那一次也是），卡池里不存棋子卡；挑了换两颗进袋、不占手上的位置", () => {
    for (let s = 0; s < 40; s++) {
      const run = newRun({ seed: s, pool: POOL });
      const cards = (run.offer as { cards: string[] }).cards;
      expect(cards.filter((id) => STONE_CARDS.includes(id)).length).toBe(1);
      expect(run.pool.some((id) => STONE_CARDS.includes(id))).toBe(false);
    }
    const run = newRun({ seed: 1, pool: POOL });
    const st = (run.offer as { cards: string[] }).cards.find((id) => STONE_CARDS.includes(id))!;
    const took = pick(run, st);
    const kind = cardById(st)!.stone!;
    expect(took.cards).toEqual([]);
    expect(took.bag!.filter((id) => id === kind).length).toBe(START_BAG.filter((id) => id === kind).length + STONE_COPIES);
    expect(took.bag!.length).toBe(START_BAG.length);
    expect(swapIn(["plain", "twin"], "rock")).toEqual(["rock", "twin"]);
  });

  it("一盘的关带着这一趟的袋子，题不带；关主那一盘袋子补到 30 颗", () => {
    let run = pick(newRun({ seed: 3, pool: POOL }), null);
    const specs = run.map.layers.flat().map((n) => levelSpec(run, n, []));
    for (const s of specs) expect(Array.isArray(s.bag)).toBe(s.type === "game");
    const boss = specs.find((s) => s.boss)!;
    expect(new LevelGame(boss, rulesOf([], { you: boss.you })).stonesLeft).toBe(30);
    run = { ...run, bag: undefined, v: 2 };
    expect(levelSpec(run, run.map.layers[1][0], []).bag).toBeUndefined();
  });
});

describe("棋袋：插件核对输赢", () => {
  it("带着挑子、换手的事件照样重放得出赢；事件里少了那几手就不认", () => {
    let run = newRun({ seed: 3, pool: [] });
    const node = run.map.layers[1][0];
    const spec: LevelSpec = { type: "game", you: 1, limit: 20, setup: [], engine: { rung: "G2" }, bag: Array(20).fill("plain") };
    run = { ...run, phase: "level", at: node.id, level: { node: node.id, attempt: 1, spec, log: [], puzzle: null, ms: 0 } };
    const mine = [112, 113, 114, 115, 116];
    const hers = [0, 30, 60, 90];
    const log: unknown[] = [["k", 1], ["w"]];
    mine.forEach((m, k) => {
      log.push(["y", m]);
      if (k < hers.length) log.push(["h", hers[k]]);
    });
    expect(judge(run, "win", log)).toEqual({ ok: true });
    expect(judge(run, "win", log.slice(0, -1)).ok).toBe(false);
  });
});

describe("棋袋：赌注赢了给的", () => {
  it("手上卡多、卡池剩得少时也给足四张，必有一张少见的，不重样", () => {
    for (let seed = 1; seed <= 60; seed++) {
      let run = newRun({ game: "gomoku", seed, pool: START_POOLS.gomoku });
      if (run.phase === "pick") run = pick(run, null);
      const to = run.map.layers[1][0].id;
      const won: Run = { ...run, cards: START_POOLS.gomoku.slice(0, 5), phase: "level", at: to, path: ["0-0", to], level: { node: to, attempt: 1, spec: levelSpec(run, run.map.layers[1][0]), log: [], puzzle: null, ms: 0, wager: "small" } };
      expect(isBag(won)).toBe(true);
      const { offer } = finishLevel(won, "win");
      const ids = offer?.kind === "pick" ? offer.cards : [];
      expect(new Set(ids).size).toBe(4);
      expect(ids.some((id) => cardById(id)?.rare)).toBe(true);
    }
  });
});
