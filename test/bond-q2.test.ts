// 棋缘 Q2（docs/board-games/bond.md §3.3、§3.5）：开局起名（哪一路、常下、改名、删名）、赌注的几种结果、解锁按阶段一次提一样、不重复提。

import { describe, expect, it } from "vitest";
import { UNLOCKS, emptyBond, hasUnlock, markTold, markUnlock, nextUnlock, parseBond, bondView } from "../src/bond.js";
import { NAME_AFTER, countOpening, giveName, nameFromText, namedOf, openingOf, openingsView, removeOpening, renameOpening, templateName, validName } from "../src/openings-name.js";
import {
  HER_LINES,
  STAKE_TEXT,
  applyOwe,
  emptyWager,
  fillClaim,
  herLines,
  inkOf,
  lapseClaim,
  noteSettled,
  offerFor,
  offerList,
  parseWager,
  payOwe,
  pickLine,
  refuse,
  refuseFor,
  setBet,
  settleBet,
  stakesFor,
  useGrip,
  welch,
  youLine,
} from "../src/wager.js";
import { Game as XGame, parseIccs } from "../web/xiangqi-rules.js";

const T0 = new Date(2026, 10, 17, 20, 0).getTime();
const DAY = 86_400_000;
const c = (x: number, y: number) => (y + 7) * 15 + (x + 7);

describe("开局起名：哪一路", () => {
  it("五子棋按前 3 手、8 种对称归一（转一下、翻一下是同一路）；你执黑执白分开", () => {
    const a = openingOf("gomoku", { you: "black", moves: [c(0, 0), c(1, 0), c(1, 1), c(3, 3)] })!;
    const b = openingOf("gomoku", { you: "black", moves: [c(0, 0), c(0, -1), c(-1, -1)] })!;
    const w = openingOf("gomoku", { you: "white", moves: [c(0, 0), c(1, 0), c(1, 1)] })!;
    expect(a.key).toBe(b.key);
    expect(w.key).not.toBe(a.key);
    expect(a.at).toBe(3);
    expect(openingOf("gomoku", { you: "black", moves: [c(0, 0), c(1, 0)] })).toBeNull();
    expect(a.template).toBe("天元斜连");
    expect(validName(a.template, [])).toBe(true);
  });

  it("象棋：一直在开局库里是标准开局（叫原名，不起名）；你先出库的才是你的变化，左右对称归一", () => {
    const iccs = (s: string) => s.split(" ").map(parseIccs);
    const std = openingOf("xiangqi", { you: "red", moves: iccs("h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 c3c4 g6g5 h0h6 h7i7 h6g6 i7i8 b0c2") })!;
    expect(std.std).toBeTruthy();
    // 红：中炮以后第二步出了库（自己的变化）
    const mine = openingOf("xiangqi", { you: "red", moves: iccs("h2e2 h9g7 a3a4 i9h9") })!;
    const mirrored = openingOf("xiangqi", { you: "red", moves: iccs("b2e2 b9c7 i3i4 a9b9") })!;
    expect(mine.std).toBeUndefined();
    expect(mine.key).toBe(mirrored.key);
    expect(mine.template).toBe("中炮挺兵");
    expect(mine.at).toBe(3);
    // 她先出的库：不算你的
    const hers = openingOf("xiangqi", { you: "red", moves: iccs("h2e2 a6a5 h0g2") });
    expect(hers === null || !!hers.std).toBe(true);
    // 让子局不起名
    expect(openingOf("xiangqi", { you: "red", moves: iccs("h2e2"), fen: new XGame({ fen: "rnbakab1r/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1" }).startFen })).toBeNull();
  });

  it("围棋：二连星、星小目、天元是标准的；三三高目这类给你起名；让子局不算", () => {
    const n = 19;
    const at = (x: number, y: number) => y * n + x;
    expect(openingOf("go", { you: "black", size: n, moves: [at(3, 3), at(15, 15), at(15, 3)] })!.std).toBe("二连星");
    expect(openingOf("go", { you: "black", size: n, moves: [at(3, 3), at(15, 15), at(16, 15)] })!.std).toBe("星小目");
    expect(openingOf("go", { you: "black", size: n, moves: [at(9, 9), at(3, 3), at(15, 15)] })!.std).toBe("天元开局");
    const own = openingOf("go", { you: "black", size: n, moves: [at(2, 2), at(15, 15), at(14, 3)] })!;
    expect(own.std).toBeUndefined();
    expect(own.template).toBe("三三高目");
    expect(openingOf("go", { you: "black", size: n, handicap: 2, moves: [at(2, 2), at(15, 15), at(14, 3)] })).toBeNull();
  });
});

