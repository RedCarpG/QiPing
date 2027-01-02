// 象棋启蒙的判题（docs/primer.md §4、§12）：题库每道题过检查；每道题的正解判对、常见错解判错；两步杀她挑最顽强的应；
// 只练一方；逐级提示；考试一次机会；难关。
import { describe, expect, it } from "vitest";
import { FINAL_EXAM, LESSONS, PUZZLES, examOf, lessonPuzzles, puzzleById, type PrimerPuzzle } from "../web/primer-xq-bank.js";
import { Puzzle, answerOf, checkBank, demoOf, fenOf, mv, mvName, options, replay, solutions, sq, sqName, stubbornReply } from "../web/primer-xq.js";
import { LessonRun, hardWonOf, levelForErrors } from "../web/primer.js";
import { Game, Position, fromOf, toOf } from "../web/xiangqi-rules.js";

const byId = (id: string) => puzzleById(id)!;
const play = (p: PrimerPuzzle, ...moves: string[]) => {
  const z = new Puzzle(p);
  let r: ReturnType<Puzzle["move"]> = { ok: false, why: "" };
  for (const t of moves) {
    const m = mv(t);
    r = z.move(fromOf(m), toOf(m));
    if (!r.ok || r.done) break;
  }
  return { z, r };
};

describe("题库", () => {
  it("每道题都过构建时的检查（摆得出、做得到、提示和演示对得上、「一步」的题解不多）", () => {
    const { problems, count } = checkBank();
    expect(problems).toEqual([]);
    expect(count).toBeGreaterThanOrEqual(60);
  });

  it("十课：盘 车 马 炮 相士 兵 帅 将 杀 局；每课先试试看、最后收题，3–5 道小题，有一道考一道", () => {
    expect(LESSONS.map((l) => l.name).join(" ")).toBe("盘 车 马 炮 相士 兵 帅 将 杀 局");
    for (const l of LESSONS) {
      const ps = lessonPuzzles(l.id);
      expect(ps[0].role).toBe("try");
      expect(ps.at(-1)!.role).toBe("final");
      expect(ps.length - 2).toBeGreaterThanOrEqual(3);
      expect(ps.length - 2).toBeLessThanOrEqual(5);
      expect(examOf(l.id)).not.toBeNull();
      // 讲的话：最多两句，写死
      expect(l.talk.length).toBeLessThanOrEqual(2);
    }
    expect(FINAL_EXAM.map((id) => byId(id).lesson)).toEqual(["ma", "pao", "shuai", "jiang", "sha"]);
  });

  it("相士那一课：开局不判和（留了对方的卒），两个将都在、不照面", () => {
    for (const p of lessonPuzzles("xs")) {
      const g = new Game({ fen: fenOf(p) });
      expect(g.over).toBe(false);
      expect(g.pos.kingsFacing()).toBe(false);
    }
  });
});

