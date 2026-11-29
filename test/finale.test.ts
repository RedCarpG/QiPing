import { describe, expect, it } from "vitest";
import { PLUGIN_MOMENTS } from "cirra-plugins-kit/api";
import { COMEBACK, KEY, deskLine, emptyAftermath, parseAftermath, type LastGame } from "../src/aftermath.js";
import { CLOSE, FINALE, FINALES, MIN_TURN, NEW_MOMENTS, STUNNED_LOW, endLine, finaleOf, hasNewMoments, momentFor, range } from "../src/finale.js";
import { LINES } from "../src/lines.js";
import { talkHost } from "../src/talk-host.js";
import type { CirraHost, PluginReaction } from "cirra-plugins-kit/api";

/** 前 4 手是 0，后面照给的（主人看）。 */
const scores = (...tail: number[]) => [0, 0, 0, 0, ...tail];
const face = (o: Parameters<typeof finaleOf>[0]) => FINALE[finaleOf(o)];

describe("一局下完：结果 → 表情 + 时刻（finale.ts 的表）", () => {
  it("她赢了 → happy + cheer", () => {
    expect(finaleOf({ result: "her", resigned: false, scores: scores(-10, -40, -100) })).toBe("she-won");
    expect(face({ result: "her", resigned: false })).toEqual({ emotion: "happy", moment: "cheer" });
  });

  it("险胜：她一度 ≤ −30（主人看 ≥ 30）→ relieved；前 4 手的起伏不算；围棋数子只赢 ≤ 3 目也算", () => {
    expect(finaleOf({ result: "her", resigned: false, scores: scores(10, CLOSE, -20, -100) })).toBe("she-won-close");
    expect(finaleOf({ result: "her", resigned: false, scores: scores(10, CLOSE - 1, -100) })).toBe("she-won");
    expect(finaleOf({ result: "her", resigned: false, scores: [0, 80, 0, 0, -10, -100] })).toBe("she-won");
    expect(finaleOf({ result: "her", resigned: false, margin: 3 })).toBe("she-won-close");
    expect(finaleOf({ result: "her", resigned: false, margin: -2.5 })).toBe("she-won-close");
    expect(finaleOf({ result: "her", resigned: false, margin: 3.5 })).toBe("she-won");
    expect(face({ result: "her", resigned: false, margin: 1 })).toEqual({ emotion: "happy", moment: "relieved" });
  });

  it("你赢了 → sad + pout", () => {
    expect(finaleOf({ result: "you", resigned: false, scores: scores(10, -40, 100) })).toBe("you-won");
    expect(face({ result: "you", resigned: false })).toEqual({ emotion: "sad", moment: "pout" });
  });

  it("你赢了全力以赴的她 → surprised + stunned", () => {
    expect(finaleOf({ result: "you", resigned: false, hard: true })).toBe("you-won-stunned");
    expect(face({ result: "you", resigned: false, hard: true })).toEqual({ emotion: "surprised", moment: "stunned" });
  });

  it("翻盘：你赢的局里你到过 ≤ −60 → stunned（−59 不算）", () => {
    expect(finaleOf({ result: "you", resigned: false, scores: scores(-30, -STUNNED_LOW, 20, 100) })).toBe("you-won-stunned");
    expect(finaleOf({ result: "you", resigned: false, scores: scores(-30, -STUNNED_LOW + 1, 100) })).toBe("you-won");
  });

  it("出师、启蒙结业 → happy + applaud（比输赢要紧）", () => {
    expect(finaleOf({ result: "her", resigned: false, graduated: true })).toBe("graduate");
    expect(finaleOf({ result: "you", resigned: false, hard: true, graduated: true })).toBe("graduate");
    expect(finaleOf({ result: "her", resigned: true, primer: true })).toBe("primer");
    expect(face({ result: "you", resigned: false, graduated: true })).toEqual({ emotion: "happy", moment: "applaud" });
    expect(face({ result: "draw", resigned: false, primer: true })).toEqual({ emotion: "happy", moment: "applaud" });
  });

  it("认输、和棋照旧：你认输 annoyed，她认输 dizzy，和棋没有时刻", () => {
    expect(finaleOf({ result: "her", resigned: true, scores: scores(50, -100) })).toBe("resign");
    expect(face({ result: "her", resigned: true })).toEqual({ emotion: "neutral", moment: "annoyed" });
    expect(finaleOf({ result: "you", resigned: false, herResigned: true, hard: true })).toBe("her-resign");
    expect(face({ result: "you", resigned: false, herResigned: true })).toEqual({ emotion: "sad", moment: "dizzy" });
    expect(face({ result: "draw", resigned: false, scores: scores(90, -90) })).toEqual({ emotion: "neutral" });
  });

  it("表里每一行都在；用到的时刻主线都认；门槛和 aftermath.ts 的一样", () => {
    expect(Object.keys(FINALE).sort()).toEqual([...FINALES].sort());
    for (const f of Object.values(FINALE)) if (f.moment) expect(PLUGIN_MOMENTS).toContain(f.moment);
    expect(MIN_TURN).toBe(KEY.minTurn);
    expect(STUNNED_LOW).toBe(COMEBACK);
    expect(range([5, 5, 5, 5])).toBeNull();
    expect(range(scores(3, null as never, -7))).toEqual({ high: 3, low: -7 });
  });

  it("终局台词：险胜、翻盘换那两句；全力以赴、别的照旧", () => {
    expect(endLine("she-won", "she-won-close")).toBe("she-won-close");
    expect(endLine("xq-she-won", "she-won-close")).toBe("she-won-close");
    expect(endLine("go-you-won", "you-won-stunned")).toBe("you-won-comeback");
    expect(endLine("you-won-hard", "you-won-stunned")).toBe("you-won-hard");
    expect(endLine("xq-you-won-hard", "you-won-stunned")).toBe("xq-you-won-hard");
    expect(endLine("resign", "resign")).toBe("resign");
    expect(endLine("she-won", "graduate")).toBe("she-won");
  });

  it("台词的 moment 照这张表", () => {
    const m = (id: string) => LINES.find((l) => l.id === id)?.moment;
    for (const id of ["she-won", "go-she-won", "xq-she-won", "after-she-won", "after-she-won-key"]) expect(m(id), id).toBe("cheer");
    for (const id of ["you-won", "go-you-won", "xq-you-won", "after-you-won", "after-you-won-key"]) expect(m(id), id).toBe("pout");
    for (const id of ["you-won-hard", "xq-you-won-hard", "you-won-comeback"]) expect(m(id), id).toBe("stunned");
    expect(m("she-won-close")).toBe("relieved");
    for (const id of ["guide-graduate", "primer-done"]) expect(m(id), id).toBe("applaud");
    expect(m("resign")).toBe("annoyed");
    expect(m("go-her-resign")).toBe("dizzy");
    expect(m("draw")).toBeUndefined();
  });
});