describe("开局起名：常下、起名、改名、删名", () => {
  const o = openingOf("gomoku", { you: "black", moves: [c(0, 0), c(1, 0), c(1, 1)] })!;

  it(`下够 ${NAME_AFTER} 次才起；她起的名合格就用，不合格用模板；重名的模板加字`, () => {
    const list = emptyBond().openings;
    expect(countOpening(list, o).due).toBe(false);
    expect(countOpening(list, o).due).toBe(false);
    const third = countOpening(list, o);
    expect(third.due).toBe(true);
    expect(giveName(list, third.entry!, o, "……这路我叫它「天外飞星」吧。", T0)).toBe("天外飞星");
    expect(third.entry!.by).toBe("her");
    expect(countOpening(list, o).due).toBe(false);
    // 不合格：太长、不是汉字、不雅、重名 → 模板
    expect(nameFromText("叫它「Abc」", [])).toBeNull();
    expect(nameFromText("叫它「一二三四五六七」", [])).toBeNull();
    expect(nameFromText("叫它「傻瓜开局」", [])).toBeNull();
    expect(nameFromText("叫它「天外飞星」", ["天外飞星"])).toBeNull();
    expect(templateName(o, ["天元斜连"])).toBe("天元斜连二");
    expect(namedOf(list, o.key)?.name).toBe("天外飞星");
    expect(openingsView(list)).toEqual([expect.objectContaining({ name: "天外飞星", by: "her", game: "gomoku" })]);
  });

  it("叫不了模型：用模板名", () => {
    const list = emptyBond().openings;
    let e = countOpening(list, o);
    e = countOpening(list, o);
    e = countOpening(list, o);
    expect(giveName(list, e.entry!, o, null, T0)).toBe("天元斜连");
    expect(e.entry!.by).toBe("tpl");
  });

  it("改名：2–6 个汉字、不重名；删了她不再叫、也不再起", () => {
    const list = emptyBond().openings;
    for (let k = 0; k < 3; k++) countOpening(list, o);
    giveName(list, list[0], o, null, T0);
    expect(renameOpening(list, o.key, "a")).toBe("名字要 2–6 个汉字");
    expect(renameOpening(list, o.key, "我的开局")).toBeNull();
    expect(namedOf(list, o.key)?.by).toBe("you");
    expect(removeOpening(list, o.key)).toBe(true);
    expect(namedOf(list, o.key)).toBeNull();
    expect(countOpening(list, o).due).toBe(false);
    expect(openingsView(list)).toEqual([]);
  });

  it("存进 bond.json 读得回来；老文件没有这几样也读得进来", () => {
    const d = emptyBond();
    for (let k = 0; k < 3; k++) countOpening(d.openings, o);
    giveName(d.openings, d.openings[0], o, null, T0);
    const back = parseBond(JSON.parse(JSON.stringify(d)));
    expect(back.openings[0]).toMatchObject({ name: "天元斜连", n: 3, by: "tpl" });
    const old = parseBond({ v: 1, total: 0, flow: [], stage: 1 });
    expect(old.openings).toEqual([]);
    expect(old.wager).toEqual({ grips: [], history: [] });
    expect(old.series).toBeNull();
  });
});

