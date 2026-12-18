// 象棋 X2 插件这一半：给模型的文字（§3.3 的格式）、关键时刻表（§3.1）按造好的一步查。
import { describe, expect, it } from "vitest";
import type { XqPly } from "../web/xiangqi-analysis.js";
import { parseChinese } from "../web/xiangqi-notation.js";
import { BLACK, Game, RED, START_FEN, parseIccs } from "../web/xiangqi-rules.js";
import { XQ_MOMENT, freshXqMoments, judgeXq, netCapture, type XqMoveFacts } from "../src/xiangqi-moments.js";
import { boardText, materialText, pieceList, xqAskText, xqContextLine, xqMomentText, xqRound, xqStateText, type XqView } from "../src/xiangqi-talk-text.js";

const DESIGN = "炮二平五 马8进7 马二进三 车9平8 车一平二 马2进3 兵七进一 卒7进1 车二进六 炮8平9 车二平三 炮9退1 马八进七 士4进5 车九进一 炮9平7 车三平四 马7进8 车九平六 马8进7";

function line(text: string) {
  const g = new Game();
  const texts: string[] = [];
  for (const w of text.split(" ")) {
    g.play(parseChinese(g.pos, w));
    texts.push(w);
  }
  return { g, texts };
}

const ply = (o: Partial<XqPly>): XqPly => ({
  turn: 1,
  move: 0,
  by: "you",
  before: 0,
  score: 0,
  loss: 0,
  grade: "ok",
  why: "",
  best: [],
  next: [],
  labels: ["quiet"],
  captured: 0,
  targets: [],
  shape: null,
  mate: 0,
  mateBefore: 0,
  hang: 0,
  net: 0,
  sac: false,
  over: false,
  threats: [],
  depth: 7,
  ...o,
});
const facts = (o: Partial<XqMoveFacts> = {}): XqMoveFacts => ({ caps: [], book: false, round: 12, majors: 12, ...o });

describe("给模型的文字（§3.3）", () => {
  it("字母格：红大写黑小写、横线 9–0、河一行；子力表带纵线", () => {
    const g = new Game();
    const t = boardText(g.pos).split("\n");
    expect(t[0]).toBe("   a b c d e f g h i");
    expect(t[1]).toBe(" 9 r n b a k a b n r");
    expect(t[6]).toBe("   ~~~ 楚河 汉界 ~~~");
    expect(t[11]).toBe(" 0 R N B A K A B N R");
    expect(pieceList(g.pos, RED)).toBe("帅 e0；仕 d0 f0；相 c0 g0；车 a0（九路）、i0（一路）；马 b0（八路）、h0（二路）；炮 b2（八路）、h2（二路）；兵 a3 c3 e3 g3 i3");
    expect(pieceList(g.pos, BLACK)).toContain("车 a9（1 路）、i9（9 路）");
    expect(materialText(g.pos, RED)).toBe("子力相同");
  });

  it("§3.3 那一局：开局名、记谱、最后一步吃了谁、子力差、轮到主人；分析没到时写「还在算」", () => {
    const { g, texts } = line(DESIGN);
    const v: XqView = { mode: "play", level: "normal", you: RED, startFen: START_FEN, moves: g.moves, texts, plies: [], handicap: "none", giver: "her" };
    const s = xqStateText(v);
    expect(s).toContain("棋枰 · 象棋 · 对弈（认真下） · 主人执红（大写），她执黑（小写） · 第 20 步刚下完（第 10 回合），轮到主人");
    expect(s).toContain("开局：中炮过河车对屏风马平炮兑车");
    expect(s).toContain("记谱：1. 炮二平五 马8进7");
    expect(s).toContain("最后一步：她 马8进7（h5→g3），吃了主人的三路兵（g3）");
    expect(s).toContain("子力：主人少一个兵");
    expect(s).toContain("（这一步的分析还在算：别评价谁好谁坏）");
    expect(s).toContain("马 g3（7 路，过河）、c7（3 路）");
    expect(xqRound(v, 20)).toBe(10);
    expect(xqContextLine(v)).toBe("在和主人下象棋（对弈·认真下），第 10 回合，轮到主人，主人少一个兵");
  });

  it("有了分析：形势、威胁、主人上一步、她这一步；对弈里不给推荐，指导里给", () => {
    const { g, texts } = line(DESIGN);
    const mine = ply({ turn: 19, move: g.moves[18], by: "you", before: 8, score: 2, loss: 180, grade: "slack", best: [{ move: parseIccs("g3g4"), labels: ["quiet"] }] });
    const hers = ply({
      turn: 20,
      move: g.moves[19],
      by: "her",
      before: 2,
      score: -34,
      labels: ["capture", "cross"],
      captured: 7,
      threats: [{ kind: "chase", by: "her", at: [parseIccs("e2e2") & 127] }],
      next: [{ move: parseIccs("e2e6"), labels: ["capture", "check"] }],
    });
    const plies: XqPly[] = [];
    plies[18] = mine;
    plies[19] = hers;
    const v: XqView = { mode: "play", level: "normal", you: RED, startFen: START_FEN, moves: g.moves, texts, plies, handicap: "none", giver: "her" };
    const s = xqStateText(v);
    expect(s).toContain("形势（主人这边看，−100 到 100）：第 20 步前 +2，现在 −34（她好）");
    expect(s).toContain("- 主人的五路炮（e2）被她捉着");
    expect(s).toContain("主人上一步（第 19 步 车九平六）：调整；损失 180 分 → 亏了（第 1 推荐是 兵三进一）");
    expect(s).toContain("她这一步（第 20 步 马8进7）：吃兵、过河");
    expect(s).not.toContain("推荐（轮到主人）");
    const guide = xqStateText({ ...v, mode: "guide" }, { recommend: true });
    expect(guide).toContain("推荐（轮到主人）：炮五进四（吃卒、将军）");
  });

  it("关键时刻的话：对弈里大错不教怎么走，指导里点一下推荐；问「我下哪」对弈里不给", () => {
    const { g, texts } = line(DESIGN);
    const p = ply({ turn: 19, move: g.moves[18], loss: 300, grade: "blunder", why: "loss", best: [{ move: parseIccs("g3g4"), labels: ["quiet"] }] });
    const plies: XqPly[] = [];
    plies[18] = p;
    const v: XqView = { mode: "play", level: "normal", you: RED, startFen: START_FEN, moves: g.moves.slice(0, 19), texts: texts.slice(0, 19), plies, handicap: "none", giver: "her" };
    const play = xqMomentText({ id: "you-blunder", weight: "must" }, v, p);
    expect(play.event).toBe("主人第 19 步 车九平六 大错：损失 300 分。");
    expect(play.style).toContain("对弈里别告诉他该怎么走");
    const guide = xqMomentText({ id: "you-blunder", weight: "must" }, { ...v, mode: "guide" }, p);
    expect(guide.event).toContain("（第 1 推荐是 兵三进一）");
    expect(xqAskText(undefined, "我该走哪", v).event).toContain("对弈里不给提示");
    expect(xqAskText("this-move", "", v).event).toContain("损失 300 分 → 大错");
  });
});