describe("每道题：正解判对、常见错解判错", () => {
  for (const p of PUZZLES) {
    if (p.kind === "game") continue;
    it(`${p.id}（${p.kind}）`, () => {
      if (p.kind === "move") {
        const demo = (demoOf(p).demo ?? []).map(mvName);
        // 演示里你走的那几步（两步杀里她的应自己挑）
        const mine = p.goal?.mate && p.goal.mate >= 2 ? demo.filter((_, k) => k % 2 === 0) : demo;
        const { r, z } = play(p, ...mine);
        expect(r).toMatchObject({ ok: true, done: true });
        // 重放（插件核对）
        expect(replay(p, { moves: z.played.map((x) => x.move) })).toBe(true);
        // 错解：一步能走、但做不到的
        const g = new Game({ fen: fenOf(p) });
        const good = new Set(z.steps === 1 && !p.goal?.develop ? solutions(p) : [mv(mine[0])]);
        const bad = g.legalMoves().find((m) => !good.has(m));
        if (bad !== undefined && !p.goal?.soft && z.steps === 1) {
          const w = new Puzzle(p).move(fromOf(bad), toOf(bad));
          expect(w.ok).toBe(false);
          expect(w.why).toBeTruthy();
        }
        // 走不了的：照规则说为什么
        const own = [...Array(90).keys()].find((s) => g.pos.cells[s] && (g.pos.cells[s] >> 3) === 0 && g.targets(s).length);
        if (own !== undefined) {
          const illegal = [...Array(90).keys()].find((t) => t !== own && g.whyNot(own, t));
          if (illegal !== undefined) {
            const w = new Puzzle(p).move(own, illegal);
            expect(w).toMatchObject({ ok: false, illegal: true });
          }
        }
        return;
      }
      if (p.kind === "choice" || (p.kind === "why" && p.pick === "reason")) {
        const right = answerOf(p) as number;
        expect(new Puzzle(p).choose(right)).toMatchObject({ ok: true });
        expect(replay(p, { choose: right })).toBe(true);
        for (let i = 0; i < options(p).length; i++) if (i !== right) expect(new Puzzle(p).choose(i).ok).toBe(false);
        return;
      }
      const want = answerOf(p) as number[];
      if (p.kind === "why" || (p.kind === "square" && !p.all)) {
        expect(new Puzzle(p).pick(want[0])).toMatchObject({ ok: true });
        // 点别的：判错（题里写的那个干扰的子说它不在马腿上）
        const other = [...Array(90).keys()].find((s) => !want.includes(s))!;
        expect(new Puzzle(p).pick(other).ok).toBe(false);
        for (const [at, text] of Object.entries(p.wrongAt ?? {})) expect(new Puzzle(p).pick(sq(at))).toMatchObject({ ok: false, why: text });
        return;
      }
      // 多选：全对才对；少一个、多一个都不对
      const z = new Puzzle(p);
      for (const s of want) z.pick(s);
      expect(z.submit()).toMatchObject({ ok: true });
      const less = new Puzzle(p);
      for (const s of want.slice(1)) less.pick(s);
      expect(less.submit()).toMatchObject({ ok: false, why: expect.stringContaining("还少") });
      const more = new Puzzle(p);
      for (const s of want) more.pick(s);
      more.pick([...Array(90).keys()].find((s) => !want.includes(s))!);
      expect(more.submit().ok).toBe(false);
    });
  }
});