describe("赌注", () => {
  it("她提：棋友以后（解锁了）、今天没提过、上一盘险胜或者你刚赢她；悔棋多 → 不许悔棋，你刚赢 → 欠一句，险胜 → 执后手", () => {
    const w = emptyWager();
    expect(offerFor(w, { can: false, at: T0, last: { result: "you", close: false } })).toBeNull();
    expect(offerFor(w, { can: true, at: T0, last: { result: "her", close: false } })).toBeNull();
    expect(offerFor(w, { can: true, at: T0, last: { result: "you", close: false } })).toBe("say");
    expect(offerFor(w, { can: true, at: T0, last: { result: "her", close: true } })).toBe("second");
    expect(offerFor({ ...w, lastUndos: 3 }, { can: true, at: T0, last: { result: "you", close: false } })).toBe("undo");
    setBet(w, null, "her", "gomoku", T0);
    expect(offerFor(w, { can: true, at: T0 + 3600_000, last: { result: "you", close: false } })).toBeNull();
    expect(offerFor(w, { can: true, at: T0 + DAY, last: { result: "you", close: false } })).toBe("say");
  });

  it("你输了：欠一注，下一盘兑现（算了的局才算兑现，不算的接着欠）", () => {
    const w = emptyWager();
    setBet(w, "second", "you", "gomoku", T0);
    expect(settleBet(w, { result: "her", at: T0 })).toMatchObject({ kind: "owe", owe: { stake: "second", loser: "you" } });
    expect(w.cur).toBeUndefined();
    expect(applyOwe(w, "r2")).toMatchObject({ on: "r2" });
    expect(payOwe(w, false)).toBeNull();
    expect(w.owe).toBeDefined();
    expect(w.owe!.on).toBeUndefined();
    applyOwe(w, "r3");
    expect(payOwe(w, true)).toMatchObject({ loser: "you" });
    expect(w.owe).toBeUndefined();
    expect(w.history.at(-1)).toMatchObject({ end: "paid", loser: "you" });
  });

  it("她输了：欠一注（她不能赖）；和了作废", () => {
    const w = emptyWager();
    setBet(w, "say", "her", "xiangqi", T0);
    settleBet(w, { result: "you", at: T0 });
    // 欠一句：你赢了先挑她说哪句，挑了才是欠着的
    expect(w.claim).toMatchObject({ stake: "say" });
    pickLine(w, "我输了", 0);
    expect(w.owe).toMatchObject({ loser: "her", line: "我输了" });
    expect(welch(w)).toBeNull();
    expect(STAKE_TEXT.say.her).toContain("她");
    const v = emptyWager();
    setBet(v, "undo", "you", "go", T0);
    expect(settleBet(v, { result: "draw", at: T0 })).toEqual({ kind: "void" });
    expect(v.owe).toBeUndefined();
    expect(v.history.at(-1)).toMatchObject({ end: "void", loser: "draw" });
  });

  it("赖账：只有你欠的能赖；赖了这一注没了，记成 welched", () => {
    const w = emptyWager();
    setBet(w, "undo", "you", "gomoku", T0);
    settleBet(w, { result: "her", at: T0 });
    applyOwe(w, "r2");
    expect(welch(w)).toMatchObject({ stake: "undo" });
    expect(w.owe).toBeUndefined();
    expect(payOwe(w, true)).toBeNull();
    expect(w.history.at(-1)!.end).toBe("welched");
    const back = parseWager(JSON.parse(JSON.stringify(w)));
    expect(back.history.at(-1)).toMatchObject({ end: "welched", stake: "undo" });
  });
});

