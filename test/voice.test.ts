// 她的口气（src/voice.ts）和台词分档、不连着重复（src/lines.ts）：「侠气」口吻 + 按棋缘渐变。
import { describe, expect, it } from "vitest";
import { LINES, pickLine, tierLine } from "../src/lines.js";
import { KEY_STYLE_PLAY } from "../src/aftermath.js";
import { NAME_STYLE } from "../src/openings-name.js";
import { pinTalk } from "../src/pin.js";
import { ADAPT_STYLE } from "../src/talk-text.js";
import { LONG, PLAY_CHARS, PLAY_STYLE, VOICE_CHARS, extra, fitStyle, playTalk, voiceStyle, withVoice } from "../src/voice.js";

const len = (s: string) => [...s].length;

describe("台词按棋缘分档", () => {
  it("分了档的：初识用基础那种，熟识、棋友 -1，老对手、知己 -2；没分档的回原来的", () => {
    expect(tierLine("xq-check", 0)).toBe("xq-check");
    expect(tierLine("xq-check", 1)).toBe("xq-check-1");
    expect(tierLine("xq-check", 2)).toBe("xq-check-2");
    expect(tierLine("xq-check", 9)).toBe("xq-check-2");
    expect(tierLine("draw", 2)).toBe("draw");
  });

  it("分档的三种变量一样（主线按同一份值填）", () => {
    const by = new Map(LINES.map((l) => [l.id, l]));
    for (const l of LINES) {
      const m = /^(.*)-([12])$/.exec(l.id);
      const base = m && by.get(m[1]);
      if (base && l.label.startsWith(base.label.replace(/ · 初识$/, ""))) expect(l.vars).toEqual(base.vars);
    }
  });

  it("将军（她将你）短：每句不超过 10 个字", () => {
    for (const id of ["xq-check", "xq-check-1", "xq-check-2"]) for (const s of LINES.find((l) => l.id === id)!.defaults) expect(len(s)).toBeLessThanOrEqual(10);
  });
});

describe("不连着说同一句", () => {
  it("同一个随机数连着挑两次，第二次换一句", () => {
    const a = pickLine("xq-check-1", {}, () => 0)!.say;
    const b = pickLine("xq-check-1", {}, () => 0)!.say;
    expect(a).not.toBe(b);
  });
  it("只有一句的照样说那一句", () => {
    expect(pickLine("ask-slow", {}, () => 0)!.say).toBe(pickLine("ask-slow", {}, () => 0)!.say);
  });
});

describe("给模型的口气", () => {
  it("开局、关键时刻：「一两句」收成「一句」，字数压到 28 / 32；口气接在后面", () => {
    const o = withVoice({ kind: "opening", turn: 0, state: "", event: "", style: "一两句开局斗嘴。", maxChars: 60 }, 0);
    expect(o.style).toMatch(/^一句开局斗嘴。口气：江湖棋手/);
    expect(o.maxChars).toBe(VOICE_CHARS.opening);
    const m = withVoice({ kind: "moment", weight: "must", turn: 9, state: "", event: "", style: "一两句。", maxChars: 30 }, 0);
    expect(m.maxChars).toBe(30);
    expect(withVoice({ kind: "moment", weight: "normal", turn: 9, state: "", event: "" }, 0).maxChars).toBe(VOICE_CHARS.moment);
  });

  it("复盘、你问的不缩字数、不改「一两句」", () => {
    const r = withVoice({ kind: "review", turn: 3, state: "", event: "", style: "一两句总评。", maxChars: 120 }, 4);
    expect(r.maxChars).toBe(120);
    expect(r.style.startsWith("一两句总评。")).toBe(true);
  });

  it("按棋缘换口气、换退回的台词档", () => {
    expect(voiceStyle("moment", 0)).toContain("刚认识");
    expect(voiceStyle("moment", 2)).toContain("熟了");
    expect(voiceStyle("moment", 4)).toContain("战书");
    const r = withVoice({ kind: "moment", weight: "must", turn: 9, state: "", event: "", fallback: { kind: "you-blunder" } }, 3);
    expect(r.fallback).toEqual({ kind: "you-blunder-2" });
  });

  it("合起来不超过 200 字：先缩口气，情境那段尽量不截", () => {
    const long = "情".repeat(120);
    const r = withVoice({ kind: "moment", weight: "must", turn: 9, state: "", event: "", style: long }, 0);
    expect(len(r.style!)).toBeLessThanOrEqual(200);
    expect(r.style!.startsWith(long)).toBe(true);
    expect(r.style).toContain("口气：");
    // 放不下的整条丢掉，不从中间切
    const huge = withVoice({ kind: "moment", weight: "must", turn: 9, state: "", event: "", style: `一句。${"情".repeat(400)}。` }, 0);
    expect(len(huge.style!)).toBeLessThanOrEqual(200);
    expect(huge.style).toMatch(/^一句。口气：/);
  });
});