describe("具体的判法", () => {
  it("点出能走的点的题，演示带上起点（画从那颗子过去的路）", () => {
    expect(demoOf(byId("xq-xs-1"))).toMatchObject({ from: sq("e2") });
    expect(demoOf(byId("xq-ma-1")).from).toBe(sq("e4"));
    expect(demoOf(byId("xq-xs-3")).from).toBeUndefined();
  });
  it("车：吃到马对，吃卒不对（马值钱）；车吃有人保护的炮不对，说会被吃回去", () => {
    expect(play(byId("xq-che-5"), "c4c7").r.ok).toBe(true);
    expect(play(byId("xq-che-5"), "c4f4").r).toMatchObject({ ok: false, why: "马比卒值钱得多，先吃马。" });
    expect(play(byId("xq-che-6"), "b4b7").r).toMatchObject({ ok: false, why: "炮有人保护，吃了会被吃回去。" });
  });

  it("马：蹩马腿的子点对、点别的说「它不在马腿上」；走不了说「蹩马腿」", () => {
    const p = byId("xq-ma-3");
    expect(new Puzzle(p).pick(sq("e4")).ok).toBe(true);
    expect(new Puzzle(p).pick(sq("c3"))).toMatchObject({ ok: false, why: "它不在马腿上。" });
    const w = play(byId("xq-ma-6"), "d5d6").r;
    expect(w).toMatchObject({ ok: false, why: "这题车不动。" });
    const leg = new Puzzle(byId("xq-ma-5")).move(sq("b0"), sq("d1"));
    expect(leg).toMatchObject({ ok: false, illegal: true, key: "knightLeg", why: "蹩马腿" });
  });

  it("炮：隔一个子才打得到；理由题的答案是规则算的（cannonScreen）", () => {
    const p = byId("xq-pao-2");
    expect(options(p)[answerOf(p) as number].key).toBe("cannonScreen");
    expect(new Puzzle(byId("xq-pao-1")).move(sq("c2"), sq("c5"))).toMatchObject({ ok: false, illegal: true });
  });

  it("相士：塞象眼、相不能过河；用仕垫（帅躲开不对：这题要垫）", () => {
    expect(options(byId("xq-xs-3"))[answerOf(byId("xq-xs-3")) as number].key).toBe("bishopRiver");
    expect(play(byId("xq-xs-5"), "e0f0").r).toMatchObject({ ok: false, why: expect.stringContaining("这题要垫") });
  });

  it("帅：照面那一点不算；靠照面困住黑将", () => {
    expect((answerOf(byId("xq-shuai-1")) as number[]).map(sqName).sort()).toEqual(["e0", "e2", "f1"]);
    expect(options(byId("xq-shuai-2"))[answerOf(byId("xq-shuai-2")) as number].key).toBe("facing");
    expect(play(byId("xq-shuai-5"), "a1a8").r).toMatchObject({ ok: false });
  });

  it("将：躲、垫、吃三种分得清；不丢子的那一种", () => {
    expect(play(byId("xq-jiang-4"), "a5e5").r.ok).toBe(true);
    expect(play(byId("xq-jiang-3"), "e0f0").r).toMatchObject({ ok: false, why: expect.stringContaining("躲") });
    expect(play(byId("xq-jiang-6"), "h4e4").r).toMatchObject({ ok: false, why: "这样应将会丢子：她能白吃你的子。" });
    // 将一军：几种走法都算对
    expect(solutions(byId("xq-jiang-1")).map(mvName).sort()).toEqual(["a4a9", "a4e4", "c5d7"]);
  });

  it("杀：困毙不是将死；四种杀法 mateShape 认得；将不死说她还能怎么走", () => {
    expect(play(byId("xq-sha-2"), "d6d7").r.ok).toBe(true);
    expect(play(byId("xq-sha-1"), "a2a9").r).toMatchObject({ ok: false, why: expect.stringContaining("她的将还能走到") });
    for (const id of ["xq-sha-3", "xq-sha-4", "xq-sha-5", "xq-sha-6"]) expect(solutions(byId(id)).length).toBe(1);
  });

  it("两步杀：她挑最顽强的应；你第一步不对她就躲开（判错）；对的走法她怎么应都被杀", () => {
    const p = byId("xq-sha-7");
    const ok = play(p, "a1a8");
    expect(ok.r).toMatchObject({ ok: true, done: false });
    expect(mvName((ok.r as { reply: number }).reply)).toBe("e9f9");
    expect(ok.z.move(sq("b2"), sq("b9"))).toMatchObject({ ok: true, done: true });
    // 只将一军、没封住：她躲到能逃的地方
    const bad = play(p, "a1a9");
    expect(bad.r.ok).toBe(false);
    // 页面、插件同一步
    const pos = new Position(fenOf(p));
    pos.make(mv("a1a8"));
    expect(stubbornReply(pos.copy(), 1)).toBe(stubbornReply(pos.copy(), 1));
  });

  it("只练一方：每步从走完的局面重开、还是红走；三步出子动的不是车马炮说一声", () => {
    const p = byId("xq-ju-4");
    const z = new Puzzle(p);
    expect(z.move(sq("h0"), sq("g2"))).toMatchObject({ ok: true, done: false });
    expect(z.game.turn).toBe(0);
    expect(z.move(sq("e3"), sq("e4"))).toMatchObject({ ok: false, why: "这一步动的不是还没出的车、马、炮。" });
    expect(play(byId("xq-bing-5"), "d4d5", "d5d6", "d6d7").r).toMatchObject({ ok: true, done: true });
  });

  it("开局：库里的着说开局名；不在库里的也算（试试看），她说「也行」", () => {
    const a = play(byId("xq-ju-1"), "h2e2").r as { note?: string };
    expect(a.note).toContain("中炮");
    const b = play(byId("xq-ju-1"), "a0a1").r as { ok: boolean; note?: string };
    expect(b.ok).toBe(true);
    expect(b.note).toContain("也行");
    expect(options(byId("xq-ju-2"))[answerOf(byId("xq-ju-2")) as number].text).toBe("帅五进一");
  });

  it("插件核对：乱报的 trace 不算", () => {
    expect(replay(byId("xq-che-1"), { moves: [mv("a4a7")] })).toBe(false);
    expect(replay(byId("xq-che-2"), { picks: [sq("c5")] })).toBe(false);
    expect(replay(byId("xq-pan-5"), { choose: 1 })).toBe(false);
    expect(replay(byId("xq-sha-7"), { moves: [mv("a1a8")] })).toBe(false);
  });
});