describe("赌注重新设计：她提、她不应、欠一句、起外号、把柄、题字", () => {
  it("「老对手」以后才有起外号、把柄、题字；欠一句一档比一档难开口", () => {
    expect(stakesFor(false)).toEqual(["second", "undo", "say"]);
    expect(stakesFor(true)).toEqual(["second", "undo", "say", "nick", "grip", "ink"]);
    expect(herLines(0)).toEqual([...HER_LINES[0]]);
    expect(herLines(2)).toHaveLength(6);
    expect(youLine(0)).toBe("愿赌服输");
    expect(youLine(2)).toBe("我棋臭");
  });

  it("她提：你刚赢她想扳回面子（把柄、起外号），她险胜想压着你（执后手、题字）；「换一样」往下挑", () => {
    const w = emptyWager();
    const all = stakesFor(true);
    expect(offerList(w, { result: "you", close: false }, all).slice(0, 3)).toEqual(["grip", "nick", "say"]);
    expect(offerList(w, { result: "her", close: true }, all).slice(0, 2)).toEqual(["second", "ink"]);
    expect(offerList({ ...w, lastUndos: 2 }, { result: "you", close: false }, all)[0]).toBe("undo");
    expect(new Set(offerList(w, { result: "you", close: false }, all)).size).toBe(6);
    expect(offerFor(w, { can: true, at: T0, last: { result: "you", close: false }, avail: all })).toBe("grip");
  });

  it("她不应：刚输给你的那一样、你已经攥着她的把柄；一天最多不应一次", () => {
    const w = emptyWager();
    expect(refuseFor(w, "second", T0)).toBeNull();
    setBet(w, "second", "you", "gomoku", T0);
    settleBet(w, { result: "you", at: T0 });
    expect(refuseFor(w, "second", T0 + 1000)).toBe("lost");
    expect(refuseFor(w, "undo", T0 + 1000)).toBeNull();
    refuse(w, T0 + 1000);
    expect(refuseFor(w, "second", T0 + 2000)).toBeNull();
    expect(refuseFor(w, "second", T0 + DAY)).toBe("lost");
    const g = emptyWager();
    g.grips.push({ holder: "you", game: "go", at: T0 });
    expect(refuseFor(g, "grip", T0)).toBe("grip");
  });

  it("欠一句：你输了她挑你说最难开口的那档；你赢了没挑，下一盘开局由她挑第一句", () => {
    const w = emptyWager();
    setBet(w, "say", "you", "gomoku", T0);
    expect(settleBet(w, { result: "her", at: T0, tier: 1 })).toMatchObject({ kind: "owe", owe: { loser: "you", line: "还是你厉害" } });
    const v = emptyWager();
    setBet(v, "say", "you", "gomoku", T0);
    settleBet(v, { result: "you", at: T0, tier: 0 });
    expect(pickLine(v, "其实我在等你来下", 0)).toBeNull(); // 还没到「知己」
    expect(lapseClaim(v)).toMatchObject({ loser: "her", line: HER_LINES[0][0] });
    expect(v.claim).toBeUndefined();
    expect(v.history.at(-1)).toMatchObject({ stake: "say", note: HER_LINES[0][0] });
  });

  it("起外号：认不出开局作废；你赢了等你起，没起就算了；她赢了当场起", () => {
    const w = emptyWager();
    setBet(w, "nick", "you", "gomoku", T0);
    expect(settleBet(w, { result: "you", at: T0, open: null })).toEqual({ kind: "void" });
    setBet(w, "nick", "you", "gomoku", T0 + 1);
    expect(settleBet(w, { result: "you", at: T0 + 1, open: { key: "k", desc: "d" } })).toMatchObject({ kind: "claim", claim: { stake: "nick", key: "k" } });
    expect(fillClaim(w, "ink", "x")).toBeNull();
    expect(fillClaim(w, "nick", "天外飞星")).toMatchObject({ key: "k" });
    expect(w.history.at(-1)).toMatchObject({ end: "paid", note: "天外飞星" });
    setBet(w, "nick", "you", "gomoku", T0 + 2);
    settleBet(w, { result: "you", at: T0 + 2, open: { key: "k", desc: "d" } });
    expect(lapseClaim(w)).toBeNull();
    expect(w.history.at(-1)!.end).toBe("void");
    setBet(w, "nick", "you", "gomoku", T0 + 3);
    expect(settleBet(w, { result: "her", at: T0 + 3, open: { key: "k", desc: "d" } })).toEqual({ kind: "now", stake: "nick", winner: "her" });
    noteSettled(w, T0 + 3, "送子开局");
    expect(w.history.at(-1)).toMatchObject({ end: "paid", note: "送子开局", loser: "you" });
  });

  it("把柄：赢的人攥着（每边一个，新的顶掉旧的），用一次就没了", () => {
    const w = emptyWager();
    setBet(w, "grip", "you", "go", T0);
    expect(settleBet(w, { result: "you", at: T0 })).toEqual({ kind: "now", stake: "grip", winner: "you" });
    setBet(w, "grip", "you", "go", T0 + 1);
    settleBet(w, { result: "you", at: T0 + 1 });
    expect(w.grips).toEqual([{ holder: "you", game: "go", at: T0 + 1 }]);
    expect(useGrip(w, "her")).toBeNull();
    expect(useGrip(w, "you")).toMatchObject({ at: T0 + 1 });
    expect(w.grips).toEqual([]);
    expect(w.history.at(-1)!.end).toBe("paid");
  });

  it("题字：你赢了你写、她赢了她写；棋谱本收页时按那一盘找得到", () => {
    const w = emptyWager();
    setBet(w, "ink", "you", "xiangqi", T0);
    settleBet(w, { result: "you", at: T0, rec: "r1" });
    fillClaim(w, "ink", "一炮定乾坤");
    setBet(w, "ink", "you", "xiangqi", T0 + 1);
    settleBet(w, { result: "her", at: T0 + 1, rec: "r2" });
    noteSettled(w, T0 + 1, "落子太急");
    expect(inkOf(w, "r1")).toEqual({ by: "you", text: "一炮定乾坤" });
    expect(inkOf(w, "r2")).toEqual({ by: "her", text: "落子太急" });
    expect(inkOf(w, "r3")).toBeNull();
  });

  it("存进 bond.json 读得回来；老存档的「欠一句」（没有那一句）你欠的照「愿赌服输」，她欠的照旧先认", () => {
    const w = emptyWager();
    setBet(w, "say", "you", "gomoku", T0);
    settleBet(w, { result: "you", at: T0, rec: "r1" });
    w.grips.push({ holder: "her", game: "go", at: T0 });
    refuse(w, T0);
    const back = parseWager(JSON.parse(JSON.stringify(w)));
    expect(back.claim).toMatchObject({ stake: "say", rec: "r1" });
    expect(back.grips).toHaveLength(1);
    expect(back.refuseDay).toBe(w.refuseDay);
    expect(parseWager({ owe: { stake: "say", loser: "you", game: "go", at: T0 } }).owe!.line).toBe("愿赌服输");
    expect(parseWager({ owe: { stake: "say", loser: "her", game: "go", at: T0 } }).owe!.line).toBeUndefined();
  });
});