describe("旧主线（< 1.32）退回 greet / dizzy / annoyed", () => {
  it("momentFor：按 cirra.api 换", () => {
    expect(hasNewMoments("1.32")).toBe(true);
    expect(hasNewMoments("1.31")).toBe(false); // 1.31 是天气，还不认这五个
    expect(hasNewMoments("1.40")).toBe(true);
    expect(hasNewMoments("1.30")).toBe(false);
    expect(hasNewMoments(undefined)).toBe(false);
    expect(hasNewMoments("坏的")).toBe(false);
    for (const m of NEW_MOMENTS) expect(momentFor(m, "1.32")).toBe(m);
    expect(NEW_MOMENTS.map((m) => momentFor(m, "1.31"))).toEqual(["greet", "annoyed", "greet", "dizzy", "greet"]);
    expect(momentFor("annoyed", "1.20")).toBe("annoyed");
    expect(momentFor(undefined, "1.20")).toBeUndefined();
  });

  it("talkHost 的 react：旧主线收到的是退回的时刻，新主线照原样", () => {
    const run = (api: string) => {
      const got: PluginReaction[] = [];
      const host = { api, games: {}, pet: { react: (r: PluginReaction) => (got.push(r), { said: r.say ?? null, via: "say", shown: true, spoken: false }) } } as unknown as CirraHost;
      const t = talkHost(host);
      t.react({ say: "好险", emotion: "happy", moment: "relieved" });
      t.react({ moment: "stunned" });
      t.react({ say: "嗯", emotion: "neutral" });
      return got;
    };
    expect(run("1.32").map((r) => r.moment)).toEqual(["relieved", "stunned", undefined]);
    const old = run("1.31");
    expect(old.map((r) => r.moment)).toEqual(["greet", "dizzy", undefined]);
    expect(old[0]).toMatchObject({ say: "好险", emotion: "happy" });
    expect("moment" in old[2]!).toBe(false);
  });
});

describe("回到桌面那句（after-*）照表带时刻", () => {
  const last = (o: Partial<LastGame> = {}): LastGame => ({ game: "xiangqi", mode: "play", result: "you", at: 1, comeback: true, resigned: false, moves: 50, key: null, ...o });
  it("记着 finale 的照它；旧文件没有的不带 face（用台词自己的）", () => {
    expect(deskLine(last({ finale: "you-won-stunned" }))).toEqual({ kind: "after-you-won", values: { game: "象棋" }, face: { emotion: "surprised", moment: "stunned" } });
    expect(deskLine(last({ result: "her", finale: "she-won-close", key: { turn: 9, kind: "blunder", unit: "步" } })).face).toEqual({ emotion: "happy", moment: "relieved" });
    expect(deskLine(last()).face).toBeUndefined();
  });
  it("aftermath.json 存下、读回 finale；不认识的丢掉", () => {
    const d = emptyAftermath();
    d.last = last({ finale: "graduate" });
    expect(parseAftermath(JSON.parse(JSON.stringify(d))).last?.finale).toBe("graduate");
    d.last = { ...last(), finale: "nope" as never };
    expect(parseAftermath(JSON.parse(JSON.stringify(d))).last).not.toHaveProperty("finale");
  });
});
