// 围棋一局（src/go-host.ts）：开局、每一手、开劫和死活、悔棋、终局、问她、页面发来的消息校验、偏好。走的是整个插件（index-fake.ts 的假宿主）。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "../src/protocol.js";
import { endKind } from "../src/stats.js";
import { type Call, end, endLineOf, fake, openLine } from "./index-fake.js";

describe("围棋（docs/go.md G1）", () => {
  const goStart = (o: Record<string, unknown> = {}) => ({ type: "game-start", game: "go", level: "normal", mode: "play", herColor: "white", by: "page", size: 9, handicap: 0, ...o });
  const goEnd = (o: Record<string, unknown> = {}) =>
    end({ game: "go", size: 9, handicap: 0, moves: 61, yourMoves: 30, result: "her", margin: -5.5, dead: [3, 4], herResigned: false, ...o });

  it("开局：记录写上路数、让子、贴目；台词照难度；opening 的 state 写规则，说明还没有分析", () => {
    const f = fake();
    f.page(goStart());
    expect(openLine(f)?.kind).toBe("go-open-normal");
    expect(f.calls[0].req).toMatchObject({ kind: "opening", turn: 0 });
    expect(f.calls[0].req.state).toContain("围棋 9 路，中国规则数子，贴 3¾ 子（7.5 目）");
    expect(f.calls[0].req.state).toContain("别评价谁好谁坏");
    const rows = f.index();
    expect(rows[0]).toMatchObject({ game: "go", size: 9, you: "black", result: null });
  });

  it("让子局：谁让谁的台词；贴 0.5、黑还 N 目", () => {
    const f = fake();
    f.page(goStart({ size: 19, handicap: 3, herColor: "black" }));
    expect(openLine(f)).toEqual({ kind: "go-open-hc-you", values: { stones: 3 } });
    expect(f.calls[0].req.state).toContain("主人让她 3 子");
    expect(f.calls[0].req.state).toContain("贴 0.5 目、黑还白 3 目");
    const g = fake();
    g.page(goStart({ size: 9, handicap: 9 }));
    // 9 路最多 4 子
    expect(openLine(g)).toEqual({ kind: "go-open-hc-her", values: { stones: 4 } });
  });

  it("开局的官话按谁先下挑（让子局白先：她执白就是她先）；让子局叫她提一嘴、分先不叫", () => {
    const lead = (f: { posts: any[] }) => f.posts.find((p) => p.type === "her" && p.kind === "opening" && p.thinking)?.lead;
    const style = (f: { calls: Call[] }) => f.calls.find((c) => c.req.kind === "opening")!.req.style ?? "";
    const g = fake();
    g.page(goStart({ size: 9, handicap: 4 }));
    expect(["我先了。", "先行一步。"]).toContain(lead(g));
    expect(style(g)).toContain("让子局");
    const e = fake();
    e.page(goStart({ size: 9 }));
    expect(["请。", "请先。"]).toContain(lead(e));
    expect(style(e)).not.toContain("让子局");
  });

  it("每一手：记进对局记录（停一手是 −1），局面推给主线（折算手数）；提了一块说一句，隔几手才说下一句", () => {
    const f = fake();
    f.page(goStart({ size: 19 }));
    const said = () => f.reacts.map((r) => r.line?.kind);
    f.page({ type: "go-move", turn: 1, cell: 60, by: "you", captured: 0, ko: false });
    f.page({ type: "go-move", turn: 2, cell: -1, by: "her", captured: 0, ko: false });
    expect(said()).toEqual(["go-pass"]);
    const last = f.contexts.at(-1)!;
    expect(last.turn).toBe(1);
    expect(last.line).toContain("围棋（19 路）");
    f.page({ type: "go-move", turn: 3, cell: 61, by: "you", captured: 4, ko: false });
    expect(said()).toEqual(["go-pass", "go-capture-you"]);
    expect(f.reacts.at(-1)!.line?.values).toEqual({ stones: 4 });
    // 19 路两句之间隔 12 手：马上又提一块不说
    f.page({ type: "go-move", turn: 4, cell: 62, by: "her", captured: 5, ko: false });
    expect(said()).toHaveLength(2);
    // 过时的、越界的不收
    f.page({ type: "go-move", turn: 9, cell: 63, by: "you", captured: 0, ko: false });
    f.page({ type: "go-move", turn: 5, cell: 361, by: "you", captured: 0, ko: false });
    f.page(goEnd({ size: 19, moves: 4 }));
    const rec = JSON.parse(readFileSync(join(f.dir, "records", f.index()[0].id.slice(0, 4) + "-" + f.index()[0].id.slice(4, 6), `${f.index()[0].id}.json`), "utf8"));
    expect(rec.moves.map((m: { cell: number }) => m.cell)).toEqual([60, -1, 61, 62]);
  });

  it("开劫说一次；死活有争议说一次「接着下」；悔棋重算提子数", () => {
    const f = fake();
    f.page(goStart());
    f.page({ type: "go-move", turn: 1, cell: 10, by: "you", captured: 0, ko: false });
    f.page({ type: "go-move", turn: 2, cell: 11, by: "her", captured: 1, ko: true });
    expect(f.reacts.at(-1)!.line?.kind).toBe("go-ko");
    f.page({ type: "go-score", phase: "dispute" });
    expect(f.reacts.at(-1)!.line?.kind).toBe("go-dispute");
    f.page({ type: "undo", left: 2, turn: 1 });
    expect(f.reacts.at(-1)!.line).toEqual({ kind: "undo", values: { left: 2 } });
    expect(f.contexts.at(-1)!.full).toContain("提子：主人提了 0 子，她提了 0 子");
  });

  it("一局完了：胜负按路数另记、报「围棋 9 路最长连胜」、记录写数子结果和死子、小结写清", () => {
    const f = fake();
    f.page(goStart());
    f.page({ type: "go-move", turn: 1, cell: 40, by: "you", captured: 0, ko: false });
    f.page(goEnd({ result: "you", margin: 5.5 }));
    expect(endLineOf(f)).toEqual({ kind: "go-you-won", values: { margin: "2¾ 子", moves: 61 } });
    expect(f.records.at(-1)).toMatchObject({ name: "围棋 9 路最长连胜", value: 1, better: "higher" });
    expect(f.rounds[0].summary).toBe("围棋 9 路（认真下）：主人执黑，61 手，数子主人胜 2¾ 子（5.5 目）；她记下了：主人第一次在「认真下」赢她");
    expect(f.calls.at(-1)!.req).toMatchObject({ kind: "ending" });
    expect(f.calls.at(-1)!.req.state).toContain("结果：数子主人胜 2¾ 子（5.5 目）");
    const stats = JSON.parse(readFileSync(join(f.dir, "stats.json"), "utf8"));
    expect(stats.go["9"].levels.normal).toEqual({ you: 1, her: 0, draw: 0 });
    expect(stats.levels.normal).toEqual({ you: 0, her: 0, draw: 0 });
    expect(f.index()[0]).toMatchObject({ game: "go", result: "you" });
    // 五子棋的成绩、连胜不动
    expect(f.records.some((r) => r.name === "最长连胜")).toBe(false);
  });

  it("她认输、你认输的台词；结束的种类", () => {
    expect(endKind(parse(goEnd({ result: "you", herResigned: true, margin: null })) as never)).toBe("go-her-resign");
    expect(endKind(parse(goEnd({ result: "her", resigned: true, margin: null })) as never)).toBe("resign");
    expect(endKind(parse(goEnd()) as never)).toBe("go-she-won");
  });

  it("下围棋时你在侧边栏说的：kind asked，写明她看不出局势", () => {
    const f = fake();
    f.page(goStart({ size: 13 }));
    for (let k = 1; k <= 6; k++) f.page({ type: "go-move", turn: k, cell: k, by: k % 2 ? "you" : "her", captured: 0, ko: false });
    f.page({ type: "ask", text: "我下得怎么样" });
    const req = f.calls.at(-1)!.req;
    expect(req).toMatchObject({ kind: "asked", question: "我下得怎么样", turn: 3 });
    expect(req.style).toContain("别编");
  });

  it("一手没下就问「这步怎么样」：退路那句直说没下", () => {
    const f = fake();
    f.page(goStart());
    f.page({ type: "ask", text: "这步怎么样", preset: "this-move" });
    expect(f.calls.at(-1)!.req.fallback).toMatchObject({ values: { why: "你还没下呢" } });
  });

  it("页面发来的照外来的数据查：路数不对、换一手、越界的都不要", () => {
    expect(parse(goStart({ size: 15 }))).toBeNull();
    // 换一手（G4 起认）：一律是指点
    expect(parse(goStart({ from: [1, 2] }))).toMatchObject({ mode: "guide", from: [1, 2] });
    expect(parse(goStart({ size: 13, handicap: 9 }))).toMatchObject({ handicap: 5, komi: 0.5 });
    expect(parse(goStart({ handicap: 1 }))).toMatchObject({ handicap: 0, komi: 7.5 });
    expect(parse({ type: "go-move", turn: 0, cell: 1, by: "you" })).toBeNull();
    expect(parse({ type: "go-move", turn: 3, cell: -2, by: "you" })).toBeNull();
    expect(parse({ type: "go-move", turn: 3, cell: -1, by: "her", captured: 999 })).toMatchObject({ captured: 361, ko: false });
    expect(parse({ type: "go-score", phase: "x" })).toBeNull();
    const e = parse(goEnd({ dead: [1, 1, -3, 500, 2.5, 7], margin: 3.3 })) as { dead: number[]; margin: number };
    expect(e.dead).toEqual([1, 7]);
    expect(e.margin).toBe(3.5);
  });

  it("偏好：下什么、路数、让子、谁让谁、落子方式存下来", () => {
    const f = fake();
    f.page({ type: "prefs", prefs: { game: "go", goSize: 19, goHandicap: 3, goGiver: "you", goPlace: "two", go19Set: true, goBad: 1 } });
    const saved = JSON.parse(readFileSync(join(f.dir, "prefs.json"), "utf8"));
    expect(saved).toMatchObject({ game: "go", goSize: 19, goHandicap: 3, goGiver: "you", goPlace: "two", go19Set: true });
    expect(saved.goBad).toBeUndefined();
  });
});
