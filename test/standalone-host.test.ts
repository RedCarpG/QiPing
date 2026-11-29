// 单独运行（docs/standalone.md §5.1、§12）：插件后台 activate(本地的 CirraHost)，存档在内存文件系统里。
// node:fs、node:path、node:os、node:child_process 换成 standalone/shims/ 的（和 npm run standalone 打包时一样），src/ 不改。
// 开一局、下几手、下完，存档写进内存文件系统；把文件拿出来、换一个内存文件系统装回去（= 关了网页再开），读得回来。
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("node:fs", () => import("../standalone/shims/fs.js"));
vi.mock("node:path", () => import("../standalone/shims/path.js"));
vi.mock("node:os", () => import("../standalone/shims/os.js"));
vi.mock("node:child_process", () => import("../standalone/shims/child_process.js"));

import { activate } from "../src/index.js";
import { createStandalone, DATA_DIR, IDLE_STATUS } from "../standalone/host.js";
import { vfs } from "../standalone/shims/fs.js";
import { buildPly } from "../web/gomoku-analysis.js";
import { GAME, analyses } from "./helpers.js";

/* eslint-disable @typescript-eslint/no-explicit-any */
const RES = analyses(GAME);
const PLIES = GAME.map((cell, j) => buildPly({ moves: GAME, k: j + 1, cell, before: RES[j], after: RES[j + 1], you: 1, note: j === 9 ? "win" : "search" }));

/** 开一份单独运行的后台：消息同步送（不排到下一拍），页面收到的都记下。 */
function boot() {
  const posts: any[] = [];
  const problems: [string, string | null][] = [];
  const logs: unknown[][] = [];
  const log = { info: (...a: unknown[]) => void logs.push(a), warn: (...a: unknown[]) => void logs.push(a), error: (...a: unknown[]) => void logs.push(a) };
  const sa = createStandalone({
    version: "0.0.0-test",
    toPage: (m) => void posts.push(m),
    mkdir: (p) => void vfs.mkdirSync(p, { recursive: true }),
    onProblem: (k, t) => void problems.push([k, t]),
    log,
    defer: (fn) => fn(),
  });
  // 同 standalone/backend.ts：浏览器里起不了别的程序（spawn: null）
  activate(sa.host, { rng: () => 0, now: () => Date.UTC(2026, 10, 26, 12), spawn: null });
  sa.start();
  const page = (m: unknown) => sa.fromPage(m);
  return { sa, posts, problems, logs, page, of: (t: string) => posts.filter((p) => p.type === t) };
}

const file = (name: string) => JSON.parse(vfs.readFileSync(`${DATA_DIR}/${name}`, "utf8") as string);

beforeEach(() => vfs.load([]));