describe("情境那段整条拼（fitStyle）", () => {
  const taboo = "别报分数，别说「难度」「档」「水平分」。";
  it("超长时禁忌一直在，先丢后面的整条，不留半句", () => {
    const style = `一两句。${"甲".repeat(60)}；${"乙".repeat(60)}。${taboo}`;
    const out = fitStyle(style, 100);
    expect(out).toContain(taboo);
    expect(out).toContain("一两句。");
    expect(out).not.toContain("乙");
    expect(len(out)).toBeLessThanOrEqual(100);
    expect(out.endsWith(taboo)).toBe(true);
  });

  it("夹在逗号后面的禁忌也算（引诗那条）", () => {
    const out = fitStyle(`${"甲".repeat(80)}。引就照原句，别念诗人和诗题。`, 30);
    expect(out).toBe("引就照原句，别念诗人和诗题。");
  });

  it("附加的事一次只带一件：定品 > 赌注 > 起名 > 关键一手；丢掉的那件里起头的禁忌照样留", () => {
    const style = `一两句。${extra("key", "再点一下关键一手。别报分数。")}${extra("name", "给这路开局起个名字；")}${extra("pin", "两句：先报品名「若愚」。")}`;
    const out = fitStyle(style, 200);
    expect(out).toContain("品名");
    expect(out).not.toContain("起个名字");
    expect(out).not.toContain("关键一手");
    expect(out).toContain("别报分数。");
    expect(out).not.toMatch(/[\uE000-\uE002]/);
    // 没有定品：赌注先于起名
    const w = fitStyle(`${extra("name", "起个名字；")}${extra("wager", "提一句赌注；")}`, 200);
    expect(w).toBe("提一句赌注；");
  });

  it("放不下时先丢附加的事，再丢别的", () => {
    const out = fitStyle(`一两句。${"甲".repeat(20)}。${extra("pin", "乙".repeat(40) + "。")}`, 30);
    expect(out).toBe(`一两句。${"甲".repeat(20)}。`);
  });

  it("各种棋最长的终局组合拼出来不超过 200 字，禁忌都在、口气都在", () => {
    const pin = pinTalk({ game: "xiangqi", rank: 4, from: 3 });
    const style = `${extra("wager", "顺带提一句赌注的结果（谁欠谁），一句；")}${NAME_STYLE}${pin.style}一两句。${extra("key", KEY_STYLE_PLAY)}别报记谱。${ADAPT_STYLE}`;
    const r = withVoice(playTalk({ kind: "ending", turn: 30, state: "", event: "", style, maxChars: 80 }), 4);
    expect(len(r.style)).toBeLessThanOrEqual(200);
    for (const t of ["别报记谱。", ADAPT_STYLE, "口气："]) expect(r.style).toContain(t);
    expect(r.style).toContain("品名");
  });
});

describe("对弈里要说长些的不套短反应", () => {
  it("定品、起名、赌注、水平突变：不加 PLAY_STYLE，字数不压", () => {
    for (const style of [pinTalk({ game: "gomoku", rank: 2, from: null }).style, NAME_STYLE, extra("wager", "提一句赌注；"), `${LONG}惊讶一下。`]) {
      const r = playTalk({ kind: "ending", turn: 30, state: "", event: "", style, maxChars: 80 });
      expect(r.maxChars).toBe(80);
      expect(r.style).not.toContain(PLAY_STYLE);
      const m = withVoice({ kind: "moment", weight: "must", turn: 30, state: "", event: "", style, maxChars: 80 }, 0);
      expect(m.maxChars).toBe(80);
    }
  });
  it("只有关键一手的照样压短", () => {
    const r = playTalk({ kind: "ending", turn: 30, state: "", event: "", style: extra("key", KEY_STYLE_PLAY), maxChars: 80 });
    expect(r.maxChars).toBe(PLAY_CHARS.ending);
  });
});

// 对弈里她说话要少：只说一两句短反应，讲道理只在问「为什么」、复盘、指点局里
describe("对弈里只说短反应（playTalk）", () => {
  it("关键时刻、终局：前面加「只说短反应、不讲道理」，字数压到 24 / 40；接上口气以后这句还在最前面", () => {
    const m = playTalk({ kind: "moment", weight: "must", turn: 9, state: "", event: "", style: "一两句。可以得意。", maxChars: 60 });
    expect(m.style).toBe(PLAY_STYLE + "一两句。可以得意。");
    expect(m.maxChars).toBe(PLAY_CHARS.moment);
    const e = playTalk({ kind: "ending", turn: 30, state: "", event: "", style: "一两句。", maxChars: 80 });
    expect(e.maxChars).toBe(PLAY_CHARS.ending);
    expect(PLAY_STYLE).toMatch(/不讲道理/);
    // 情境那段很长、withVoice 要截：截的是情境那段的尾巴，「对弈里只说……」那句不截
    const v = withVoice(playTalk({ kind: "moment", weight: "must", turn: 9, state: "", event: "", style: "情".repeat(300) }), 0);
    expect(v.style.startsWith(PLAY_STYLE)).toBe(true);
    expect(v.maxChars).toBe(PLAY_CHARS.moment);
  });

  it("你问的、复盘、开局原样（问了、复盘时照旧讲为什么）", () => {
    for (const kind of ["asked", "hint", "review", "opening"] as const) {
      const r = { kind, turn: 3, state: "", event: "", style: "说为什么。", maxChars: 100 };
      expect(playTalk(r)).toBe(r);
    }
  });
});
