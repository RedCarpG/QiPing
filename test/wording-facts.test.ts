// 她说的话和事实对得上（docs/wording-audit.md 的事实错误、bug 那几条）：让没让、局势和好坏不报分、旧事和评语用「我」、
// 谁走的那一步就用谁那一池、全力以赴不当翻盘、指点局的让子、游历里不写死秒数和次数。
import { describe, expect, it } from "vitest";
import { askText } from "../src/ask-text.js";
import { endLine } from "../src/finale.js";
import { spokenDate, spokenText, type LedgerItem } from "../src/ledger.js";
import { LINES } from "../src/lines.js";
import { endKind, type GameEnd } from "../src/stats.js";
import { GRADE_SAID, leaningSaid, lettingTalk, type Level } from "../src/talk-text.js";
import { momentLine } from "../src/xiangqi-moments.js";
import { xqLeaningSaid } from "../src/xiangqi-talk-text.js";

const line = (id: string) => LINES.find((l) => l.id === id)!;
const SCORES = [-120, -100, -70, -40, -10, 0, 10, 30, 70, 100, 120];

describe("「你是不是让我了」按难度分三种", () => {
  const levels: Level[] = ["easy", "normal", "hard", "adaptive"];
  it("手下留情认让了；认真、全力以赴说没让；棋逢对手说照你的水平、没放水", () => {
    expect(lettingTalk("easy", null)).toMatchObject({ plain: expect.stringContaining("让着你") });
    expect(lettingTalk("easy", null).event).toContain("确实让着");
    expect(lettingTalk("easy", null).style).toContain("承认");
    for (const lv of ["normal", "hard"] as const) {
      expect(lettingTalk(lv, null).plain).toMatch(/^没让/);
      expect(lettingTalk(lv, null).event).toContain("没有让");
    }
    const a = lettingTalk("adaptive", "这盘她按主人最近的水平下（棋逢对手），一局里不变，没有故意让。");
    expect(a.plain).toContain("没放水");
    expect(a.plain).not.toMatch(/让你|难度|档/);
    expect(a.style).toContain("别报任何数");
  });

  it("口气里不放示例句（以前的示例和「手下留情」的事实相反）；叫不了模型时那句放得进 20 字", () => {
    for (const lv of levels) {
      const t = lettingTalk(lv, null);
      expect(t.style).not.toContain("我要是让你");
      expect([...t.plain].length).toBeLessThanOrEqual(20);
    }
  });

  it("五子棋问到的走这一套", () => {
    const view = { mode: "play" as const, level: "easy" as const, you: "black" as const, moves: [], plies: [] };
    expect(askText(undefined, "你是不是让我了", view).plain).toBe(lettingTalk("easy", null).plain);
    expect(askText(undefined, "你是不是让我了", { ...view, level: "hard" }).plain).toBe(lettingTalk("hard", null).plain);
  });
});

describe("叫不了模型时说给你听的：第一人称、不报分", () => {
  it("局势（五子棋、象棋）", () => {
    for (const s of SCORES)
      for (const t of [leaningSaid(s), xqLeaningSaid(s)]) {
        expect(t).not.toMatch(/\d|主人|她|局势/);
        expect([...t].length).toBeLessThanOrEqual(20);
      }
    expect(leaningSaid(70)).toBe("你占大优");
    expect(xqLeaningSaid(-30)).toBe("我占优");
  });

  it("这一手怎么样", () => {
    for (const t of Object.values(GRADE_SAID)) expect(t).not.toMatch(/\d|分/);
  });
});