describe("单独运行：activate(本地的 CirraHost)（standalone/host.ts）", () => {
  it("页面准备好就开一局（games.onStart 当作你手动开）；没有 talk：available false，她说台词", () => {
    const f = boot();
    expect(f.posts).toEqual([]);
    f.page({ type: "ready" });
    expect(f.of("start")).toEqual([{ type: "start", by: "you" }]);
    // 「主线没有 talk」那一路：left 说叫不了模型
    expect(f.of("left").at(-1)).toMatchObject({ available: false });
    // 起不了程序：告诉页面不出 Pikafish 那几项（docs/standalone.md §14）
    expect(f.of("xq-engine").at(-1)).toMatchObject({ programs: false, state: { kind: "none" } });
    // 没有模型：棋缘藏起来，玩法都能选（docs/standalone.md §15）
    expect(f.of("access").at(-1)).toMatchObject({ access: { hidden: true, stage: 0, can: { journey: true, jieqi: true, mirror: true, wager: false } } });
    // 天气、城市都没有：页面按电脑的钟
    expect(f.of("sky")).toEqual([{ type: "sky", place: null, weather: null }]);
    f.page({ type: "game-start", game: "gomoku", level: "normal", mode: "play", herColor: "white", by: "page" });
    const her = f.of("her").filter((p) => p.done);
    expect(her.length).toBeGreaterThan(0);
    expect(her[0]).toMatchObject({ via: "line" });
    expect(typeof her[0].text).toBe("string");
    // 一局开了：对局记录建在内存文件系统里
    expect(vfs.existsSync(`${DATA_DIR}/records/index.json`)).toBe(true);
    // 只有「好了」（clear），没有 ⚠
    expect(f.problems.filter(([, t]) => t !== null)).toEqual([]);
  });

  it("下几手、下完：存档在内存文件系统里；装回一个新的（关了网页再开）读得回来", async () => {
    const f = boot();
    f.page({ type: "ready" });
    f.page({ type: "game-start", game: "gomoku", level: "normal", mode: "play", herColor: "white", by: "page" });
    for (let k = 0; k < GAME.length; k++) {
      f.page({ type: "move", turn: k + 1, cell: GAME[k], by: k % 2 ? "her" : "you" });
      f.page({ type: "ply", ply: PLIES[k] });
    }
    f.page({ type: "game-end", game: "gomoku", level: "normal", mode: "play", result: "her", resigned: false, moves: GAME.length, yourMoves: 5, undos: 0, herColor: "white" });
  // 终局那句走本地的退路（异步一拍， 终局只说一句）
    await new Promise((r) => setTimeout(r, 0));
    // 她说的都是台词（没有模型）
    const said = f.of("her").filter((p) => p.done && p.text);
    expect(said.length).toBeGreaterThan(1);
    expect(said.every((p) => p.via === "line" || p.via === "say")).toBe(true);
    // 关小窗（pagehide）：记录写完
    f.sa.closed();

    const stats = file("stats.json");
    const rows = file("records/index.json").rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ result: "her" });

    // 关了网页再开：IndexedDB 里的（这里是 snapshot）装回去，重新 activate
    const saved = vfs.snapshot();
    expect(saved.map(([p]) => p).every((p) => p.startsWith(`${DATA_DIR}/`))).toBe(true);
    vfs.load([]);
    expect(vfs.existsSync(`${DATA_DIR}/stats.json`)).toBe(false);
    vfs.load(saved);
    const g = boot();
    g.page({ type: "ready" });
    expect(g.of("stats").at(-1).stats).toEqual(stats);
    g.page({ type: "records", offset: 0 });
    expect(file("records/index.json").rows).toEqual(rows);
  });

  it("关窗时正下着的一局封起来（seals.json），再开摆回去", () => {
    const f = boot();
    f.page({ type: "ready" });
    f.page({ type: "game-start", game: "gomoku", level: "normal", mode: "play", herColor: "white", by: "page" });
    f.page({ type: "move", turn: 1, cell: GAME[0], by: "you" });
    f.page({ type: "snap", game: "gomoku", snap: { moves: [GAME[0]], feed: [] } });
    f.sa.closed();
    expect(Object.keys(file("seals.json").games)).toContain("gomoku");
    const saved = vfs.snapshot();
    vfs.load(saved);
    const g = boot();
    g.page({ type: "ready" });
    const seals = g.of("seals").at(-1).seals;
    expect(JSON.stringify(seals)).toContain(String(GAME[0]));
  });

  it("宿主的其余几样：状态当「在、不忙」，pet.react 回说了 say，post 的是 JSON 拷贝，problems 交出去", () => {
    const posts: any[] = [];
    const problems: [string, string | null, string | undefined][] = [];
    const later: (() => void)[] = [];
    const sa = createStandalone({
      version: "1",
      toPage: (m) => void posts.push(m),
      mkdir: (p) => void vfs.mkdirSync(p, { recursive: true }),
      onProblem: (k, t, h) => void problems.push([k, t, h]),
      log: { info() {}, warn() {}, error() {} },
      defer: (fn) => void later.push(fn),
    });
    const h = sa.host as any;
    expect(vfs.existsSync(DATA_DIR)).toBe(true);
    expect(h.data.path("records")).toBe(`${DATA_DIR}/records`);
    expect(h.status.get()).toEqual(IDLE_STATUS);
    expect(typeof h.games.talk).toBe("undefined");
    expect(h.deeds).toBeUndefined();
    expect(h.place()).toBeNull();
    expect(h.weather.now()).toBeNull();
    expect(h.pet.react({ say: "好棋。", line: { kind: "you-good", values: {} } })).toEqual({ said: "好棋。", via: "line", shown: true, spoken: false });
    expect(h.pet.react({ emotion: "happy" })).toEqual({ said: null, why: "noLine" });
    // 排到下一拍、拷一份：之后改原来的对象，页面收到的不变
    const msg = { type: "x", list: [1] };
    expect(h.windows.post("board", msg)).toBe(true);
    msg.list.push(2);
    expect(posts).toEqual([]);
    later.splice(0).forEach((fn) => fn());
    expect(posts).toEqual([{ type: "x", list: [1] }]);
    h.problems.report("prefs", "设置读不出来", "放到一边了");
    h.problems.clear("prefs");
    expect(problems).toEqual([
      ["prefs", "设置读不出来", "放到一边了"],
      ["prefs", null, undefined],
    ]);
    expect(() => h.memory.list()).toThrow(/单独运行时没有/);
    // 关了：onClosed、onStop 各叫一次，之后 post 不发
    let closed = 0;
    let stopped = 0;
    h.windows.onClosed("board", () => closed++);
    h.games.onStop(() => stopped++);
    sa.closed();
    sa.closed();
    expect([closed, stopped]).toEqual([1, 1]);
    expect(h.windows.post("board", { type: "y" })).toBe(false);
  });
});
