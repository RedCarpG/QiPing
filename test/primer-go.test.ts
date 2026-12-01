// 围棋启蒙的判题（web/primer-go.js、题库 web/primer-go-bank.js；docs/primer.md §3）：每课每题的正解判对、常见的错解判错（说的理由是规则查的）；
// 死活题照 go-life 的结论；构建时的检查（checkBank）全过。
import { describe, expect, it } from "vitest";
import { FINAL_EXAM, LESSONS, PUZZLES, examOf, lessonPuzzles, puzzleById } from "../web/primer-go-bank.js";
import { Puzzle, answerOf, cell, cellName, checkBank, countFrames, countLabels, demoFrames, demoOf, gameOf, hintOf, isCountChoice, lifeAfter, replay, solutions } from "../web/primer-go.js";
import { solveLife } from "../web/go-life.js";
import { goRightTrace } from "./primer-go-helpers.js";

const byId = (id: string) => puzzleById(id)!;
const pick = (id: string, ...names: string[]) => {
  const z = new Puzzle(byId(id));
  for (const n of names) z.pick(cell(n));
  return z.submit();
};
const play = (id: string, ...names: string[]) => {
  const z = new Puzzle(byId(id));
  let r: ReturnType<Puzzle["move"]> = { ok: true };
  for (const n of names) {
    r = z.move(cell(n));
    if (!r.ok || r.done) break;
  }
  return { r, z };
};

describe("围棋启蒙的题库", () => {
  it("八课、每课第一道试试看、最后一道收题，第八课是那一盘；构建时的检查全过", () => {
    expect(LESSONS.map((l) => l.name).join("")).toBe("气提禁劫眼活数局");
    const { problems, count } = checkBank();
    expect(problems).toEqual([]);
    expect(count).toBe(PUZZLES.length);
    for (const l of LESSONS.slice(0, 7)) {
      const ps = lessonPuzzles(l.id);
      expect(ps[0].role).toBe("try");
      expect(ps.at(-1)!.role).toBe("final");
      expect(ps.length).toBeGreaterThanOrEqual(5);
      expect(examOf(l.id)).not.toBeNull();
    }
    expect(lessonPuzzles("ju").map((p) => p.kind)).toEqual(["game"]);
    expect(FINAL_EXAM.every((id) => puzzleById(id)?.role === "exam")).toBe(true);
  });

  it.each(PUZZLES.filter((p) => p.kind !== "game").map((p) => [p.id]))("%s：正解（演示 / 规则算的答案）判对", (id) => {
    expect(replay(byId(id), goRightTrace(id))).toBe(true);
  });

  it("每道题的题面都在 9 路盘上摆得出来、亮着的那一块里有子或者答案", () => {
    for (const p of PUZZLES.filter((q) => q.kind !== "game")) {
      const g = gameOf(p);
      expect(g.size).toBe(9);
      expect(demoFrames(p).length).toBeGreaterThan(0);
    }
  });
});

describe("数子的演示（第七课 · 数）", () => {
  it("黑一行行数，数到的数和 Game.score 一样；死子先拿掉；最后一句说赢几目、几子", () => {
    for (const id of ["go-shu-1", "go-shu-4", "go-shu-5", "go-shu-x"]) {
      const p = byId(id);
      const fs = countFrames(p);
      const s = gameOf(p).score((p.dead ?? []).map(cell));
      const last = fs.at(-1)!;
      // 最后一帧白数到的最大的数 + 黑数完那一帧最大的数，合起来等于两边的地加子
      const blackDone = fs.find((f) => f.say?.startsWith("黑："))!;
      const nb = Math.max(...blackDone.numbers.map((x) => x.n));
      expect(nb).toBe(s.black);
      expect(last.say).toContain(s.margin > 0 ? "黑胜" : "白胜");
      expect(last.say).toContain("两目算一子");
      if (p.dead?.length) expect(fs[1].say).toContain("先拿掉死子");
    }
  });
  it("数子的题棋盘上一直标着数：死子拿掉，黑、白各从 1 数起，最大的数就是那一方的子加地", () => {
    const p = byId("go-shu-4");
    expect(isCountChoice(p)).toBe(true);
    expect(isCountChoice(byId("go-shu-3"))).toBe(false);
    const { cells, numbers, tint } = countLabels(p);
    const s = gameOf(p).score((p.dead ?? []).map(cell));
    for (const d of p.dead ?? []) expect(cells[cell(d)]).toBe(0);
    const black = numbers.filter((x) => tint[x.s] === 1 || cells[x.s] === 1);
    expect(Math.max(...numbers.filter((x) => s.owner[x.s] === 1).map((x) => x.n))).toBe(s.black);
    expect(black.length).toBeGreaterThan(0);
  });
  it("数子的题，提示第三级是数一遍再指着答案", () => {
    expect(demoOf(byId("go-shu-4"))).toMatchObject({ count: true });
    expect(demoOf(byId("go-qi-1")).count).toBeUndefined();
  });
});