describe("解锁：按阶段、她一次提一样、不重复提", () => {
  it("到了一段：只有「提旧事」跟着这一段算提过；别的那一段的在以后的开局里一次一样", () => {
    const d = emptyBond();
    d.stage = 2;
    expect(nextUnlock(d, "gomoku")).toBeNull(); // 还没说到这一段
    markTold(d, 2, T0);
    expect(d.unlocked.map((u) => u.id)).toEqual(["recall"]);
    const seen: string[] = [];
    for (let k = 0; k < 20; k++) {
      const u = nextUnlock(d, "xiangqi");
      if (!u) break;
      expect(u.stage).toBeLessThanOrEqual(2);
      expect(seen).not.toContain(u.id);
      seen.push(u.id);
      markUnlock(d, u.id, T0 + k);
    }
    // 连珠禁手只在五子棋开局里提；镜子局要老对手
    expect(seen).not.toContain("renju");
    expect(seen).not.toContain("mirror");
    expect(nextUnlock(d, "gomoku")!.id).toBe("renju");
    markUnlock(d, "renju", T0);
    markUnlock(d, "renju", T0 + 1);
    expect(d.unlocked.filter((u) => u.id === "renju")).toHaveLength(1);
    expect(nextUnlock(d, "gomoku")).toBeNull();
    markTold(d, 3, T0);
    expect(nextUnlock(d, "go")!.id).toBe("mirror");
    expect(hasUnlock(d, "mirror")).toBe(false);
  });

  it("「新得」只列她提过的（新的在前），ids 给页面开关玩法", () => {
    const d = emptyBond();
    d.stage = 3;
    markTold(d, 3, T0);
    markUnlock(d, "wager", T0 + 1);
    const v = bondView(d);
    expect(v.unlocked[0]).toBe(UNLOCKS.find((u) => u.id === "wager")!.text);
    expect(v.ids).toEqual(["recall", "wager"]);
    expect(v.more).toBe(true);
    for (const u of UNLOCKS) markUnlock(d, u.id, T0);
    expect(bondView(d).more).toBe(false);
  });
});