describe("关键时刻（§3.1）", () => {
  it("你大错 must；紧跟着的 must 降成 normal；她有杀只说第一次", () => {
    const st = freshXqMoments();
    const plies: XqPly[] = [];
    const a = ply({ turn: 21, grade: "blunder", why: "loss", loss: 400 });
    plies[20] = a;
    expect(judgeXq(a, plies, facts(), st)).toEqual({ id: "you-blunder", weight: "must", line: "you-blunder" });
    const b = ply({ turn: 22, by: "her", mate: -5, score: -100 });
    plies[21] = b;
    // 上一句 must 还没说完：降成 normal
    expect(judgeXq(b, plies, facts(), st)).toMatchObject({ id: "her-mate", weight: "normal", values: { steps: 5 } });
    const c = ply({ turn: 24, by: "her", mate: -3, score: -100 });
    plies[23] = c;
    expect(judgeXq(c, plies, facts(), st)?.id).not.toBe("her-mate");
  });

  it("吃大子看一来一回：兑子不算，吃车 must；兑车另一条", () => {
    const caps = [
      { role: 0, worth: 0, by: "you" as const },
      { role: 5, worth: 900, by: "her" as const },
      { role: 4, worth: 400, by: "you" as const },
    ];
    expect(netCapture(caps, 3)).toEqual({ net: -500, roles: [5, 4] });
    const st = freshXqMoments();
    const p = ply({ turn: 3, by: "you" });
    expect(judgeXq(p, [, , p], facts({ caps }), st)).toMatchObject({ id: "capture-her", weight: "must", values: { what: "车" } });
    const trade = [
      { role: 5, worth: 900, by: "you" as const },
      { role: 5, worth: 900, by: "her" as const },
    ];
    expect(judgeXq(ply({ turn: 2, by: "her" }), [], facts({ caps: trade }), freshXqMoments())?.id).toBe("trade");
  });

  // 你下一步有杀时，她也会说「小心，下一步有杀」
  it("叫杀：她叫的说「小心」那套，你叫的换她被逼着应的那套；两边各说一次", () => {
    const st = freshXqMoments();
    const you = ply({ turn: 21, by: "you", labels: ["threat"] });
    expect(judgeXq(you, [], facts(), st)).toMatchObject({ id: "threat", line: "xq-threat-you" });
    expect(judgeXq({ ...you, turn: 23 }, [], facts(), st)?.id).not.toBe("threat");
    const her = ply({ turn: 24, by: "her", labels: ["threat"] });
    expect(judgeXq(her, [], facts(), st)).toMatchObject({ id: "threat", line: "xq-threat" });
    expect(judgeXq({ ...her, turn: 26 }, [], facts(), st)?.id).not.toBe("threat");
  });

  it("开局库、前 5 回合不算好棋、突变；好棋要是最好的一手；进入残局一局一次", () => {
    const good = ply({ turn: 30, by: "you", move: 5, best: [{ move: 5, labels: ["chase"] }], loss: 0, before: 0, score: 20 });
    expect(judgeXq(good, [], facts({ round: 4 }), freshXqMoments())).toBeNull();
    expect(judgeXq(good, [], facts({ book: true }), freshXqMoments())).toBeNull();
    expect(judgeXq(good, [], facts(), freshXqMoments())).toMatchObject({ id: "you-good", weight: "normal", line: "good" });
    expect(judgeXq({ ...good, best: [{ move: 6, labels: [] }] }, [], facts(), freshXqMoments())).toBeNull();
    const st = freshXqMoments();
    expect(judgeXq(ply({ turn: 60, by: "her" }), [], facts({ majors: XQ_MOMENT.endgame }), st)?.id).toBe("endgame");
    expect(judgeXq(ply({ turn: 62, by: "her" }), [], facts({ majors: 4 }), st)).toBeNull();
  });

  it("指导局里用了提示：好棋换成老师的口气，突变、你吃大子不说；自己走的好棋照旧", () => {
    const good = ply({ turn: 30, by: "you", move: 5, best: [{ move: 5, labels: ["chase"] }], loss: 0, before: 0, score: 20 });
    expect(judgeXq(good, [], facts({ guide: true, aided: true }), freshXqMoments())).toMatchObject({ id: "you-followed", weight: "normal", line: "xq-followed" });
    expect(judgeXq(good, [], facts({ guide: true, aided: false }), freshXqMoments())?.id).toBe("you-good");
    const plies: XqPly[] = [];
    plies[27] = ply({ turn: 28, by: "her", score: -10 });
    const p = ply({ turn: 30, by: "her", score: 15 });
    plies[29] = p;
    expect(judgeXq(p, plies, facts({ guide: true, aided: true }), freshXqMoments())).toBeNull();
    const { g, texts } = line(DESIGN);
    const help: string[][] = [];
    help[18] = ["hint", "followed"];
    const v: XqView = { mode: "guide", level: "easy", you: RED, startFen: START_FEN, moves: g.moves.slice(0, 19), texts: texts.slice(0, 19), plies: [], handicap: "none", giver: "her", help };
    const pl = ply({ turn: 19, move: g.moves[18], before: 0, score: 20 });
    v.plies[18] = pl;
    expect(xqStateText(v)).toContain("这是指点局，主人第 19 步用了提示：要了提示、走的就是她标出来的推荐（靠这些拿到的好处是正常的，别当惊喜）");
    const t = xqMomentText({ id: "you-followed", weight: "normal" }, v, pl);
    expect(t.event).toContain("这是指点局，主人第 19 步用了提示");
    expect(t.style).toContain("老师的口气");
  });

  it("突变：一个来回局势分变了 ≥ 20；空头炮：对方没解掉才说", () => {
    const plies: XqPly[] = [];
    plies[27] = ply({ turn: 28, by: "her", score: 10 });
    const p = ply({ turn: 30, by: "her", score: -12 });
    plies[29] = p;
    expect(judgeXq(p, plies, facts(), freshXqMoments())?.id).toBe("swing");
    const cannon = { kind: "emptyCannon" as const, by: "her" as const, at: [4, 85] };
    const q: XqPly[] = [];
    q[39] = ply({ turn: 40, by: "you" });
    q[40] = ply({ turn: 41, by: "her", threats: [cannon] });
    const reply = ply({ turn: 42, by: "you", threats: [cannon] });
    q[41] = reply;
    expect(judgeXq(reply, q, facts(), freshXqMoments())?.id).toBe("empty-cannon");
  });
});