describe("数气的题，第二级提示", () => {
  it("框出这一块，圈出它上下左右挨着的每一点（被占的也圈）", () => {
    expect(hintOf(byId("go-qi-1"), 2).mark!.map(cellName).sort()).toEqual(["D5", "E4", "E6", "F5"]);
    const h = hintOf(byId("go-qi-6"), 2);
    expect(h.area!.map(cellName).sort()).toEqual(["D5", "E4", "E5"]);
    // 白子占着的 D6、F5、E3 也圈（让你看出它们不算）
    expect(h.mark!.map(cellName)).toEqual(expect.arrayContaining(["D6", "F5", "E3"]));
    expect(h.text).toContain("空着的才是气");
  });
});

describe("数气的演示", () => {
  it("每口气连到挨着它的那颗子", () => {
    const last = demoFrames(byId("go-qi-1")).at(-1)!;
    expect(last.links?.map((l) => [cellName(l.from), cellName(l.to)]).sort()).toEqual([["E5", "D5"], ["E5", "E4"], ["E5", "E6"], ["E5", "F5"]].sort());
    const block = demoFrames(byId("go-qi-6")).at(-1)!;
    expect(block.links).toHaveLength(4);
    for (const l of block.links!) expect(["D5", "E5", "E4"]).toContain(cellName(l.from));
  });
  it("不是数气的题不连", () => {
    expect(demoFrames(byId("go-qi-5")).every((f) => !f.links?.length)).toBe(true);
  });
});

