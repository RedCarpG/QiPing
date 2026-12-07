// 一局下完以后问她：交给主线的局面（桌宠输入框）和侧边栏问她带的 state 都写明已经结束、谁赢、怎么结束的；开新局换回新局的局面。
import { afterEach, describe, expect, it, vi } from "vitest";
import { Game as GoGame } from "../web/go-rules.js";
import { mv } from "../web/primer-xq.js";
import { end, fake, PLIES } from "./index-fake.js";
import { GAME } from "./helpers.js";

const goStart = (o: Record<string, unknown> = {}) => ({ type: "game-start", game: "go", level: "normal", mode: "play", herColor: "white", by: "page", size: 9, handicap: 0, ...o });
const goEnd = (o: Record<string, unknown> = {}) => end({ game: "go", size: 9, handicap: 0, moves: 6, yourMoves: 3, result: "her", margin: -5.5, dead: [3, 4], herResigned: false, ...o });
const xqStart = (o: Record<string, unknown> = {}) => ({ type: "game-start", game: "xiangqi", level: "normal", mode: "play", herColor: "black", by: "page", handicap: "none", giver: "her", ...o });
const xqEnd = (o: Record<string, unknown> = {}) => end({ game: "xiangqi", herColor: "black", moves: 2, yourMoves: 1, result: "you", reason: "mate", handicap: "none", giver: "her", herResigned: false, ...o });

function playGomoku(f: ReturnType<typeof fake>, n: number) {
  for (let k = 0; k < n; k++) {
    f.page({ type: "move", turn: k + 1, cell: GAME[k], by: k % 2 ? "her" : "you" });
    f.page({ type: "ply", ply: PLIES[k] });
  }
}
function playGo(f: ReturnType<typeof fake>, n: number) {
  const g = new GoGame({ size: 9, handicap: 0 });
  let k = 0;
  for (let c = 0; k < n && c < 400; c++) {
    const cell = (c * 7) % 81;
    if (g.play(cell)) f.page({ type: "go-move", turn: ++k, cell, by: k % 2 ? "you" : "her", captured: 0, ko: false });
  }
}
function playXq(f: ReturnType<typeof fake>) {
  f.page({ type: "xq-move", turn: 1, move: mv("h2e2"), by: "you" });
  f.page({ type: "xq-move", turn: 2, move: mv("h7e7"), by: "her" });
}

/** 终局以后：最后一次交给主线的局面。 */
const lastContext = (f: ReturnType<typeof fake>) => f.contexts.at(-1);

/** 第二局开在一分钟以后（同一毫秒开两局，对局记录的编号会撞）。 */
const nextGameLater = () => vi.setSystemTime(Date.now() + 60_000);

describe("下完以后问她：局面写着已经结束", () => {
  afterEach(() => vi.useRealTimers());

  it("五子棋连五结束：桌宠输入框的局面、侧边栏问她的 state 都写明主人赢了", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.begin();
    playGomoku(f, 10);
    expect(lastContext(f)?.full).not.toContain("一局完了");
    f.page(end({ moves: 10, yourMoves: 5 }));
    expect(lastContext(f)?.line).toContain("一局完了");
    expect(lastContext(f)?.full).toContain("主人连五赢了");
    f.page({ type: "ask", text: "刚才那局怎么样" });
    const req = f.calls.at(-1)!.req;
    expect(req.state).toContain("一局完了");
    expect(req.state).toContain("主人连五赢了");
    expect(req.state).not.toContain("轮到");
  });

  it("五子棋认输结束", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.begin({ level: "hard" });
    playGomoku(f, 6);
    f.page(end({ level: "hard", result: "her", resigned: true, moves: 6, yourMoves: 3 }));
    expect(lastContext(f)?.full).toContain("主人认输，她赢了");
    f.page({ type: "ask", text: "怎么就结束了" });
    expect(f.calls.at(-1)!.req.state).toContain("主人认输，她赢了");
  });

  it("五子棋超时结束：写明限时里主人超时了，她赢了", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.begin();
    playGomoku(f, 4);
    f.page(end({ result: "her", timeout: true, moves: 4, yourMoves: 2 }));
    expect(lastContext(f)?.line).toContain("超时");
    expect(lastContext(f)?.full).toContain("限时里主人超时了，她赢了");
    f.page({ type: "ask", text: "这局怎么结束的" });
    expect(f.calls.at(-1)!.req.state).toContain("限时里主人超时了，她赢了");
  });

  it("五子棋：开了新局，换成新局的局面", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const f = fake();
    f.page({ type: "ready" });
    f.begin();
    playGomoku(f, 4);
    f.page(end({ result: "her", timeout: true, moves: 4, yourMoves: 2 }));
    nextGameLater();
    f.begin();
    expect(lastContext(f)?.full).not.toContain("一局完了");
    expect(lastContext(f)?.line).toContain("在和主人下五子棋");
  });

  it("围棋数子结束：局面写明数子谁胜；问她也有这份局面", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.page(goStart());
    playGo(f, 6);
    f.page(goEnd());
    expect(lastContext(f)?.line).toContain("一局围棋完了");
    expect(lastContext(f)?.full).toContain("结果：数子她胜");
    f.page({ type: "ask", text: "我输了吗" });
    const req = f.calls.at(-1)!.req;
    expect(req.state).toContain("一局围棋完了");
    expect(req.state).toContain("结果：数子她胜");
  });

  it("围棋超时结束", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.page(goStart());
    playGo(f, 6);
    f.page(goEnd({ timeout: true, margin: null }));
    expect(lastContext(f)?.full).toContain("限时里主人超时了，她赢了");
    f.page({ type: "ask", text: "怎么结束的" });
    expect(f.calls.at(-1)!.req.state).toContain("限时里主人超时了，她赢了");
  });

  it("围棋：开了新局，换成新局的局面", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const f = fake();
    f.page({ type: "ready" });
    f.page(goStart());
    playGo(f, 6);
    f.page(goEnd());
    nextGameLater();
    f.page(goStart());
    expect(lastContext(f)?.full).not.toContain("一局围棋完了");
    expect(lastContext(f)?.line).toContain("在和主人下围棋");
  });

  it("象棋将死结束：局面写明主人赢了", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.page(xqStart());
    playXq(f);
    expect(lastContext(f)?.full).not.toContain("一局象棋完了");
    f.page(xqEnd());
    expect(lastContext(f)?.line).toContain("一局象棋完了");
    f.page({ type: "ask", text: "刚才赢了吗" });
    const req = f.calls.at(-1)!.req;
    expect(req.state).toContain("一共 2 步");
    expect(req.state).not.toContain("轮到");
    expect(lastContext(f)?.full).toContain("一局象棋完了");
  });

  it("象棋超时结束", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.page(xqStart());
    playXq(f);
    f.page(xqEnd({ result: "her", reason: "timeout", timeout: true }));
    expect(lastContext(f)?.full).toContain("限时里主人超时了，她赢了");
    f.page({ type: "ask", text: "怎么结束的" });
    expect(f.calls.at(-1)!.req.state).toContain("一局象棋完了");
  });

  it("象棋：开了新局，换成新局的局面", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const f = fake();
    f.page({ type: "ready" });
    f.page(xqStart());
    playXq(f);
    f.page(xqEnd());
    nextGameLater();
    f.page(xqStart());
    expect(lastContext(f)?.full).not.toContain("一局象棋完了");
    expect(lastContext(f)?.line).toContain("在和主人下象棋");
  });
});