describe("旧事、评语：她自己说出口的短话", () => {
  const item = (key: string, text: string, kind: LedgerItem["kind"] = "shi"): LedgerItem => ({ id: "x", at: Date.UTC(2026, 10, 15, 4), game: "gomoku", kind, key, text, told: 0 });
  const keys: [string, string, LedgerItem["kind"]?][] = [
    ["guide-fixed", "她拦下你一步坏棋，你改对了"],
    ["streak-her-5", "她连赢了你 5 盘", "qu"],
    ["streak-you-3", "你连赢了她 3 盘", "chou"],
    ["comeback", "第 31 手翻盘，她到现在不服", "chou"],
    ["primer-hard-gomoku", "第三课 活三有一道她摆了一遍你才会，后来自己做对了"],
    ["wager-grip", "她赌输了，你攥着她一个把柄", "chou"],
    ["wager-grip", "你赌输了，她攥着你一个把柄", "qu"],
    ["pin-4", "她给你定了「若愚」"],
    ["something-new", "她记下的一件新事"],
  ];
  it("不自称「她」、不报数、不超过 16 个字", () => {
    for (const [key, text, kind] of keys) {
      const t = spokenText(item(key, text, kind));
      expect(t).not.toContain("她");
      expect(t).not.toMatch(/\d/);
      expect([...t].length).toBeLessThanOrEqual(16);
    }
    expect(spokenText(item("guide-fixed", "她拦下你一步坏棋，你改对了"))).toBe("我拦过你一手，你改对了");
    expect(spokenText(item("wager-grip", "你赌输了，她攥着你一个把柄", "qu"))).toBe("你赌输了，把柄在我手里");
  });

  it("日子念成「十一月十五」，不是「11-15」", () => {
    expect(spokenDate(new Date(2026, 10, 15).getTime())).toBe("十一月十五");
    expect(spokenDate(new Date(2026, 0, 1).getTime())).toBe("一月一");
    expect(spokenDate(new Date(2026, 2, 21).getTime())).toBe("三月二十一");
  });

  it("评语那句不说「改改」（挑的不一定是毛病）", () => {
    for (const s of line("bond-critique").defaults) expect(s).not.toContain("改改");
  });
});

describe("谁走的那一步用谁那一池", () => {
  it("象棋抽将、弃子、叫杀", () => {
    expect(momentLine("discover", "her")).toBe("xq-discover");
    expect(momentLine("discover", "you")).toBe("xq-discover-you");
    expect(momentLine("sacrifice", "you")).toBe("xq-sacrifice");
    expect(momentLine("sacrifice", "her")).toBe("xq-sacrifice-her");
    expect(momentLine("threat", "you")).toBe("xq-threat-you");
    expect(momentLine("threat", "her")).toBe("xq-threat");
    expect(line("xq-discover-you").defaults.join("")).not.toContain("收了");
  });
});

describe("围棋赢了全力以赴的她：不当翻盘说", () => {
  const go = (o: Partial<GameEnd>) => ({ type: "game-end", game: "go", mode: "play", level: "hard", result: "you", moves: 120, resigned: false, ...o }) as GameEnd;
  it("全力以赴赢了走自己那一池，表情是「没想到」也不换成翻盘", () => {
    expect(endKind(go({}))).toBe("go-you-won-hard");
    expect(endLine(endKind(go({})), "you-won-stunned")).toBe("go-you-won-hard");
    expect(line("go-you-won-hard").defaults.join("")).not.toContain("翻");
  });
  it("别的难度真翻盘照旧说翻盘", () => {
    expect(endLine(endKind(go({ level: "normal" })), "you-won-stunned")).toBe("you-won-comeback");
    expect(endKind(go({ mode: "guide" }))).toBe("go-you-won");
  });
});

describe("台词里不写死数字和次数", () => {
  it("围棋指点局：不让子时那池不提子数；让子分谁让谁", () => {
    expect(line("go-guide-open").vars).toEqual([]);
    expect(line("go-guide-open").defaults.join("")).not.toMatch(/\{stones\}|让你/);
    expect(line("go-guide-open-give").defaults.join("")).toContain("{stones}");
    expect(line("go-guide-open-take").defaults.join("")).toMatch(/让我/);
  });
  it("游历：急性子不报秒数，没过不说还剩几次", () => {
    for (const id of ["journey-boss-hasty", "journey-hurry", "journey-fail"]) expect(line(id).defaults.join("")).not.toMatch(/[一二三四五六七八九十\d]+秒|还有一次/);
  });
  it("复盘里接着下的台词不再叫「换一手」", () => {
    for (const id of ["try-open", "xq-try-open"]) {
      expect(line(id).label).not.toMatch(/换一[手步]/);
      expect(line(id).defaults.join("")).not.toMatch(/换一[手步]/);
    }
  });
});