describe("错了说为什么（规则查的）", () => {
  it("第一课 · 气：点了斜角 → 斜着的不算；点了白子 → 白子占着的不算；少点了 → 还少几个", () => {
    expect(pick("go-qi-1", "E6", "D5", "F5", "E4", "D6")).toMatchObject({ ok: false, why: expect.stringContaining("斜着的不算气") });
    expect(pick("go-qi-6", "E6", "C5", "D4", "F4", "D6")).toMatchObject({ ok: false, why: expect.stringContaining("白子占着的点不算气") });
    expect(pick("go-qi-1", "E6", "D5")).toMatchObject({ ok: false, why: "还少 2 个点。" });
    expect(pick("go-qi-1", "E6", "D5", "F5", "E4")).toMatchObject({ ok: true });
  });

  it("气变多：挨着它长出去才对；下在别处说「没挨着」", () => {
    expect(solutions(byId("go-qi-5")).map(cellName).sort()).toEqual(["C2", "D3"]);
    expect(play("go-qi-5", "B1").r).toMatchObject({ ok: false, why: expect.stringContaining("没挨着") });
  });

  it("第二课 · 提：没堵到最后一口气说还剩几口；只有那一点能提", () => {
    expect(play("go-ti-1", "E4").r).toMatchObject({ ok: true, done: true });
    expect(play("go-ti-1", "D4").r).toMatchObject({ ok: false });
    expect(solutions(byId("go-ti-2")).map(cellName)).toEqual(["E4"]);
    expect(play("go-ti-6", "D4").r).toMatchObject({ ok: false, why: expect.stringContaining("只提了 1 子") });
  });

  it("逃：下在最后那口气上逃出来；下在别处还是被叫吃", () => {
    expect(play("go-ti-4", "C2").r).toMatchObject({ ok: true, done: true });
    expect(play("go-ti-4", "E1").r).toMatchObject({ ok: false, why: expect.stringContaining("还是只剩一口气") });
  });

  it("征子：她每手往外长，一路叫吃到提掉；叫吃错了一边（让她长出第三口气）判错", () => {
    const { r, z } = play("go-ti-5", "E4", "D2", "B3", "B2", "B1", "E1");
    expect(r).toMatchObject({ ok: true, done: true });
    expect(z.replies.map(cellName)).toEqual(["D3", "C3", "C2", "C1", "D1"]);
    // E4 叫吃、她长到 D3，再从 C3 那边叫吃：她往 D2 一长就三口气
    expect(play("go-ti-5", "E4", "C3").r).toMatchObject({ ok: false, why: expect.stringContaining("跑得掉") });
  });

  it("第三课 · 禁：自杀点不能下（照 ILLEGAL_TEXT），能提子的那一点能下", () => {
    const z = new Puzzle(byId("go-jin-1"));
    expect(z.choose(0)).toMatchObject({ ok: false, why: "这里没气，不能下。" });
    expect(new Puzzle(byId("go-jin-3")).choose(1)).toMatchObject({ ok: false, why: expect.stringContaining("能提掉对方的子") });
    expect((answerOf(byId("go-jin-2")) as number[]).map(cellName).sort()).toEqual(["A9", "E5"]);
    expect(pick("go-jin-x", "A9", "E5")).toMatchObject({ ok: false, why: expect.stringContaining("E5 能下：下下去能提掉对方的子") });
  });

  it("第四课 · 劫：刚被提了不能马上提回（ko）；劫材是叫吃她别处的一块，她应了再提", () => {
    expect(new Puzzle(byId("go-jie-1")).choose(0)).toMatchObject({ ok: false, why: "劫，先找劫材。" });
    const z = new Puzzle(byId("go-jie-3"));
    expect(z.move(cell("E5"))).toMatchObject({ ok: false, illegal: true, key: "ko" });
    expect(play("go-jie-3", "B2").r).toMatchObject({ ok: false, why: expect.stringContaining("没叫吃") });
    const { r, z: y } = play("go-jie-5", "H2", "E5");
    expect(r).toMatchObject({ ok: true, done: true });
    expect(y.replies.map(cellName)).toEqual(["G3"]);
  });

  it("第五课 · 眼：真眼、假眼照 go-life 的 eyeStatus；点了假眼说为什么", () => {
    expect((answerOf(byId("go-yan-2")) as number[]).map(cellName)).toEqual(["A9"]);
    expect(pick("go-yan-2", "A9", "C9")).toMatchObject({ ok: false, why: expect.stringContaining("C9 是假眼") });
    const y3 = new Puzzle(byId("go-yan-3"));
    expect(y3.pick(cell("C7"))).toMatchObject({ ok: false, why: expect.stringContaining("碰不到 C9") });
    expect(new Puzzle(byId("go-yan-4")).choose(0).ok).toBe(false);
    // 做第二只眼：只有 D8（C9 自己填了就一只眼）
    expect(solutions(byId("go-yan-5")).map(cellName)).toEqual(["D8"]);
    expect(play("go-yan-5", "C9").r.ok).toBe(false);
    expect(play("go-yan-6", "A9").r).toMatchObject({ ok: true, done: true });
  });

  it("第六课 · 活：死活题照 go-life 的结论和要点；点错了她说下哪一点就活", () => {
    for (const id of ["go-huo-1", "go-huo-2", "go-huo-3", "go-huo-5", "go-huo-6", "go-huo-x"]) {
      const p = byId(id);
      const g = gameOf(p);
      const r = solveLife(g, {
        region: p.goal!.region!.map(cell),
        target: p.goal!.target!.map(cell),
        defender: p.goal!.defender === "x" ? 1 : 2,
        toPlay: g.turn,
      });
      expect(r.status).toBe(p.goal!.life);
      expect(r.best.map(cellName)).toContain(p.hints[2] && (p.hints[2] as { demo: string[] }).demo[0]);
      expect(lifeAfter(p, g).status).toBe(p.goal!.life);
    }
    // 直三点歪了：她占中间就有两只眼
    expect(play("go-huo-1", "B9").r).toMatchObject({ ok: false, why: "她下 C9，就有两只眼了。" });
    // 直四：白先杀不了（选「能」不对）
    expect(new Puzzle(byId("go-huo-4")).choose(0).ok).toBe(false);
    // 丁四两手：点 C9，她应 B9，再 D9
    const { r, z } = play("go-huo-6", "C9", "D9");
    expect(r).toMatchObject({ ok: true, done: true });
    expect(z.replies.map(cellName)).toEqual(["B9"]);
  });

  it("第七课 · 数：谁赢、子 + 地、死子、结果都是 Game.score 算的", () => {
    expect(new Puzzle(byId("go-shu-1")).choose(0)).toMatchObject({ ok: false });
    expect(byId("go-shu-2").options![answerOf(byId("go-shu-2")) as number].value).toBe(42);
    expect(pick("go-shu-3", "B6")).toMatchObject({ ok: false, why: "还少 1 个点。" });
    expect(pick("go-shu-3", "B6", "H4")).toMatchObject({ ok: true });
    expect(byId("go-shu-4").options![answerOf(byId("go-shu-4")) as number].text).toBe("白胜 4.5 目（2¼ 子）");
  });

  it("亮着的那一块外面点了不算错（不记错一次）", () => {
    const z = new Puzzle(byId("go-qi-1"));
    expect(z.pick(cell("A1"))).toMatchObject({ outside: true });
    expect(new Puzzle(byId("go-ti-1")).move(cell("A1"))).toMatchObject({ ok: false, outside: true });
  });
});