describe("一课怎么往下走（web/primer.js）", () => {
  const ps = lessonPuzzles("che");

  it("错一次说方向、两次标点、三次演示；演示以后还错还是演示；点「提示」直接到下一级", () => {
    expect([1, 2, 3, 4].map(levelForErrors)).toEqual([1, 2, 3, 3]);
    const r = new LessonRun({ lesson: "che", puzzles: ps });
    expect(r.wrong()).toBe(1);
    expect(r.wrong()).toBe(2);
    expect(r.stuckNow()).toBe(false);
    expect(r.wrong()).toBe(3);
    expect(r.stuckNow()).toBe(true);
    expect(r.stuckNow()).toBe(false);
    expect(r.record!.demo).toBe(true);
    expect(r.solved({}).own).toBe(false);
    const h = new LessonRun({ lesson: "che", puzzles: ps });
    expect(h.hint()).toBe(1);
    expect(h.hint()).toBe(2);
    expect(h.solved({}).own).toBe(false);
  });

  it("试试看 → 讲 → 小题 → 收题 → 学完；试试看一次就对她讲得短；小圆点分得开", () => {
    const r = new LessonRun({ lesson: "che", puzzles: ps });
    expect(r.phase).toBe("try");
    r.solved({});
    expect(r.tryRight).toBe(true);
    expect(r.next()).toBe("talk");
    expect(r.next()).toBe("puzzle");
    expect(r.index).toBe(1);
    r.wrong();
    r.wrong();
    r.wrong();
    r.solved({});
    r.next();
    r.skip();
    expect(r.dots().map((d) => d.state)).toEqual(["own", "demo", "demo", "todo", "todo", "todo"]);
    for (let k = 3; k < ps.length; k++) {
      r.next();
      r.solved({});
    }
    expect(r.next()).toBe("done");
  });

  it("考试：一次机会，错了就算没过、不给提示", () => {
    const r = new LessonRun({ lesson: "all", puzzles: FINAL_EXAM.map(byId), mode: "exam" });
    expect(r.phase).toBe("puzzle");
    expect(r.wrong()).toBe(0);
    expect(r.record).toMatchObject({ done: true, own: false });
    expect(r.hint()).toBe(0);
  });

  it("先演示的课：演示 → 试试看 → 直接做题，不再讲一遍；从中间接着学、考一道不演示", () => {
    const r = new LessonRun({ lesson: "pan", puzzles: ps, intro: true });
    expect(r.phase).toBe("intro");
    expect(r.next()).toBe("try");
    expect(r.index).toBe(0);
    r.solved({});
    expect(r.next()).toBe("puzzle");
    expect(r.index).toBe(1);
    expect(new LessonRun({ lesson: "pan", puzzles: ps, intro: true, start: 2 }).phase).toBe("puzzle");
    expect(new LessonRun({ lesson: "pan", puzzles: ps, intro: true, mode: "exam" }).phase).toBe("puzzle");
  });

  it("难关：看过演示的那道之后，同一种题一次就对", () => {
    const rows = [
      { id: "a", kind: "move", demo: true, own: false, errors: 3 },
      { id: "b", kind: "targets", demo: false, own: true, errors: 0 },
      { id: "c", kind: "move", demo: false, own: true, errors: 0 },
    ];
    expect(hardWonOf(rows)).toEqual({ seen: "a", own: "c" });
    expect(hardWonOf(rows.slice(0, 2))).toBeNull();
    expect(hardWonOf([rows[0], { ...rows[2], errors: 1 }])).toBeNull();
  });

  it("从中间接着学：前面的算做过、不再讲", () => {
    const r = new LessonRun({ lesson: "che", puzzles: ps, start: 3 });
    expect(r.phase).toBe("puzzle");
    expect(r.index).toBe(3);
    expect(r.dots().slice(0, 3).every((d) => d.state === "done")).toBe(true);
  });
});
