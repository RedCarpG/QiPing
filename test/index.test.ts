// 棋枰的 sidecar 那一半：开一局交给页面、每一手的分析 → 值得说就叫主线让她说（接口 1.25 的 games.talk；没有就说台词）、
// 你在侧边栏问的、桌面上问到棋的问答、局面推给主线、对局记录、棋风笔记、成绩和胜负、一局的小结。
import { PLAY_STYLE } from "../src/voice.js";
import { tmpDir } from "./tmp-dir.js";
import type { SaveAs } from "../src/hand-out.js";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { CirraHost, PluginDeed, PluginGameRecord, PluginGameStart, PluginPlace, PluginReaction, PluginSource, PluginWeatherNow } from "cirra-plugins-kit/api";
import { activate } from "../src/index.js";
import { askText } from "../src/ask-text.js";
import { cleanText, parse } from "../src/protocol.js";
import { emptyStats, endKind, loadStats, summary, tally } from "../src/stats.js";
import { emptyBond } from "../src/bond.js";
import { emptyLedger, guideEvents } from "../src/ledger.js";
import { LINES, pickLine } from "../src/lines.js";
import type { PluginGameChat, PluginGameContext, PluginTalkRequest, PluginTalkResult } from "../src/talk-host.js";
import { buildPly } from "../web/gomoku-analysis.js";
import { mv } from "../web/primer-xq.js";
import { GO } from "../web/rungs.js";
import { GAME, analyses } from "./helpers.js";
import { G9_MARGIN, G9_MOVES } from "./go-g4-game.js";
import { Game as GoGame, cellOf as goCell } from "../web/go-rules.js";
import { parseSgf } from "../web/go-export.js";
import { dealFen } from "../web/jieqi.js";
import { JIEQI_STYLE } from "../src/talk-text.js";

const flush = () => new Promise((r) => setTimeout(r, 0));

/** §3.1 那一局每一手的分析（页面会发的 ply）。 */
const RES = analyses(GAME);
const PLIES = GAME.map((cell, j) => buildPly({ moves: GAME, k: j + 1, cell, before: RES[j], after: RES[j + 1], you: 1, note: j === 9 ? "win" : "search" }));

interface Call {
  req: PluginTalkRequest;
  cancelled: boolean;
  /** done 回了（说完、退回台词）。 */
  settled?: boolean;
  resolve(r: PluginTalkResult): void;
}

/**
 * 开局那一句（开局只说一句、叫 opening）：最近那次 opening 的退路台词。
 * 问你要不要、「欠一句」的不叫 opening，直接看 f.reacts。
 */
function openLine(f: { calls: Call[] }) {
  return f.calls.filter((c) => c.req.kind === "opening").at(-1)?.req.fallback as { kind: string; values?: Record<string, string | number> } | undefined;
}

/** 终局那一句（终局也只说一句、叫 ending）：最近那次 ending 的退路台词。她的表情、动作是 f.reacts 最后一条（不带台词）。 */
function endLineOf(f: { calls: Call[] }) {
  return f.calls.filter((c) => c.req.kind === "ending").at(-1)?.req.fallback as { kind: string; values?: Record<string, string | number> } | undefined;
}

function fake({ talk = true, files = {}, now, api = "1.32", deeds: withDeeds = false, deedProxy = false, dir: reuse, weatherOk = true, saveFile, saveAs, debug }: { debug?: boolean; talk?: boolean; files?: Record<string, string>; now?: () => number; api?: string; deeds?: boolean; deedProxy?: boolean; dir?: string; weatherOk?: boolean; saveFile?: (name: string, text: string) => void; saveAs?: SaveAs } = {}) {
  // dir：接着用上一个的数据文件夹（Cirra 重开）
  const dir = reuse ?? tmpDir("board-games-");
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  const posts: any[] = [];
  const reacts: PluginReaction[] = [];
  const records: PluginGameRecord[] = [];
  const rounds: { summary: string; recordId?: string }[] = [];
  const diary: string[] = [];
  /** 报的事迹（接口 1.37；deeds: true 才有 cirra.deeds）。 */
  const deeds: PluginDeed[] = [];
  const memTouched: unknown[][] = [];
  /** deedProxy：cirra.deeds 是一个 Proxy，碰了它的任何一样都记下来（调试模式查它一直是空的）。 */
  const deedCalls: unknown[][] = [];
  const sources: PluginSource[] = [];
  const calls: Call[] = [];
  const contexts: (PluginGameContext | null)[] = [];
  const warns: string[] = [];
  const problems: string[] = [];
  /** 叫 talk、round 的先后（「ending 在 round 前面」）。 */
  const order: string[] = [];
  let talkError: string | null = null;
  let level = "normal";
  let onStart: (how: PluginGameStart) => void = () => {};
  let onMsg: (data: unknown) => void = () => {};
  let onChat: (e: PluginGameChat) => void = () => {};
  let onOpen: (id: string) => void = () => {};
  let onClose: () => void = () => {};
 // 城市、天气（光影，src/sky.ts）：weatherOk false 是没给天气权限（调了出错）
  let place: PluginPlace | null = { name: "杭州", latitude: 30.27, longitude: 120.16, timeZone: "Asia/Shanghai" };
  let weatherNow: PluginWeatherNow | null = { kind: "rain", code: 63, temp: 12, at: 0 };
  const weatherFns = new Set<(w: PluginWeatherNow | null) => void>();
  const noWeather = () => {
    throw new Error("没有 weather 权限");
  };
  const games: Record<string, unknown> = {
    onStart: (fn: (how: PluginGameStart) => void) => ((onStart = fn), () => {}),
    onStop: () => () => {},
    record: (r: PluginGameRecord) => (records.push(r), false),
    round: (r: { summary: string; recordId?: string }) => (order.push("round"), void rounds.push(r)),
    raise: () => {},
  };
  if (talk)
    Object.assign(games, {
      talk(req: PluginTalkRequest) {
        if (talkError) throw new Error(talkError);
        let resolve!: (r: PluginTalkResult) => void;
        const done = new Promise<PluginTalkResult>((r) => (resolve = r));
        const call: Call = { req, cancelled: false, resolve: (r) => ((call.settled = true), resolve(r)) };
        calls.push(call);
        order.push(`talk:${req.kind}`);
        return {
          id: `h${calls.length}`,
          done,
          cancel() {
            call.cancelled = true;
            resolve({ status: "cancelled" });
          },
        };
      },
      talkLeft: () => ({ round: 3, day: 78, dayMax: 100, low: false, ready: true, level }),
      talkLevel: () => level,
      setTalkLevel: (l: string) => void (level = l),
      setContext: (c: PluginGameContext | null) => void contexts.push(c),
      onChat: (fn: (e: PluginGameChat) => void) => ((onChat = fn), () => {}),
      onOpenRecord: (fn: (id: string) => void) => ((onOpen = fn), () => {}),
      showCenter: () => true,
    });
  const host = {
    api,
    data: { dir, path: (n: string) => join(dir, n) },
    log: { info() {}, warn: (what: string) => void warns.push(what), error() {} },
    windows: {
      post: (_id: string, data: unknown) => (posts.push(data), true),
      onMessage: (_id: string, fn: (d: unknown) => void) => ((onMsg = fn), () => {}),
      onClosed: (_id: string, fn: () => void) => ((onClose = fn), () => {}),
    },
    games,
    // 1.25 的主线回她实际说了什么；旧的回 undefined
    pet: { react: (r: PluginReaction) => (reacts.push(r), talk ? { said: r.say, via: "line", shown: true, spoken: true } : undefined) },
    notifications: { addSource: (src: PluginSource) => void sources.push(src) },
    diary: { count: (l: string) => void diary.push(l) },
    ...(withDeeds ? { deeds: { report: (d: PluginDeed) => (deeds.push(d), "recorded" as const) } } : {}),
    ...(deedProxy ? { deeds: new Proxy({}, { get: (_t, k) => (...a: unknown[]) => (deedCalls.push([String(k), ...a]), "recorded") }) } : {}),
    problems: { report: (key: string, text: string) => void problems.push(`${key}: ${text}`), clear: () => {} },
    place: () => place,
    weather: weatherOk
      ? { now: () => weatherNow, onChange: (fn: (w: PluginWeatherNow | null) => void) => (weatherFns.add(fn), () => void weatherFns.delete(fn)) }
      : { now: noWeather, onChange: noWeather },
    // 插件不碰长期记忆：碰了就记下来（测试查它一直是空的）
    memory: new Proxy({}, { get: (_t, k) => (...a: unknown[]) => void memTouched.push([String(k), ...a]) }),
  } as unknown as CirraHost;
  activate(host, { rng: () => 0, ...(now ? { now } : {}), ...(saveFile ? { saveFile } : {}), ...(saveAs ? { saveAs } : {}), ...(debug !== undefined ? { debug } : {}) });
  const page = (m: unknown) => onMsg(m);
  return {
    dir,
    sources,
    posts,
    reacts,
    records,
    rounds,
    diary,
    deeds,
    deedCalls,
    memTouched,
    calls,
    contexts,
    warns,
    problems,
    order,
    throwTalk: (msg: string) => void (talkError = msg),
    level: () => level,
    start: (how: PluginGameStart) => onStart(how),
    page,
    chat: (e: PluginGameChat) => onChat(e),
    openRecord: (id: string) => onOpen(id),
    /** 关小窗。 */
    close: () => onClose(),
    /** 天气（城市）变了：主线叫 weather.onChange。 */
    setWeather(w: PluginWeatherNow | null, p: PluginPlace | null = place) {
      weatherNow = w;
      place = p;
      for (const fn of weatherFns) fn(w);
    },
    weatherListeners: () => weatherFns.size,
    /** 开一局（你执黑、认真）。 */
    begin: (o: Record<string, unknown> = {}) => page({ type: "game-start", game: "gomoku", level: "normal", mode: "play", herColor: "white", by: "page", ...o }),
    /** 下前 n 手（§3.1 那一局），每一手的分析也报上。 */
    play: (n: number, from = 0) => {
      for (let k = from; k < n; k++) {
        page({ type: "move", turn: k + 1, cell: GAME[k], by: k % 2 ? "her" : "you" });
        page({ type: "ply", ply: PLIES[k] });
      }
    },
    index: () => JSON.parse(readFileSync(join(dir, "records", "index.json"), "utf8")).rows,
  };
}

const end = (over: Partial<Record<string, unknown>> = {}) => ({
  type: "game-end",
  game: "gomoku",
  level: "normal",
  mode: "play",
  result: "you",
  resigned: false,
  moves: 41,
  yourMoves: 21,
  undos: 0,
  herColor: "white",
  ...over,
});

describe("光影：城市和天气报给页面（src/sky.ts）", () => {
  it("ready 时报一次经纬度、天气种类；天气变了再报；关小窗不再听", () => {
    const f = fake();
    f.page({ type: "ready" });
    expect(f.posts.filter((p) => p.type === "sky")).toEqual([{ type: "sky", place: { lat: 30.27, lon: 120.16 }, weather: "rain" }]);
    expect(f.weatherListeners()).toBe(1);
    f.setWeather({ kind: "storm", code: 95, temp: 20, at: 1 });
    expect(f.posts.filter((p) => p.type === "sky").at(-1)).toEqual({ type: "sky", place: { lat: 30.27, lon: 120.16 }, weather: "storm" });
    // 城市清了：主线叫 onChange(null)
    f.setWeather(null, null);
    expect(f.posts.filter((p) => p.type === "sky").at(-1)).toEqual({ type: "sky", place: null, weather: null });
    // 再开一次 ready 不会挂两个
    f.page({ type: "ready" });
    expect(f.weatherListeners()).toBe(1);
    f.close();
    expect(f.weatherListeners()).toBe(0);
  });
  it("没给天气权限（调了出错）：照样报城市，天气是 null（页面当晴天）", () => {
    const f = fake({ weatherOk: false });
    f.page({ type: "ready" });
    expect(f.posts.filter((p) => p.type === "sky")).toEqual([{ type: "sky", place: { lat: 30.27, lon: 120.16 }, weather: null }]);
  });
});

describe("开局", () => {
  it("聊天里叫的：页面还没准备好先记着，ready 了再让它开；开局先说台词，同时叫 opening（不垫）", () => {
    const f = fake();
    f.start({ mode: "round", by: "chat" });
    expect(f.posts).toEqual([]);
    f.page({ type: "ready" });
    //  prefs 后面多一条 seals（封着的局，docs/board-games-ui.md U2）；游历三份（五子棋、象棋、围棋）
    // 「bond」后面跟一条 access（能不能用某样，src/access.ts；调试模式）
    expect(f.posts.map((p) => p.type)).toEqual(["stats", "bond", "access", "prefs", "sky", "seals", "journey", "journey", "journey", "mimic", "mimic", "mimic", "wager", "series", "album", "invite", "adapt", "adapt", "adapt", "left", "primer", "primer", "start"]);
    expect(f.posts[19]).toMatchObject({ available: true, left: { day: 78, dayMax: 100 } });
    f.begin({ by: "chat", level: "hard", herColor: "black" });
    // 开局只说一句：不先说台词，叫 opening，台词 open-chat 当退路
    expect(f.reacts).toHaveLength(0);
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0].req).toMatchObject({ kind: "opening", turn: 0, filler: false, fallback: { kind: "open-chat", values: {} } });
    expect(f.calls[0].req.state).toContain("主人执白（O），她执黑（X） · 还没下，她先下");
    // 没有别的要提：rng 是 0，抽中了引一句诗（gufeng-refs.md §9.3，src/poem.ts）——候选写进事实；退路还是开局那句台词
    expect(f.calls[0].req.state).toContain("可以引一句诗");
    // 小窗里先是「在想」，她的话到了写上去
    expect(f.posts.filter((p) => p.type === "her").map((p) => !!p.thinking)).toEqual([true]);
  });

  it("开局只说一句：模型叫不了（退回台词）就说那句台词，不再多说", async () => {
    const f = fake();
    f.begin({ level: "hard" });
    expect(f.reacts).toHaveLength(0);
    f.calls[0].resolve({ status: "fallback", reason: "off", text: "全力以赴。" });
    await flush();
    const said = f.posts.filter((p) => p.type === "her" && p.done);
    expect(said.map((p) => p.text)).toEqual(["全力以赴。"]);
    expect(f.reacts).toHaveLength(0);
  });

  it("开局只说一句：没有 games.talk（旧主线、单独运行）说那句台词", () => {
    const f = fake({ talk: false });
    f.begin({ level: "hard" });
    expect(f.reacts.map((r) => r.line?.kind)).toEqual(["open-hard"]);
  });


  it("指导的开局台词；对局记录建好了", () => {
    const f = fake();
    f.begin({ mode: "guide" });
    expect(openLine(f)?.kind).toBe("open-guide");
    const rows = f.index();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ mode: "guide", you: "black", result: null });
    expect(f.posts.find((p) => p.type === "record-id")?.id).toBe(rows[0].id);
  });

  it("台词登记成通知来源「棋枰」，新的几种都在，变量照默认句子里用的", () => {
    const f = fake();
    const src = f.sources[0];
    expect(src.id).toBe("board-games");
    // 插件叫「棋枰」，五子棋的题叫「残局」
    expect(src.label).toBe("棋枰");
    expect(LINES.filter((l) => l.id.startsWith("puzzle-")).every((l) => l.label.startsWith("残局："))).toBe(true);
    expect(JSON.parse(readFileSync(join(__dirname, "..", "plugin.json"), "utf8"))).toMatchObject({ name: "棋枰", contributes: { windows: [{ title: "棋枰" }] } });
    expect(src.lines!.map((l) => l.id)).toEqual(LINES.map((l) => l.id));
    for (const id of ["you-blunder", "confirm", "hint-plain", "ask-plain", "ask-slow", "talk-tired", "open-guide"]) expect(src.lines!.map((l) => l.id)).toContain(id);
    for (const l of src.lines!) {
      expect(l).not.toHaveProperty("moment");
      for (const d of l.defaults) for (const v of d.match(/\{(\w+)\}/g) ?? []) expect(l.vars).toContain(v.slice(1, -1));
    }
  });

  it("页面开着时再叫：直接告诉页面", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.start({ mode: "free", by: "you" });
    expect(f.posts.at(-1)).toEqual({ type: "start", by: "you" });
  });
});

describe("下着棋", () => {
  it("每一手把局面推给主线（一行 + 全文）；完了给 null", () => {
    const f = fake();
    f.begin();
    f.play(3);
    const last = f.contexts.at(-1)!;
    expect(last.turn).toBe(3);
    expect(last.line).toMatch(/^在和主人下五子棋（对弈·认真），第 3 手，轮到她/);
    expect(last.full).toContain("走子：1.H8 2.H9 3.I7");
    expect(last.full).not.toContain("棋风笔记");
    f.page(end({ moves: 3 }));
    expect(f.contexts.at(-1)).toBeNull();
  });

  it("第 9 手大错：叫 moment（must），state 是 §3.1 那一段，台词 you-blunder；她说的记进对局记录", async () => {
    const f = fake();
    f.begin();
    f.calls[0].resolve({ status: "said", text: "又下天元？" });
    f.play(8);
    // 前面已经有大错（第 7 手 J6 没挡活三）：那几句说完、隔够 2 手，第 9 手的 must 才不降
    const earlier = f.calls.filter((c) => c.req.kind === "moment");
    expect(earlier.map((c) => c.req.turn)).toContain(7);
    expect(earlier[0].req.weight).toBe("must");
    for (const c of earlier) c.resolve({ status: "said", text: "嘿嘿。" });
    await flush();
    f.play(9, 8);
    const m = f.calls.find((c) => c.req.kind === "moment" && c.req.turn === 9)!;
    expect(m.req.weight).toBe("must");
    expect(m.req.fallback).toEqual({ kind: "you-blunder" });
    expect(m.req.state).toContain("这一手：F8，比最好的一手（J9）差 102 分 → 大错（没挡活三）");
    expect(m.req.event).toContain("大错（差 102 分，没挡活三）");
    // 关键时刻收到 32 字（src/voice.ts，她话要短）。
    // 对弈里再收到 24 字、只说短反应（一两句），不叫模型点出是什么错（指点局才讲）
    expect(m.req.maxChars).toBe(24);
    expect(m.req.style!.startsWith(PLAY_STYLE)).toBe(true);
    expect(m.req.style).not.toContain("点出是");
    // 一段段的字转给小窗
    m.req.onText!("欸——");
    expect(f.posts.at(-1)).toMatchObject({ type: "her", delta: "欸——", turn: 9 });
    m.resolve({ status: "said", text: "欸——横着那三个你没看见吗？" });
    await flush();
    expect(f.posts.filter((p) => p.type === "her" && p.done).at(-1)).toMatchObject({ text: "欸——横着那三个你没看见吗？", via: "model" });
    f.page(end({ result: "her", moves: 9 }));
    const id = f.index()[0].id;
    const rec = JSON.parse(readFileSync(join(f.dir, "records", `${id.slice(0, 4)}-${id.slice(4, 6)}`, `${id}.json`), "utf8"));
    expect(rec.moves).toHaveLength(9);
    expect(rec.moves[8]).toMatchObject({ cell: GAME[8], by: "you", score: -100, diff: 102 });
    expect(rec.talk.filter((t: { via: string }) => t.via === "model").map((t: { text: string }) => t.text)).toContain("欸——横着那三个你没看见吗？");
  });

  // 只收对弈里她自己开口的；指点局的关键时刻、对弈里你问的照旧
  it("指点局的关键时刻、对弈里你问的「这步怎么样」不加「只说短反应」、不压字数", () => {
    const f = fake();
    f.begin({ mode: "guide" });
    f.play(9);
    const ms = f.calls.filter((c) => c.req.kind === "moment");
    expect(ms.length).toBeGreaterThan(0);
    for (const c of ms) expect(c.req.style).not.toContain(PLAY_STYLE);
    const g = fake();
    g.begin();
    g.play(9);
    g.page({ type: "ask", text: "这步怎么样", preset: "this-move" });
    const a = g.calls.at(-1)!;
    expect(a.req.kind).toBe("asked");
    expect(a.req.style).not.toContain(PLAY_STYLE);
    expect(a.req.maxChars).toBe(60);
  });

  it("她的一句还没说完，你又下了一手：撤掉（出了字也撤：主线整句说完才冒气泡），小窗里的半句收掉", async () => {
    const f = fake();
    f.begin();
    f.play(9);
    const m = f.calls.filter((c) => c.req.kind === "moment").at(-1)!;
    expect(m.req.turn).toBe(9);
    // 主线先给一段空的（她在想），再出字
    m.req.onText!("");
    m.req.onText!("破绽");
    f.page({ type: "move", turn: 10, cell: GAME[9], by: "her" });
    expect(m.cancelled).toBe(false);
    f.page({ type: "move", turn: 11, cell: 0, by: "you" });
    expect(m.cancelled).toBe(true);
    await flush();
    expect(f.posts.filter((p) => p.type === "her" && p.done).at(-1)).toMatchObject({ text: null, dropped: true });
  });

  describe("解说跟上棋局（src/talk-pace.ts；假时钟）", () => {
    /** 一手一手下（双方），每手隔 gap 毫秒；分析跟着到（ply: false 先不报）。 */
    const setup = (gap: number) => {
      let t = Date.UTC(2026, 10, 24, 12);
      const f = fake({ now: () => t });
      f.begin();
      f.calls[0].resolve({ status: "said", text: "请。" });
      const step = (k: number, ply = true) => {
        t += gap;
        // GAME 只有 10 手：再往后下在角上
        f.page({ type: "move", turn: k + 1, cell: GAME[k] ?? k - 10, by: k % 2 ? "her" : "you" });
        if (ply && PLIES[k]) f.page({ type: "ply", ply: PLIES[k] });
      };
      const live = () => f.calls.filter((c) => c.req.kind === "moment" && !c.cancelled && !c.settled);
      return { f, step, live };
    };

    it("连下几手、她一句都没说完：同时只留最新的一句，旧的先撤再叫新的", async () => {
      const { f, step, live } = setup(6000);
      await flush();
      for (let k = 0; k < 11; k++) {
        step(k);
        expect(live().length).toBeLessThanOrEqual(1);
      }
      const moments = f.calls.filter((c) => c.req.kind === "moment");
      expect(moments.length).toBeGreaterThan(1);
      // 除了最后一句，前面的都撤了
      expect(moments.slice(0, -1).every((c) => c.cancelled)).toBe(true);
      expect(moments.at(-1)!.cancelled).toBe(false);
    });

    it("分析回来晚了（局面已经过了两手）：那一手不说", () => {
      const { f, step } = setup(6000);
      for (let k = 0; k < 8; k++) step(k);
      const before = f.calls.length;
      // 第 9 手（大错）的分析等到第 11 手下完才回来
      step(8, false);
      step(9, false);
      step(10, false);
      f.page({ type: "ply", ply: PLIES[8] });
      expect(f.calls.filter((c) => c.req.kind === "moment" && c.req.turn === 9)).toHaveLength(0);
      expect(f.calls.length).toBe(before);
      // 也不退回台词
      expect(f.reacts.some((r) => r.line?.kind?.startsWith("you-blunder"))).toBe(false);
    });

    it("下得快（你每手隔 3 秒）：大错不等模型，直接说台词；不叫 talk", () => {
      const { f, step } = setup(1500);
      for (let k = 0; k < 9; k++) step(k);
      expect(f.calls.filter((c) => c.req.kind === "moment" && c.req.turn === 9)).toHaveLength(0);
      expect(f.reacts.at(-1)?.line?.kind).toMatch(/^you-blunder/);
      expect(f.posts.filter((p) => p.type === "her" && p.done).at(-1)).toMatchObject({ kind: "you-blunder", via: "line" });
    });

    it("关键时刻只说一句：不垫（filler: false），这一手的台词当退路；叫的时候不先说台词", () => {
      const { f, step } = setup(6000);
      for (let k = 0; k < 9; k++) step(k);
      const m = f.calls.find((c) => c.req.kind === "moment" && c.req.turn === 9)!;
      expect(m.req.filler).toBe(false);
      expect(m.req.fallback).toMatchObject({ kind: expect.stringMatching(/^you-blunder/) });
      expect(f.reacts.filter((r) => /^you-blunder/.test(r.line?.kind ?? ""))).toEqual([]);
    });
  });

  it("过时的分析（悔过棋）不算", () => {
    const f = fake();
    f.begin();
    f.play(8);
    f.page({ type: "undo", left: 2, turn: 6 });
    const before = f.calls.length;
    f.page({ type: "ply", ply: PLIES[8] });
    expect(f.calls.length).toBe(before);
    // 悔棋（限了次数的那两档）说一次
    expect(f.reacts.at(-1)?.line?.kind).toBe("undo");
    f.page({ type: "undo", left: 1, turn: 4 });
    expect(f.reacts.filter((r) => r.line?.kind === "undo")).toHaveLength(1);
  });

  it("指导里拦一下：台词「确定吗？」（马上，不叫模型），一局最多 5 次", () => {
    const f = fake();
    f.begin({ mode: "guide" });
    for (let k = 0; k < 7; k++) f.page({ type: "confirm", cell: 110 });
    expect(f.reacts.filter((r) => r.line?.kind === "confirm")).toHaveLength(5);
  });
});

describe("你问的", () => {
  it("「这步怎么样」：kind asked，带你上一手的分差；回 rate 时把字还给小窗、不记", async () => {
    const f = fake();
    f.begin();
    f.play(9);
    f.page({ type: "ask", text: "这步怎么样", preset: "this-move" });
    const a = f.calls.at(-1)!;
    expect(a.req).toMatchObject({ kind: "asked", question: "这步怎么样" });
    expect(a.req.event).toContain("第 9 手 F8");
    expect(a.req.fallback).toEqual({ kind: "ask-plain", values: { why: "差 102 分，问题挺大" } });
    a.resolve({ status: "fallback", reason: "rate" });
    await flush();
    expect(f.posts.at(-1)).toMatchObject({ type: "slow", text: "这步怎么样", line: "慢些，我还在想上一句。" });
    f.page(end({ moves: 9 }));
    const id = f.index()[0].id;
    const rec = JSON.parse(readFileSync(join(f.dir, "records", `${id.slice(0, 4)}-${id.slice(4, 6)}`, `${id}.json`), "utf8"));
    expect(rec.talk.some((t: { who: string; via: string }) => t.who === "you" && t.via === "sidebar")).toBe(false);
  });

  it("你问的、她答的都记进这一局（侧边栏）", async () => {
    const f = fake();
    f.begin();
    f.play(2);
    f.page({ type: "ask", text: "  你觉得呢\u0007  " });
    const a = f.calls.at(-1)!;
    expect(a.req.question).toBe("你觉得呢");
    a.resolve({ status: "said", text: "还早呢。" });
    await flush();
    f.page(end({ moves: 2 }));
    expect(f.index()[0]).toMatchObject({ youAsked: 1 });
  });

  it("对弈（认真）里问「我下哪」：不给推荐，逗他一句", () => {
    const f = fake();
    f.begin();
    f.play(8);
    f.page({ type: "ask", text: "我该下哪" });
    const a = f.calls.at(-1)!;
    expect(a.req.style).toContain("对弈里不给提示");
    expect(a.req.state).not.toContain("推荐");
  });

  it("提示（指导）：kind hint，带推荐点；说不了话时台词是算法拼的一句", () => {
    const f = fake();
    f.begin({ mode: "guide" });
    f.play(8);
    f.page({ type: "ask", text: "提示", preset: "hint" });
    const h = f.calls.at(-1)!;
    expect(h.req.kind).toBe("hint");
    expect(h.req.event).toContain("推荐 J9（挡活三）");
    expect(h.req.fallback).toEqual({ kind: "hint-plain", values: { why: "J9 这里能挡住活三" } });
  });

  // 点了提示后她还在想，下完一手再点提示，不能把上一问读完再读新的
  it("再点一次提示：还没回完的上一问停掉（主线不再念），小窗里已经出的字留着；回完了的不动", async () => {
    const f = fake();
    f.begin({ mode: "guide" });
    f.play(8);
    f.page({ type: "ask", text: "提示", preset: "hint" });
    const first = f.calls.at(-1)!;
    first.req.onText!("J9 这里");
    f.page({ type: "ask", text: "提示", preset: "hint" });
    const second = f.calls.at(-1)!;
    expect(first.cancelled).toBe(true);
    expect(second.cancelled).toBe(false);
    await Promise.resolve();
    await Promise.resolve();
    // 被顶掉的那句：不 dropped（页面留着已经出的「J9 这里」）
    const done1 = f.posts.find((p) => p.type === "her" && p.done && p.id === f.posts.find((q) => q.type === "her" && q.delta === "J9 这里")!.id)!;
    expect(done1).toMatchObject({ text: null });
    expect(done1.dropped).toBeUndefined();
    // 回完了的上一问：再问不去停它
    second.resolve({ status: "said", text: "挡这里。" });
    await Promise.resolve();
    await Promise.resolve();
    f.page({ type: "ask", text: "我是不是要输了", preset: "losing" });
    expect(second.cancelled).toBe(false);
    expect(f.calls.at(-1)!.cancelled).toBe(false);
  });

  it("「为什么？」：讲的是还没落的那一手，局面里先摆上它", () => {
    const f = fake();
    f.begin({ mode: "guide" });
    f.play(8);
    f.page({ type: "ask", text: "为什么？", preset: "why", ply: PLIES[8] });
    const w = f.calls.at(-1)!;
    expect(w.req.kind).toBe("asked");
    expect(w.req.state).toContain("最后一手：主人 F8");
    expect(w.req.event).toContain("还没落子");
    expect(w.req.event).toContain("该下 J9");
  });

  it("今天的用完了：说一次「今天说太多啦」", async () => {
    const f = fake();
    f.begin();
    f.calls[0].resolve({ status: "fallback", reason: "day" });
    await flush();
    f.page({ type: "ask", text: "在吗" });
    f.calls.at(-1)!.resolve({ status: "fallback", reason: "day", text: "嗯……我在想" });
    await flush();
    expect(f.reacts.filter((r) => r.line?.kind === "talk-tired")).toHaveLength(1);
  });
});

describe("桌宠输入框、对话记录、设置", () => {
  it("桌面上问到棋的问答：记进这一局，侧边栏标「在桌面上问的」", () => {
    const f = fake();
    f.begin();
    f.play(6);
    f.chat({ id: "c1", question: "我是不是要赢了", answer: "还早呢，我横着这边你看了吗？", turn: 6, at: 1 });
    expect(f.posts.at(-1)).toEqual({ type: "chat", question: "我是不是要赢了", answer: "还早呢，我横着这边你看了吗？", turn: 6 });
    f.page(end({ moves: 6 }));
    expect(f.index()[0]).toMatchObject({ youAsked: 1 });
  });

  it("一局完了：round 带记录 id；对话记录里点「看这局」把那一局交给小窗", () => {
    const f = fake();
    f.begin();
    f.play(2);
    f.page(end({ moves: 2, result: "her" }));
    const id = f.index()[0].id;
    expect(f.rounds.at(-1)).toMatchObject({ recordId: id });
    f.openRecord(id);
    expect(f.posts.at(-1)).toMatchObject({ type: "open-record", id, record: { id, meta: { result: "her" } } });
    f.openRecord("20250101-000000-dead");
    expect(f.posts.at(-1)).toMatchObject({ type: "open-record", record: null });
  });

  it("以前的：列表、读一局、清掉", () => {
    const f = fake();
    f.begin();
    f.play(2);
    f.page(end({ moves: 2 }));
    f.page({ type: "records", offset: 0 });
    const list = f.posts.at(-1);
    expect(list).toMatchObject({ type: "records", offset: 0, total: 1 });
    f.page({ type: "record", id: list.rows[0].id });
    expect(f.posts.at(-1).record.moves).toHaveLength(2);
    f.page({ type: "clear-records" });
    expect(f.posts.at(-1)).toMatchObject({ type: "records", total: 1 });
  });

  it("话多话少：主线有就改主线的；没有的存在插件自己这边", () => {
    const f = fake();
    f.page({ type: "talk-level", level: "quiet" });
    expect(f.level()).toBe("quiet");
    const g = fake({ talk: false });
    g.page({ type: "talk-level", level: "chatty" });
    g.page({ type: "ready" });
    expect(g.posts.find((p) => p.type === "prefs").talkLevel).toBe("chatty");
    expect(JSON.parse(readFileSync(join(g.dir, "prefs.json"), "utf8")).talkLevel).toBe("chatty");
  });

  it("存设置不再每次推三条「学你」：没变的不推，页面打开时照样推全", () => {
    const f = fake();
    f.page({ type: "ready" });
    const mimics = () => f.posts.filter((p) => p.type === "mimic").length;
    const before = mimics();
    expect(before).toBeGreaterThanOrEqual(3);
    f.page({ type: "prefs", prefs: { collapsed: true } });
    f.page({ type: "prefs", prefs: { tab: "settings" } });
    expect(mimics()).toBe(before);
    f.page({ type: "ready" });
    expect(mimics()).toBeGreaterThanOrEqual(before + 3);
  });

  it("偏好（收没收起、哪一页、玩法）存在插件数据里", () => {
    const f = fake();
    f.page({ type: "prefs", prefs: { collapsed: true, tab: "settings", mode: "guide", junk: 1 } });
    expect(JSON.parse(readFileSync(join(f.dir, "prefs.json"), "utf8"))).toMatchObject({ collapsed: true, tab: "settings", mode: "guide" });
  });
});

describe("主线 talk 抛错（这一局还没开始、聊天接口没接上）", () => {
  it("退回台词，不卡这一手", async () => {
    const f = fake();
    f.begin();
    f.throwTalk("这一局还没开始（onStart 之后才能 talk）");
    f.play(9);
    await flush();
    expect(f.reacts.map((r) => r.line?.kind)).toContain("you-blunder");
    expect(f.warns.some((w) => w.includes("叫她说话没叫成"))).toBe(true);
  });
});

describe("主线没有 games.talk（比 1.25 旧的 Cirra）", () => {
  it("值得说的时候说台词，小窗里照写；不报错", async () => {
    const f = fake({ talk: false });
    f.page({ type: "ready" });
    expect(f.posts.find((p) => p.type === "left")).toMatchObject({ available: false, left: { ready: false } });
    f.begin();
    f.play(9);
    await flush();
    const kinds = f.reacts.map((r) => r.line?.kind);
    expect(kinds).toContain("you-blunder");
    const said = f.reacts.find((r) => r.line?.kind === "you-blunder")!.say;
    expect(f.posts.filter((p) => p.type === "her" && p.done && p.text).map((p) => p.text)).toContain(said);
    f.page(end({ moves: 9, result: "her" }));
    expect(f.rounds.at(-1)).toEqual({ summary: expect.any(String) });
  });

  // 单独运行（docs/standalone.md §13）：只在 Cirra 里才对的话不说
  it("启蒙卡住：说台词（象棋、围棋各一组，一课一次）", () => {
    const f = fake({ talk: false });
    f.page({ type: "ready" });
    f.page({ type: "primer-open", game: "xiangqi", lesson: "ma", restart: false, puzzle: 0 });
    f.page({ type: "primer-stuck", game: "xiangqi", lesson: "ma", id: "xq-ma-1" });
    f.page({ type: "primer-stuck", game: "xiangqi", lesson: "ma", id: "xq-ma-2" });
    expect(f.reacts.filter((r) => r.line?.kind === "primer-stuck")).toHaveLength(1);
    const said = f.reacts.find((r) => r.line?.kind === "primer-stuck")!.say!;
    expect(LINES.find((l) => l.id === "primer-stuck")!.defaults).toContain(said);
    expect(f.posts.filter((p) => p.type === "her" && p.done && p.text).map((p) => p.text)).toContain(said);
    const g = fake({ talk: false });
    g.page({ type: "ready" });
    g.page({ type: "primer-open", game: "go", lesson: "qi", restart: false, puzzle: 0 });
    g.page({ type: "primer-stuck", game: "go", lesson: "qi", id: "go-qi-1" });
    expect(g.reacts.map((r) => r.line?.kind)).toContain("primer-stuck-go");
  });

  it("Cirra 里（给了 spawn）：没填过 Pikafish 时开窗不报引擎（照旧）；报的时候 programs 是 true", () => {
    const f = fake();
    f.page({ type: "ready" });
    expect(f.posts.filter((p) => p.type === "xq-engine")).toEqual([]);
    f.page({ type: "xq-engine-find" });
    expect(f.posts.filter((p) => p.type === "xq-engine").at(-1)).toMatchObject({ programs: true });
  });

  it("棋缘藏着：开局不说「到了新的一段」、新得、旧事（docs/standalone.md §15）；同一份存档在 Cirra 里照说", () => {
    const files = { "bond.json": JSON.stringify({ ...emptyBond(), stage: 2, points: 80 }) };
    const g = fake({ files });
    g.page({ type: "ready" });
    g.begin();
    expect(g.calls.filter((c) => c.req.kind === "opening").map((c) => (c.req.fallback as { kind?: string } | undefined)?.kind)).toContain("bond-stage-2");
    const f = fake({ talk: false, files });
    f.page({ type: "ready" });
    expect(f.posts.filter((p) => p.type === "access").at(-1).access).toMatchObject({ hidden: true, real: 2, stage: 0 });
    f.begin();
    expect(f.reacts.map((r) => r.line?.kind).filter((k) => /^(bond-|unlock-|invite-|wager-)/.test(k ?? ""))).toEqual([]);
    // 那一段没说，记着（接上模型再说）
    expect(JSON.parse(readFileSync(join(f.dir, "bond.json"), "utf8")).told).toBe(0);
  });

  it("关小窗以后不在「桌面上」提那一盘", () => {
    vi.useFakeTimers();
    try {
      const f = fake({ talk: false });
      f.page({ type: "ready" });
      f.begin();
      f.page(end({ moves: 9, result: "you" }));
      const before = f.reacts.length;
      f.close();
      vi.advanceTimersByTime(60 * 60_000);
      expect(f.reacts.length).toBe(before);
      expect(f.reacts.map((r) => r.line?.kind).filter((k) => k?.startsWith("after-"))).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("存档导出、导入（docs/standalone.md §16）", () => {
  it("桌面版（给了 saveAs）：存档导出弹另存为，回你选的文件夹和文件名；取消了说没存；exports 里照样有", async () => {
    let answer: { dir: string; names: string[] } | null = { dir: "C:\\Users\\me\\Documents", names: ["棋枰存档-换了名.json"] };
    const asked: string[] = [];
    const f = fake({ saveAs: async (files) => (asked.push(...files.map(([n]) => n)), answer) });
    f.page({ type: "ready" });
    f.page({ type: "saves-export" });
    await flush();
    const ex = f.posts.filter((p) => p.type === "saves-exported").at(-1);
    expect(ex).toMatchObject({ how: "saved", where: "C:\\Users\\me\\Documents", name: "棋枰存档-换了名.json" });
    expect(asked[0]).toMatch(/^棋枰存档-\d{4}-\d{2}-\d{2}\.json$/);
    expect(existsSync(join(f.dir, "exports", asked[0]))).toBe(true);
    answer = null;
    f.page({ type: "saves-export" });
    await flush();
    expect(f.posts.filter((p) => p.type === "saves-exported").at(-1)).toMatchObject({ how: "unsaved", name: asked[1] });
  });

  it("Cirra 里：导出写进 exports；导入查过放着，重开（再 activate）时换上、说一声；不对的不收", () => {
    const f = fake({ files: { "prefs.json": JSON.stringify({ tab: "settings" }) } });
    f.page({ type: "ready" });
    f.page({ type: "saves-export" });
    const ex = f.posts.filter((p) => p.type === "saves-exported").at(-1);
    expect(ex).toMatchObject({ how: "folder", name: expect.stringMatching(/^棋枰存档-\d{4}-\d{2}-\d{2}\.json$/) });
    const text = readFileSync(join(f.dir, "exports", ex.name), "utf8");
    expect(JSON.parse(text).files["prefs.json"]).toContain("settings");
    // 不对的
    f.page({ type: "saves-import", text: "{}" });
    expect(f.posts.filter((p) => p.type === "saves-imported").at(-1)).toMatchObject({ error: expect.stringContaining("不是棋枰") });
    // 换一份：停在「对手」那一页
    const pack = JSON.parse(text);
    pack.files["prefs.json"] = JSON.stringify({ tab: "ai" });
    f.page({ type: "saves-import", text: JSON.stringify(pack) });
    expect(f.posts.filter((p) => p.type === "saves-imported").at(-1)).toMatchObject({ when: "restart" });
    // 还没换（插件开着）
    expect(readFileSync(join(f.dir, "prefs.json"), "utf8")).toContain("settings");
    // 重开：换上，页面那边说一声
    const g = fake({ dir: f.dir });
    g.page({ type: "ready" });
    expect(g.posts.find((p) => p.type === "prefs").prefs.tab).toBe("ai");
    expect(g.posts.filter((p) => p.type === "saves-applied")).toEqual([{ type: "saves-applied", files: expect.any(Number), backup: expect.stringMatching(/^backups\//) }]);
    expect(existsSync(join(f.dir, "import-pending.json"))).toBe(false);
  });
});

describe("结束、胜负", () => {
  it("结束：胜负存下来、报成绩、小结交代给她、每日小结 +1、棋风笔记记一局", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.begin();
    f.page(end());
    f.begin();
    f.page(end({ result: "you", yourMoves: 15 }));
    expect(f.records).toEqual([
      { name: "最长连胜", value: 1, better: "higher", unit: "局" },
      { name: "最快赢她", value: 21, better: "lower", unit: "手" },
      { name: "最长连胜", value: 2, better: "higher", unit: "局" },
      { name: "最快赢她", value: 15, better: "lower", unit: "手" },
    ]);
    expect(f.rounds[1].summary).toContain("2 连胜");
    expect(f.diary).toEqual(["棋枰", "棋枰"]);
    const saved = loadStats(join(f.dir, "stats.json"));
    expect(saved.levels.normal.you).toBe(2);
    expect(saved.bestStreak).toBe(2);
    expect(JSON.parse(readFileSync(join(f.dir, "style.json"), "utf8")).games).toHaveLength(2);
  });

  it("指导局不算成绩，胜负另记一栏", () => {
    const f = fake();
    f.begin({ mode: "guide" });
    f.page(end({ mode: "guide" }));
    expect(f.records).toEqual([]);
    expect(loadStats(join(f.dir, "stats.json")).guide.you).toBe(1);
    expect(f.rounds[0].summary).toContain("五子棋（指点）");
  });

  it("没有「棋缘的大事写进她的长期记忆」：老 prefs.json 里开着也不沿用，下几局不碰长期记忆", () => {
    const f = fake({ files: { "prefs.json": JSON.stringify({ memory: true }) } });
    f.page({ type: "ready" });
    expect([...f.posts].reverse().find((p) => p.type === "prefs").prefs).not.toHaveProperty("memory");
    f.page({ type: "prefs", prefs: { memory: true } });
    f.page({ type: "memory-remove" });
    for (let k = 0; k < 3; k++) {
      f.begin();
      f.page(end());
    }
    expect(existsSync(join(f.dir, "style.json"))).toBe(true);
    expect(f.memTouched).toEqual([]);
    expect(f.posts.some((p) => p.type === "memory")).toBe(false);
  });

  it("悔过棋的不算「最快赢她」；让着你那档不报成绩、不算连胜", () => {
    const f = fake();
    f.page(end({ undos: 1 }));
    expect(f.records.map((r) => r.name)).toEqual(["最长连胜"]);
    f.page(end({ level: "easy" }));
    expect(f.records).toHaveLength(1);
  });

  it("她赢了连胜清零；认输算她赢", () => {
    const s = emptyStats();
    tally(s, parse(end())! as never);
    tally(s, parse(end({ result: "her", resigned: true }))! as never);
    expect(s.streak).toBe(0);
    expect(s.bestStreak).toBe(1);
    expect(s.levels.normal.her).toBe(1);
    expect(endKind(parse(end({ result: "her", resigned: true }))! as never)).toBe("resign");
    expect(endKind(parse(end({ level: "hard" }))! as never)).toBe("you-won-hard");
  });

  it("小结：写清是哪一档、主人执什么、谁赢的，最多 80 字", () => {
    const s = emptyStats();
    expect(summary(parse(end())! as never, s)).toBe("五子棋（认真）：主人执黑，下到第 41 手连五，赢了你");
    expect(summary(parse(end({ result: "her", herColor: "black", undos: 2 }))! as never, s)).toBe("五子棋（认真）：主人执白，第 41 手被你连五，你赢了（悔棋 2 次）");
    expect(summary(parse(end({ result: "draw" }))! as never, s).length).toBeLessThanOrEqual(80);
  });

  it("坏了的 stats.json 从头算", () => {
    const f = fake();
    const file = join(f.dir, "stats.json");
    writeFileSync(file, "{坏的");
    expect(loadStats(file)).toEqual(emptyStats());
    expect(readFileSync(file, "utf8")).toBe("{坏的");
  });

  it("胜负、设置、棋风笔记、象棋引擎的设置坏了：放到一边、各 ⚠ 一行，再存不盖掉原来那份", () => {
    const f = fake({ files: { "stats.json": "{坏的", "prefs.json": "{也坏", "style.json": "[坏", "engine.json": "坏" }, now: () => 1234 });
    for (const [key, name] of [["stats", "stats.json"], ["prefs", "prefs.json"], ["style", "style.json"], ["engine", "engine.json"]]) {
      expect(f.problems.some((t) => t.startsWith(`${key}: `) && t.includes(`（${name}）读不出来`))).toBe(true);
      expect(existsSync(join(f.dir, name))).toBe(false);
    }
    expect(readFileSync(join(f.dir, "stats.json.bad-1234"), "utf8")).toBe("{坏的");
    expect(readFileSync(join(f.dir, "prefs.json.bad-1234"), "utf8")).toBe("{也坏");
    // 之后照常存：新的一份是好的，放到一边的那份还在
    f.start({ mode: "free", by: "you" });
    f.page({ type: "ready" });
    f.page({ type: "prefs", prefs: { level: "easy" } });
    expect(JSON.parse(readFileSync(join(f.dir, "prefs.json"), "utf8")).level).toBe("easy");
    expect(readFileSync(join(f.dir, "prefs.json.bad-1234"), "utf8")).toBe("{也坏");
    expect(readdirSync(f.dir).filter((n) => n.endsWith(".tmp"))).toEqual([]);
  });

  it("好的、没有的老文件不动、不 ⚠", () => {
    const f = fake({ files: { "prefs.json": JSON.stringify({ level: "hard" }) } });
    expect(f.problems).toEqual([]);
    expect(readdirSync(f.dir).filter((n) => n.includes(".bad-"))).toEqual([]);
    expect(JSON.parse(readFileSync(join(f.dir, "prefs.json"), "utf8")).level).toBe("hard");
  });
});

describe("页面发来的照外来的数据查", () => {
  it("不对的丢掉，越界的截住", () => {
    expect(parse(null)).toBeNull();
    expect(parse({ type: "game-end", game: "chess", level: "normal", result: "you", moves: 1, yourMoves: 1, undos: 0, herColor: "white" })).toBeNull();
    expect(parse(end({ level: "insane" }))).toBeNull();
    expect(parse(end({ moves: "lots" }))).toBeNull();
    expect(parse(end({ moves: 9999 }))).toMatchObject({ moves: 225 });
    expect(parse({ type: "move", turn: 1, cell: 225, by: "you" })).toBeNull();
    expect(parse({ type: "move", turn: 1, cell: 112, by: "me" })).toBeNull();
    expect(parse({ type: "ply", ply: { ...PLIES[0], cell: -1 } })).toBeNull();
    expect(parse({ type: "ply", ply: { ...PLIES[0], score: 500, label: "magic" } })).toMatchObject({ ply: { score: 100, label: "build" } });
    expect(parse({ type: "ask", text: "" })).toBeNull();
    expect(parse({ type: "ask", text: "x".repeat(500) })).toMatchObject({ text: "x".repeat(200) });
    expect(parse({ type: "record", id: "x".repeat(65) })).toBeNull();
    expect(parse({ type: "talk-level", level: "loud" })).toBeNull();
    expect(cleanText("a\u0000b\n")).toBe("a b");
  });

  it("你问的怎么说：局势、这步、普通的话", () => {
    const view = { mode: "play" as const, level: "easy" as const, you: "black" as const, moves: GAME.slice(0, 9), plies: PLIES.slice(0, 9) as never };
    expect(askText("losing", "我是不是要输了", view).event).toContain("局势对她有利（她必胜）");
    expect(askText(undefined, "吃饭了吗", view)).toMatchObject({ kind: "asked", recommend: true });
  });

  it("台词：每句不超过 30 字，变量都填上", () => {
    for (const kind of LINES) {
      for (const d of kind.defaults) {
        const filled = d.replace(/\{(\w+)\}/g, "225");
        expect(filled.length, d).toBeLessThanOrEqual(30);
        for (const v of d.match(/\{(\w+)\}/g) ?? []) expect(kind.vars, d).toContain(v.slice(1, -1));
      }
    }
    // 台词是短的：带 {moves} 的那句在熟识、棋友那档（she-won-1），照样查变量填上
    expect(pickLine("she-won-1", { moves: 33 }, () => 0.5)!.say).toBe("33 手，承让。");
    expect(pickLine("nope")).toBeNull();
  });
});

describe("复盘（§3.6）", () => {
  /** 下完 §3.1 那一局的前 10 手，她赢（认输）；回记录 id。 */
  function played() {
    const f = fake();
    f.page({ type: "ready" });
    f.begin();
    f.play(10);
    f.page(end({ moves: 10, result: "her", resigned: true, yourMoves: 5 }));
    return { f, id: f.index()[0].id as string };
  }

  it("一局完了先叫 ending 再 round（主线 round 会收掉这一局的对话）", () => {
    const { f } = played();
    expect(f.order.indexOf("talk:ending")).toBeGreaterThanOrEqual(0);
    expect(f.order.indexOf("talk:ending")).toBeLessThan(f.order.indexOf("round"));
  });

  it("讲一个转折点：kind review、最多 120 字、局面停在那一手、只在小窗；讲过的存进记录，再要不叫模型", async () => {
    const { f, id } = played();
    f.page({ type: "view", live: false });
    const n = f.calls.length;
    f.page({ type: "review-say", id, turn: 9, kind: "bad", plies: [PLIES[8], PLIES[9]], points: [] });
    expect(f.calls).toHaveLength(n + 1);
    const req = f.calls[n].req;
    expect(req).toMatchObject({ kind: "review", turn: 9, maxChars: 120, fallback: { kind: "review-plain" } });
    expect(req.state).toContain("第 9 手刚下完");
    expect(req.state).toContain("她接下来：J9");
    expect(req.state).not.toContain("10.J9");
    expect(req.event).toContain("讲第 9 手");
    expect(req.event).toContain("该下 J9");
    expect(req.windowOnly).toBeUndefined(); // review 默认只在小窗里
    expect(f.posts.at(-1)).toMatchObject({ type: "review-her", id, turn: 9, thinking: true });
    f.calls[n].resolve({ status: "said", text: "就是这里：横着那三个你没挡。" });
    await flush();
    expect(f.posts.filter((p) => p.type === "review-her").at(-1)).toMatchObject({ id, turn: 9, done: true, text: "就是这里：横着那三个你没挡。", via: "model" });
    f.page({ type: "records", offset: 0 });
    expect(f.posts.at(-1).rows[0].reviewed).toBe(true);
    // 再要一次（关掉复盘再开）：不再叫
    f.page({ type: "review-say", id, turn: 9, kind: "bad", plies: [PLIES[8]], points: [] });
    expect(f.calls).toHaveLength(n + 1);
    expect(f.posts.at(-1)).toMatchObject({ type: "review-her", turn: 9, done: true, text: "就是这里：横着那三个你没挡。", cached: true });
    f.page({ type: "record", id });
    expect(f.posts.at(-1).record.review).toEqual({ points: { 9: "就是这里：横着那三个你没挡。" } });
  });

  it("总评：转折点一串写进 event，带棋风笔记；存成 summary", async () => {
    const { f, id } = played();
    const n = f.calls.length;
    f.page({
      type: "review-say",
      id,
      turn: 0,
      kind: "sum",
      plies: [PLIES[8], PLIES[9]],
      points: [
        { turn: 9, kind: "bad" },
        { turn: 10, kind: "near" },
        { turn: 3, kind: "bad" }, // 没给那一手的分析：不写
      ],
    });
    const req = f.calls[n].req;
    expect(req.kind).toBe("review");
    expect(req.event).toContain("有 2 个转折点");
    expect(req.event).toContain("第 9 手 F8 大错");
    expect(req.event).toContain("第 10 手她 J9");
    expect(req.state).toContain("主人认输，她赢了");
    expect(req.state).toContain("棋风笔记");
    f.calls[n].resolve({ status: "said", text: "这局输在第 9 手。" });
    await flush();
    f.page({ type: "record", id });
    expect(f.posts.at(-1).record.review.summary).toBe("这局输在第 9 手。");
  });

  it("叫不了模型：回算法那一句，不存（明天还能叫）；太快了回 rate", async () => {
    const { f, id } = played();
    const n = f.calls.length;
    f.page({ type: "review-say", id, turn: 9, kind: "bad", plies: [PLIES[8]], points: [] });
    f.calls[n].resolve({ status: "fallback", reason: "day", text: "第 9 手" });
    await flush();
    const said = f.posts.filter((p) => p.type === "review-her").at(-1);
    expect(said).toMatchObject({ done: true, text: null, reason: "day" });
    expect(said.plain).toBe("第 9 手：没挡活三，差 102 分；该下 J9（挡活三）。");
    f.page({ type: "review-say", id, turn: 9, kind: "bad", plies: [PLIES[8]], points: [] });
    expect(f.calls).toHaveLength(n + 2);
    f.calls[n + 1].resolve({ status: "fallback", reason: "rate" });
    await flush();
    expect(f.posts.filter((p) => p.type === "review-her").at(-1)).toMatchObject({ reason: "rate", line: "慢些，我还在想上一句。" });
  });

  it("换了一步、问了新的：还没出字的那句撤掉；出了字的不撤", async () => {
    const { f, id } = played();
    const n = f.calls.length;
    f.page({ type: "review-say", id, turn: 9, kind: "bad", plies: [PLIES[8]], points: [] });
    f.page({ type: "review-stop" });
    expect(f.calls[n].cancelled).toBe(true);
    await flush();
    expect(f.posts.filter((p) => p.type === "review-her").at(-1)).toMatchObject({ turn: 9, reason: "cancelled" });
    f.page({ type: "review-say", id, turn: 10, kind: "near", plies: [PLIES[9]], points: [] });
    f.calls[n + 1].req.onText?.("我");
    f.page({ type: "review-ask", id, turn: 10, text: "为什么定了", kind: "near", plies: [PLIES[9]] });
    expect(f.calls[n + 1].cancelled).toBe(false);
    expect(f.calls[n + 2].req).toMatchObject({ kind: "review", question: "为什么定了", turn: 10 });
    expect(f.calls[n + 2].req.event).toContain("转折点：她快赢了");
  });

  it("不对的不讲：分析和记录对不上、种类不对、记录没了", () => {
    const { f, id } = played();
    const n = f.calls.length;
    f.page({ type: "review-say", id, turn: 9, kind: "bad", plies: [{ ...PLIES[8], cell: 0 }], points: [] });
    expect(f.posts.at(-1)).toMatchObject({ type: "review-her", reason: "bad" });
    f.page({ type: "review-say", id, turn: 10, kind: "bad", plies: [PLIES[9]], points: [] }); // 她的手不是「你大错」
    expect(f.posts.at(-1)).toMatchObject({ reason: "bad" });
    f.page({ type: "review-say", id: "20250101-000000-dead", turn: 9, kind: "bad", plies: [PLIES[8]], points: [] });
    expect(f.posts.at(-1)).toMatchObject({ reason: "gone" });
    expect(f.calls).toHaveLength(n);
    expect(parse({ type: "review-say", id, turn: 9, kind: "huh", plies: [] })).toBeNull();
    expect(parse({ type: "review-ask", id, turn: 9, text: "  " })).toBeNull();
  });

  it("从这里接着下：指导、不进记录、不算成绩、不交代给她；局面接着那几手", () => {
    const { f } = played();
    const rows = f.index().length;
    const rounds = f.rounds.length;
    const stats = readFileSync(join(f.dir, "stats.json"), "utf8");
    const calls = f.calls.length;
    f.begin({ from: GAME.slice(0, 8), mode: "play" });
    expect(f.reacts.at(-1)?.line?.kind).toBe("try-open");
    expect(f.calls).toHaveLength(calls); // 不叫开局那一句
    expect(f.contexts.at(-1)?.line).toContain("指点");
    expect(f.contexts.at(-1)?.line).toContain("第 8 手");
    // 第 9 手换成 J9
    f.page({ type: "move", turn: 9, cell: GAME[9], by: "you" });
    f.page({ type: "ask", text: "这步怎么样", preset: "this-move" });
    f.calls.at(-1)!.resolve({ status: "said", text: "挡得好。" });
    f.page(end({ moves: 9, mode: "guide", result: "you" }));
    expect(f.index()).toHaveLength(rows);
    expect(f.rounds).toHaveLength(rounds);
    expect(readFileSync(join(f.dir, "stats.json"), "utf8")).toBe(stats);
    expect(f.order.filter((o) => o === "talk:ending")).toHaveLength(1);
    expect(parse({ type: "game-start", game: "gomoku", level: "normal", herColor: "white", from: [1, 1] })).toBeNull();
    expect(parse({ type: "game-start", game: "gomoku", level: "normal", herColor: "white", from: [1, 2] })).toMatchObject({ mode: "guide", from: [1, 2] });
  });
});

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
    expect(f.rounds[0].summary).toBe("围棋 9 路（认真）：主人执黑，61 手，数子主人胜 2¾ 子（5.5 目）；她记下了：主人第一次在「认真」赢她");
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

describe("聊天里说了哪种棋（接口 1.27 的 tag）", () => {
  it("「来一盘围棋」开围棋；「下棋」、没有 tag 照上次的", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.start({ mode: "round", by: "chat", tag: "围棋" } as PluginGameStart);
    f.start({ mode: "round", by: "chat", tag: "下棋" } as PluginGameStart);
    f.start({ mode: "round", by: "you" });
    expect(f.posts.filter((p) => p.type === "start")).toEqual([{ type: "start", by: "chat", game: "go" }, { type: "start", by: "chat" }, { type: "start", by: "you" }]);
  });
  it("页面还没准备好：记着哪种，ready 了一起给", () => {
    const f = fake();
    f.start({ mode: "round", by: "chat", tag: "五子棋" } as PluginGameStart);
    f.page({ type: "ready" });
    expect(f.posts.find((p) => p.type === "start")).toEqual({ type: "start", by: "chat", game: "gomoku" });
  });
});

const MATE_9 = 30000 - 9;
describe("象棋（docs/xiangqi.md X1）", () => {
  const xqStart = (o: Record<string, unknown> = {}) => ({ type: "game-start", game: "xiangqi", level: "normal", mode: "play", herColor: "black", by: "page", handicap: "none", giver: "her", ...o });
  const iccsMove = (t: string) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7);
  const xqEnd = (o: Record<string, unknown> = {}) =>
    end({ game: "xiangqi", herColor: "black", moves: 41, yourMoves: 21, result: "you", reason: "mate", handicap: "none", giver: "her", herResigned: false, ...o });

  it("开局：先说台词，再叫一次 opening（X2，照围棋 G1）；给主线局面（turn 是回合数）；记录写象棋、你执红", () => {
    const f = fake();
    f.page(xqStart());
    expect(openLine(f)?.kind).toBe("xq-open-normal");
    expect(f.calls.map((c) => c.req.kind)).toEqual(["opening"]);
    expect(f.calls[0].req.state).toContain("棋枰 · 象棋 · 对弈（认真） · 主人执红（大写），她执黑（小写） · 还没走，轮到主人");
    expect(f.contexts.at(-1)).toMatchObject({ turn: 1 });
    expect(f.contexts.at(-1)!.line).toContain("在和主人下象棋（对弈·认真），第 1 回合，轮到主人");
    expect(f.index()[0]).toMatchObject({ game: "xiangqi", you: "red", result: null });
  });

  // 让子、让先的局，开局时的话里提一嘴；开局先写官话，再加她的开局话
  it("开局：小窗先写官话（谁先下挑一句），再等她那一句；让子、让先的局叫她提一嘴", () => {
    const lead = (f: { posts: any[] }) => f.posts.find((p) => p.type === "her" && p.kind === "opening" && p.thinking)?.lead;
    const style = (f: { calls: Call[] }) => f.calls.find((c) => c.req.kind === "opening")!.req.style ?? "";
    // 象棋：你执红先走
    const a = fake();
    a.page(xqStart({ handicap: "knight" }));
    expect(["开阵。", "请。"]).toContain(lead(a));
    expect(style(a)).toContain("让子局");
    // 让先：受让的一方执黑先走（她让你先：你执黑、你先走；她执红那一边让）
    const b = fake();
    b.page(xqStart({ handicap: "first", herColor: "red" }));
    expect(b.calls[0].req.event).toContain("她让主人先");
    expect(["开阵。", "请。"]).toContain(lead(b));
    expect(style(b)).toContain("让子局");
    // 不让子：不叫她提
    const c = fake();
    c.page(xqStart({}));
    expect(style(c)).not.toContain("让子局");
    // 五子棋：她执白，你先
    const m = fake();
    m.begin();
    expect(["请。", "请先。"]).toContain(lead(m));
    // 她那一句回来：done 也带着官话（页面接在后面）
    m.calls[0].resolve({ status: "said", text: "哼。" });
    return Promise.resolve().then(() => Promise.resolve()).then(() => {
      expect(m.posts.filter((p) => p.type === "her" && p.done).at(-1)).toMatchObject({ text: "哼。", lead: lead(m) });
    });
  });

  it("让子局：谁让谁、让什么的台词；记录带开局 FEN", () => {
    const f = fake();
    f.page(xqStart({ handicap: "knight" }));
    expect(openLine(f)).toEqual({ kind: "xq-open-hc-her", values: { what: "一匹马" } });
    const g = fake();
    g.page(xqStart({ handicap: "rookKnight", giver: "you", herColor: "red" }));
    expect(openLine(g)).toEqual({ kind: "xq-open-hc-you", values: { what: "一车一马" } });
    expect(g.index()[0]).toMatchObject({ game: "xiangqi", xqHandicap: "rookKnight", you: "black" });
  });

  it("每一步照规则自己走一遍：不合法、过时的不收；她将军说「将！」，隔几回合才再说", () => {
    const f = fake();
    // 她执红先走
    f.page(xqStart({ herColor: "red" }));
    f.page({ type: "xq-move", turn: 1, move: iccsMove("h2e2"), by: "her" });
    f.page({ type: "xq-move", turn: 2, move: iccsMove("h7e7"), by: "you" });
    // 不合法（炮隔两个子打）、轮错了、过时的：都不收
    f.page({ type: "xq-move", turn: 3, move: iccsMove("e2e9"), by: "her" });
    f.page({ type: "xq-move", turn: 3, move: iccsMove("e2e6"), by: "you" });
    f.page({ type: "xq-move", turn: 5, move: iccsMove("e2e6"), by: "her" });
    // 炮五进四：吃中卒、将军
    f.page({ type: "xq-move", turn: 3, move: iccsMove("e2e6"), by: "her" });
    expect(f.reacts.at(-1)!.line?.kind).toBe("xq-check");
    f.page(xqEnd({ moves: 3, result: "her", reason: "resign", resigned: true, herColor: "red" }));
    const rec = JSON.parse(readFileSync(join(f.dir, "records", f.index()[0].id.slice(0, 4) + "-" + f.index()[0].id.slice(4, 6), `${f.index()[0].id}.json`), "utf8"));
    expect(rec.meta).toMatchObject({ game: "xiangqi", you: "black", result: "her", reason: "resign", resigned: true });
    expect(rec.moves.map((m: { cell: number }) => m.cell)).toEqual([iccsMove("h2e2"), iccsMove("h7e7"), iccsMove("e2e6")]);
    // 页面越界的着法丢掉
    expect(parse({ type: "xq-move", turn: 1, move: 95, by: "you" })).toBeNull();
    expect(parse({ type: "xq-move", turn: 1, move: iccsMove("h2e2"), by: "you" })).toEqual({ type: "xq-move", turn: 1, move: iccsMove("h2e2"), by: "you" });
  });

  it("你将她，她也说一句：隔几回合才再说", () => {
    const f = fake();
    f.page(xqStart({ herColor: "red" }));
    f.page({ type: "xq-move", turn: 1, move: iccsMove("h2e2"), by: "her" });
    f.page({ type: "xq-move", turn: 2, move: iccsMove("h7e7"), by: "you" });
    f.page({ type: "xq-move", turn: 3, move: iccsMove("b0c2"), by: "her" });
    // 炮八平五后炮打中兵：隔着她的中炮将她的帅
    const n = f.reacts.length;
    f.page({ type: "xq-move", turn: 4, move: iccsMove("e7e3"), by: "you" });
    expect(f.reacts.length).toBe(n + 1);
    expect(f.reacts.at(-1)!.line?.kind).toBe("xq-checked");
  });

  it("走不了的台词：一局每种一次；求和她怎么答都有一句", () => {
    const f = fake();
    f.page(xqStart());
    f.page({ type: "xq-illegal", key: "knightLeg" });
    f.page({ type: "xq-illegal", key: "knightLeg" });
    f.page({ type: "xq-illegal", key: "rookBlocked" });
    expect(f.reacts.map((r) => r.line?.kind)).toEqual(["xq-knight-leg"]);
    f.page({ type: "xq-draw", phase: "ask", answer: "early" });
    f.page({ type: "xq-draw", phase: "ask", answer: "no" });
    f.page({ type: "xq-draw", phase: "offer" });
    f.page({ type: "xq-draw", phase: "decline" });
    expect(f.reacts.slice(1).map((r) => r.line?.kind)).toEqual(["xq-draw-early", "xq-draw-no", "xq-draw-offer", "xq-draw-on"]);
    expect(parse({ type: "xq-draw", phase: "ask" })).toBeNull();
  });

  it("一局完了：象棋另记胜负、报「象棋最长连胜」「最快将死她」、小结写清；悔过棋、让子的不算最快", () => {
    const f = fake();
    f.page(xqStart());
    f.page({ type: "xq-move", turn: 1, move: iccsMove("h2e2"), by: "you" });
    f.page(xqEnd({ yourMoves: 21 }));
    const stats = JSON.parse(readFileSync(join(f.dir, "stats.json"), "utf8"));
    expect(stats.xiangqi).toMatchObject({ levels: { normal: { you: 1, her: 0, draw: 0 } }, streak: 1, bestStreak: 1, fastestMate: 21 });
    expect(stats.levels.normal).toEqual({ you: 0, her: 0, draw: 0 });
    expect(f.records).toEqual([
      { name: "象棋最长连胜", value: 1, better: "higher", unit: "局" },
      { name: "最快将死她", value: 21, better: "lower", unit: "步" },
    ]);
    expect(endLineOf(f)?.kind).toBe("xq-you-won");
    expect(f.rounds[0].summary).toBe("象棋（认真）：主人执红，41 步，主人赢了（将死）；她记下了：主人第一次在「认真」赢她");
    expect(f.index()[0]).toMatchObject({ game: "xiangqi", result: "you" });
    const s = tally(tally(emptyStats(), parse(xqEnd({ undos: 1, yourMoves: 9 })) as never), parse(xqEnd({ handicap: "knight", yourMoves: 8 })) as never);
    expect(s.xiangqi!.fastestMate).toBeNull();
    const draw = parse(xqEnd({ result: "draw", reason: "rule60" })) as never;
    expect(endKind(draw)).toBe("xq-draw");
    expect(summary(parse(xqEnd({ result: "her", resigned: true, reason: "resign", handicap: "rook", level: "hard" })) as never, emptyStats())).toBe(
      "象棋（全力以赴，她让主人单车）：主人执红，41 步，主人认输，她赢了",
    );
  });

  // X2：页面报每一步前后两个局面的 raw，插件按自己的局面重拼分析
  const raw = (score: number, best: [string, number][] = [], mate = 0) => ({ score, mate, depth: 7, best: best.map(([t, sc]) => ({ move: iccsMove(t), score: sc })) });

  it("一个时刻只说一句：这一步走完已经说了「被将」，这一步的关键时刻（大错）不再叫她", () => {
    const f = fake();
    f.page(xqStart({ herColor: "red" }));
    f.page({ type: "xq-move", turn: 1, move: iccsMove("h2e2"), by: "her" });
    f.page({ type: "xq-move", turn: 2, move: iccsMove("h7e7"), by: "you" });
    f.page({ type: "xq-move", turn: 3, move: iccsMove("b0c2"), by: "her" });
    f.page({ type: "xq-move", turn: 4, move: iccsMove("e7e3"), by: "you" });
    expect(f.reacts.at(-1)!.line?.kind).toBe("xq-checked");
    // 第 4 步：推荐的不是它，走了以后她 +400 → 大错（must）
    f.page({ type: "xq-ply", turn: 4, before: raw(30, [["h9g7", 30]]), after: raw(400) });
    expect(f.calls.filter((c) => c.req.kind === "moment")).toEqual([]);
  });

  it("X2：报一步的分析 → 插件重拼、记分；你大错叫 moment（must，台词 you-blunder），state 是 §3.3 那一段；她的 raw 里不合法的候选丢掉", () => {
    const f = fake();
    f.page(xqStart());
    f.page({ type: "xq-move", turn: 1, move: iccsMove("a3a4"), by: "you" });
    f.page({ type: "xq-move", turn: 2, move: iccsMove("h7e7"), by: "her" });
    // 走之前推荐炮二平五 +30；你走的兵九进一不在候选里：用走了以后的分（她那边 +400）→ 损失 430
    f.page({ type: "xq-ply", turn: 1, before: raw(30, [["h2e2", 30], ["e9e8", 99]]), after: raw(400, [["h7e7", 400]]) });
    const m = f.calls.find((c) => c.req.kind === "moment")!;
    expect(m.req).toMatchObject({ weight: "must", fallback: { kind: "you-blunder" }, turn: 1 });
    expect(m.req.event).toContain("主人第 1 步 兵九进一 大错：损失 430 分");
    expect(m.req.state).toContain("主人上一步（第 1 步 兵九进一）");
    expect(m.req.state).toContain("接下来已经走了：她 炮8平5");
    // 对弈里不给推荐
    expect(m.req.state).not.toContain("推荐（轮到主人）");
    expect(f.contexts.at(-1)!.line).toContain("局势她大优");
    // 同一步再报一次不再叫
    f.page({ type: "xq-ply", turn: 1, before: raw(30, [["h2e2", 30]]), after: raw(400) });
    expect(f.calls.filter((c) => c.req.kind === "moment")).toHaveLength(1);
    // 越界的、不是对象的丢掉
    expect(parse({ type: "xq-ply", turn: 0, before: {} })).toBeNull();
    expect(parse({ type: "xq-ply", turn: 1, before: 3 })).toBeNull();
  });

  it("X2：侧边栏问「这步怎么样」照分析答；对弈里问走哪不给推荐", () => {
    const f = fake();
    f.page(xqStart());
    f.page({ type: "xq-move", turn: 1, move: iccsMove("h2e2"), by: "you" });
    f.page({ type: "xq-ply", turn: 1, before: raw(30, [["h2e2", 30], ["b2e2", 25]]), after: raw(-28, [["h7e7", -28]]) });
    f.page({ type: "ask", text: "这步怎么样" });
    const a = f.calls.find((c) => c.req.kind === "asked")!;
    expect(a.req.event).toContain("主人问他第 1 步怎么样。主人上一步（第 1 步 炮二平五）：架中炮；损失 0 分 → 没问题（就是最好的一手）");
    f.page({ type: "ask", text: "我该走哪" });
    expect(f.calls.at(-1)!.req.event).toContain("对弈里不给提示");
  });

  it("X2 指导：页面拦了一步 → 台词「确定吗？」、「为什么？」讲那一步；一局最多拦 5 次；指导局不算成绩", () => {
    const f = fake();
    f.page(xqStart({ mode: "guide", level: "easy" }));
    expect(f.calls[0].req.event).toContain("开了一局象棋指点");
    const confirm = { type: "xq-confirm", turn: 1, move: iccsMove("a3a4"), before: raw(30, [["h2e2", 30]]), after: raw(400, []) };
    f.page(confirm);
    expect(f.reacts.at(-1)!.line?.kind).toBe("confirm");
    f.page({ type: "ask", text: "为什么？", preset: "why" });
    const why = f.calls.at(-1)!.req;
    expect(why.event).toContain("主人想走第 1 步，还没落子。主人上一步（第 1 步 兵九进一）");
    expect(why.event).toContain("该走 炮二平五（架中炮）");
    for (let k = 0; k < 6; k++) f.page(confirm);
    expect(f.reacts.filter((r) => r.line?.kind === "confirm")).toHaveLength(5);
    f.page(xqEnd({ mode: "guide", level: "easy" }));
    const stats = JSON.parse(readFileSync(join(f.dir, "stats.json"), "utf8"));
    expect(stats.guide).toEqual({ you: 1, her: 0, draw: 0 });
    expect(stats.xiangqi).toBeUndefined();
    expect(f.records).toEqual([]);
    expect(f.rounds[0].summary).toContain("象棋（指点）");
  });

  it("指导局：照提示走的好棋她用老师的口气（不惊讶），文字里写明用了提示；不记仇和她笑你，只记师徒的事", () => {
    const f = fake();
    f.page(xqStart({ mode: "guide", level: "easy" }));
    // 第 1 步照她标的推荐走了：好棋那一条换成 you-followed
    f.page({ type: "xq-move", turn: 1, move: iccsMove("h2e2"), by: "you", help: ["hint", "followed", "bogus"] });
    expect(parse({ type: "xq-move", turn: 1, move: iccsMove("h2e2"), by: "you", help: ["hint", "bogus"] })).toMatchObject({ help: ["hint"] });
    f.page({ type: "xq-ply", turn: 1, before: raw(0, [["h2e2", 0]]), after: raw(-60, [["h7e7", -60]]) });
    expect(f.calls.filter((c) => c.req.kind === "moment")).toHaveLength(0); // 前 5 回合不算好棋
    expect(f.calls[0].req.state).toContain("棋枰 · 象棋 · 指点（她教主人：不抢着赢，坏棋会拦）");
    expect(guideEvents("xiangqi", { fixed: 1, hint: true, ownGood: true }, emptyLedger()).map((e) => e.text)).toEqual([
      "她拦下你一步坏棋，你改对了",
      "你照她的提示找到了杀",
      "你第一次没用提示，自己下出了好棋",
    ]);
  });

  it("X2 终局：叫 ending；棋缘记一局象棋、她记下的事写「步」；棋风笔记多一节 xiangqi（开局、常犯的错）", () => {
    const f = fake();
    f.page(xqStart());
    f.page({ type: "xq-move", turn: 1, move: iccsMove("h2e2"), by: "you" });
    f.page({ type: "xq-ply", turn: 1, before: raw(30, [["h2e2", 30]]), after: raw(-30, [["h7e7", -30]]) });
    f.page({ type: "xq-move", turn: 2, move: iccsMove("h9g7"), by: "her" });
    f.page({ type: "xq-move", turn: 3, move: iccsMove("a3a4"), by: "you" });
    f.page({ type: "xq-ply", turn: 3, before: raw(30, [["h0g2", 30]]), after: raw(MATE_9, [["h7h0", MATE_9]], 5) });
    f.page(xqEnd({ moves: 3, result: "her", reason: "resign", resigned: true, yourMoves: 2 }));
    expect(f.calls.map((c) => c.req.kind)).toContain("ending");
    expect(f.calls.find((c) => c.req.kind === "ending")!.req.event).toContain("一局象棋完了：主人认输，她赢了，一共 3 步（2 回合）；主人这局大错 1 次");
    const style = JSON.parse(readFileSync(join(f.dir, "style.json"), "utf8"));
    expect(style.xiangqi[0]).toMatchObject({ you: "red", result: "her", reason: "resign", blunders: 1, slips: ["mate"], opening: "center" });
    // 才 3 步：棋缘不算这局（太短）
    expect(existsSync(join(f.dir, "bond.json")) ? JSON.parse(readFileSync(join(f.dir, "bond.json"), "utf8")).played : 0).toBe(0);
  });

  it("聊天里「来一盘象棋」开象棋；偏好存下象棋那几项", () => {
    const f = fake();
    f.start({ mode: "round", by: "chat", tag: "中国象棋" } as PluginGameStart);
    f.page({ type: "ready" });
    expect(f.posts.find((p) => p.type === "start")).toEqual({ type: "start", by: "chat", game: "xiangqi" });
    f.page({ type: "prefs", prefs: { xqSide: "black", xqHandicap: "rook", xqGiver: "you", xqCoords: "letters", xqBogus: 1 } });
    expect(JSON.parse(readFileSync(join(f.dir, "prefs.json"), "utf8"))).toMatchObject({ xqSide: "black", xqHandicap: "rook", xqGiver: "you", xqCoords: "letters" });
  });
});

describe("棋缘（docs/board-games/plan-done.md Q1）", () => {
  const DAY = 86_400_000;
  const bondFile = (f: { dir: string }) => (existsSync(join(f.dir, "bond.json")) ? JSON.parse(readFileSync(join(f.dir, "bond.json"), "utf8")) : { total: 0 });
  const ledgerFile = (f: { dir: string }) => JSON.parse(readFileSync(join(f.dir, "ledger.json"), "utf8"));
  const lastBond = (f: { posts: any[] }) => [...f.posts].reverse().find((p) => p.type === "bond");
  /** 一个已经到了 stage、她提过 told 的 bond.json。 */
  const seeded = (o: Record<string, unknown> = {}) =>
    JSON.stringify({ v: 1, total: 150, carry: 150, flow: [], days: ["2026-11-01"], played: 40, stage: 2, stages: [], told: 2, firsts: [], streak: {}, recent: [], reviewed: [], today: { day: "", games: 0, points: 0 }, unlocked: [], lastGameAt: Date.now() - DAY, ...o });
  const memories = JSON.stringify({ v: 1, games: 10, seq: 1, items: [{ id: "m1", at: Date.now() - 3 * DAY, game: "gomoku", kind: "chou", key: "comeback", text: "第 31 手翻盘，她到现在不服", rec: "20261109-210000-abcd", told: 0 }] });

  it("下完一局：默契记进 bond.json（不发给页面）、她记下第一次赢「认真」；「她和你」页没有数", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.begin();
    f.play(10);
    f.page(end({ moves: 10, yourMoves: 5, thinkMs: 5 * 4000 }));
    const b = bondFile(f);
    // 下完一局 3 + 第一次赢「认真」3 + 第一次下完五子棋 3（这一局前 10 手她到过必胜，你「赢了」还算翻盘 2）
    const evs = b.flow.map((e: { ev: string; pts: number }) => `${e.ev}:${e.pts}`);
    expect(evs).toEqual(["game:3", "comeback:2", "first:3", "first:3"]);
    expect(b.total).toBe(b.flow.reduce((s: number, e: { pts: number }) => s + e.pts, 0));
    const view = lastBond(f);
    expect(view.bond).toMatchObject({ name: "初识", line: "她还在看你怎么下。" });
    expect(view.items.map((x: { tag: string; text: string }) => `${x.tag} ${x.text}`).sort()).toEqual(["仇 第 8 手翻盘，她到现在不服", "恩 你第一次在「认真」赢她"].sort());
    expect(view.items[0].rec).toBe(f.index()[0].id);
    expect(JSON.stringify(view)).not.toMatch(/total|flow|"points"/);
  });

  it("五子棋指导局（§3.9）：用了提示的好棋是老师的口气、不加「好棋」分；不记仇、不记她笑你，翻盘记成「她教你」+1；每一手的帮助存进对局记录", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.begin({ mode: "guide" });
    f.play(6);
    // 第 7 手要了提示、照着标的点下了（页面报 help）：这一手分析成好棋
    f.page({ type: "move", turn: 7, cell: GAME[6], by: "you", help: ["hint", "followed", "bogus"] });
    f.page({ type: "ply", ply: { ...PLIES[6], diff: 0, before: 10, score: 40 } });
    const mo = f.calls.filter((c) => c.req.kind === "moment").at(-1)!;
    expect(mo.req.event).toContain("这是指点局，主人第 7 手用了提示：要了提示、下的就是她标出来的那一手");
    expect(mo.req.style).toContain("老师的口气");
    expect(mo.req.fallback).toEqual({ kind: "followed" });
    expect(mo.req.state).toContain("（靠这些拿到的好处是正常的，别当惊喜）");
    f.play(10, 7);
    f.page(end({ mode: "guide", moves: 10, yourMoves: 5, thinkMs: 5 * 4000, undos: 7 }));
    const items = ledgerFile(f).items;
    expect(items.map((i: { kind: string; text: string }) => `${i.kind} ${i.text}`)).toEqual(["shi 指点局里你从劣势下回来了"]);
    const evs = bondFile(f).flow.map((e: { ev: string; pts: number }) => `${e.ev}:${e.pts}`);
    expect(evs).toEqual(["game:3", "comeback:2", "first:3", "teach:1"]);
    expect(lastBond(f).items[0]).toMatchObject({ tag: "师", text: "指点局里你从劣势下回来了" });
    const id = f.index()[0].id;
    const rec = JSON.parse(readFileSync(join(f.dir, "records", `${id.slice(0, 4)}-${id.slice(4, 6)}`, `${id}.json`), "utf8"));
    expect(rec.moves[6].help).toEqual(["hint", "followed"]);
    expect(rec.moves[4].help).toBeUndefined();
  });

  it("五子棋指导：连着三盘没被拦、没大错就出师——终局那句提议换对弈、页面收到 graduated；一辈子一次", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const f = fake();
    f.page({ type: "ready" });
    // 一盘没有大错的指导：只报到第 8 手（第 9 手那步大错不下）
    // 记录 id 按秒 + 随机（测试里随机是 0）：每盘隔一分钟开
    const t0 = Date.now();
    const clean = (k: number) => {
      vi.setSystemTime(t0 + k * 60_000);
      f.begin({ mode: "guide" });
      for (let t = 0; t < 8; t++) {
        f.page({ type: "move", turn: t + 1, cell: GAME[t], by: t % 2 ? "her" : "you" });
        f.page({ type: "ply", ply: t % 2 ? PLIES[t] : { ...PLIES[t], diff: 0, before: 0, score: 0 } });
      }
      for (let t = 8; t < 10 + k; t++) f.page({ type: "move", turn: t + 1, cell: 200 + t + k, by: t % 2 ? "her" : "you" });
      f.page(end({ mode: "guide", result: "her", moves: 10 + k, yourMoves: 5, thinkMs: 5 * 4000 }));
    };
    clean(0);
    clean(1);
    expect(f.posts.some((p) => p.type === "graduated")).toBe(false);
    clean(2);
    expect(f.posts.filter((p) => p.type === "graduated")).toEqual([{ type: "graduated", game: "gomoku" }]);
    const ending = f.calls.filter((c) => c.req.kind === "ending").at(-1)!;
    expect(ending.req.event).toContain("可以出师了");
    expect(ending.req.style).toContain("可以不用我看着了");
    expect(ending.req.style).toContain("提议他下次试试对弈（棋逢对手）");
    expect(ending.req.fallback).toEqual({ kind: "guide-graduate" });
    expect(ledgerFile(f).items.map((i: { text: string }) => i.text)).toContain("你连着三盘指点没让她拦过");
    clean(3);
    expect(f.posts.filter((p) => p.type === "graduated")).toHaveLength(1);
    vi.useRealTimers();
  });

  it("不算的局（不到 10 手认输）什么都不加", () => {
    const f = fake();
    f.begin();
    f.play(4);
    f.page(end({ moves: 4, yourMoves: 2, result: "her", resigned: true }));
    expect(bondFile(f)).toMatchObject({ total: 0, played: 0, days: [] });
  });

  it("到了新的一段：下一次开局 style 里说这个变化，叫不了模型说 bond-stage-<n>；她开了口才算提过", async () => {
    const f = fake({ files: { "bond.json": seeded({ told: 1 }) } });
    f.begin();
    const req = f.calls[0].req;
    expect(req.style).toContain("这是你们关系的一个变化：她开始挑你的毛病了。");
    expect(req.state).toContain("和主人下棋的交情：棋友（她开始挑你的毛病了。）");
    expect(req.fallback).toEqual({ kind: "bond-stage-2" });
    expect(req.state).not.toMatch(/150|默契/);
    f.calls[0].resolve({ status: "said", text: "下了这么多盘，你的毛病我可都看见了。" });
    await flush();
    expect(bondFile(f).told).toBe(2);
    expect(lastBond(f).bond.unlocked).toEqual([]);
  });

  it("「认得」起，开局 1/3 的机会提一件她记下的事（state 一行、可以不提；台词 bond-recall）", async () => {
    // Q2 的新得都提过了（不然这一盘她先顺口提新的一样）
    const all = ["recall", "mimic", "naming", "wager", "critique", "month", "blitz", "series", "renju", "mirror"].map((id) => ({ id, at: Date.now() - DAY }));
    const f = fake({ files: { "bond.json": seeded({ unlocked: all, topics: { month: `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}`, critiqueAt: Date.now() } }), "ledger.json": memories } });
    f.begin();
    const req = f.calls[0].req;
    expect(req.state).toMatch(/可以提的一件旧事：\d\d-\d\d 第 31 手翻盘，她到现在不服（她不服的事）/);
    expect(req.style).toContain("可以提，也可以不提");
    expect(req.fallback).toMatchObject({ kind: "bond-recall", values: { what: "第 31 手翻盘，她到现在不服" } });
    f.calls[0].resolve({ status: "fallback", reason: "off", text: "那盘，第 31 手翻盘，她到现在不服。" });
    await flush();
    expect(ledgerFile(f).items[0]).toMatchObject({ told: 1, lastToldGame: 11 });
    // 下一局（5 局内）不再提
    f.begin();
    expect(f.calls[1].req.state).not.toContain("旧事");
  });

  it("初识的时候不提旧事", () => {
    const f = fake({ files: { "bond.json": seeded({ stage: 0, told: 0 }), "ledger.json": memories } });
    f.begin();
    expect(f.calls[0].req.state).not.toContain("旧事");
    // 不提旧事；rng 是 0 时这一局引诗（§9.3），兜底是那句诗不是旧事
    expect((f.calls[0].req.fallback as { kind?: string } | undefined)?.kind ?? "none").not.toBe("bond-recall");
  });

  it("隔了两周再开：开局那句换成「好久没下了」，默契、阶段不变", () => {
    const f = fake({ files: { "bond.json": seeded({ lastGameAt: Date.now() - 20 * DAY }) } });
    f.begin();
    expect(openLine(f)).toEqual({ kind: "bond-long-time", values: { days: 20 } });
    expect(f.calls[0].req.state).toContain("上一盘是 20 天前");
    f.page(end({ moves: 4, yourMoves: 2 }));
    expect(bondFile(f)).toMatchObject({ total: 150, stage: 2 });
  });

  it("删一条她记下的事；清掉棋缘回到初识", () => {
    const f = fake({ files: { "bond.json": seeded(), "ledger.json": memories } });
    f.page({ type: "bond-forget", id: "m9" });
    expect(ledgerFile(f).items).toHaveLength(1);
    f.page({ type: "bond-forget", id: "m1" });
    expect(ledgerFile(f).items).toEqual([]);
    expect(lastBond(f).items).toEqual([]);
    f.page({ type: "clear-bond" });
    expect(bondFile(f)).toMatchObject({ stage: 0, total: 0 });
    expect(lastBond(f).bond).toMatchObject({ name: "初识" });
    expect(parse({ type: "bond-forget", id: "../x" })).toBeNull();
  });

  it("真复盘过（停过 2 个转折点）：加一次，只认下完了的五子棋记录", () => {
    const f = fake();
    f.begin();
    f.play(10);
    const id = f.index()[0].id;
    f.page({ type: "bond-review", id, points: 3, seconds: 10 });
    expect(bondFile(f).total).toBe(0);
    f.page(end({ moves: 10, yourMoves: 5, result: "her" }));
    const before = bondFile(f).total;
    f.page({ type: "bond-review", id, points: 1, seconds: 10 });
    f.page({ type: "bond-review", id, points: 3, seconds: 10 });
    f.page({ type: "bond-review", id, points: 3, seconds: 10 });
    expect(bondFile(f).total).toBe(before + 2);
  });

  it("bond.json 坏了：放到一边、⚠ 一行、从初识开始", () => {
    const f = fake({ files: { "bond.json": "不是 json" } });
    expect(f.problems[0]).toMatch(/^bond: 棋缘（bond\.json）读不出来/);
    f.page({ type: "bond" });
    expect(lastBond(f).bond.name).toBe("初识");
  });

  it("「她和你」页是侧边栏的一页（偏好记得住）", () => {
    expect(parse({ type: "prefs", prefs: { tab: "bond" } })).toEqual({ type: "prefs", prefs: { tab: "bond" } });
  });
});

// ── 「跟着你」（docs/adaptive-level.md §4、§4.7）────────────

/** 一局长一点的（17 手、你执黑）：每一手的分析是假的（下之前 0 分、你的手差 diff）。 */
const LONG = Array.from({ length: 40 }, (_, k) => 16 + k * 4);
function playLong(f: ReturnType<typeof fake>, n: number, diff = 0, from = 0) {
  for (let k = from; k < n; k++) {
    const by = k % 2 ? "her" : "you";
    f.page({ type: "move", turn: k + 1, cell: LONG[k], by });
    f.page({ type: "ply", ply: { turn: k + 1, cell: LONG[k], by, before: 0, score: 0, diff: by === "you" ? diff : null, label: "build" } });
  }
}
const adaptOf = (f: ReturnType<typeof fake>, game = "gomoku") => f.posts.filter((p) => p.type === "adapt" && p.game === game).at(-1);

describe("跟着你", () => {
  it("新装的默认「跟着你」；ready 时推下一局用哪一级：没记录就是试探局，从 G0 开始", () => {
    const f = fake();
    f.page({ type: "ready" });
    expect(f.posts.find((p) => p.type === "prefs").prefs.level).toBe("adaptive");
    expect(adaptOf(f)).toEqual({ type: "adapt", game: "gomoku", rung: "G0", probe: true, guide: null });
  });

  it("老玩家（有 prefs.json）不改难度；第一次开对弈她问一句 adapt-offer，只问一次", () => {
    const f = fake({ files: { "prefs.json": JSON.stringify({ tab: "game" }) } });
    f.page({ type: "ready" });
    expect(f.posts.find((p) => p.type === "prefs").prefs.level).toBe("normal");
    f.begin();
    // 问你要不要换：只说那句，不叫 opening（开局只说一句）
    expect(f.reacts.map((r) => r.line?.kind)).toEqual(["adapt-offer"]);
    expect(f.calls.filter((c) => c.req.kind === "opening")).toEqual([]);
    expect(f.posts.filter((p) => p.type === "prefs").at(-1).prefs.adaptOffered).toBe(true);
    f.page(end());
    f.begin();
    // 不再问；上一盘主人赢了，开局那句换成情绪延续的嘴硬（src/aftermath.ts）
    expect(openLine(f)?.kind).toBe("mood-lost-0");
  });

  it("试探局第一局：开局说「先看看你怎么下」；给模型的话里有那一行、style 不许说难度和数；记录存 level 和那一段", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.begin({ level: "adaptive", rung: "G0" });
    expect(openLine(f)?.kind).toBe("adapt-first");
    const opening = f.calls.find((c) => c.req.kind === "opening")!.req;
    expect(opening.state).toContain("先看看主人怎么下");
    expect(opening.state).toContain("对弈（棋逢对手）");
    expect(opening.style).toContain("别说「难度」「档」「让你」");
    expect(opening.state).not.toMatch(/\d{3,}/);
    const rec = JSON.parse(readFileSync(join(f.dir, "records", "index.json"), "utf8")).rows[0];
    expect(rec.level).toBe("adaptive");
  });

  it("检查点：你第 8 手下得好，叫页面往上换；页面换了她说一句 adapt-probe-up（一局一句），记录里多一段", async () => {
    const f = fake();
    f.page({ type: "ready" });
    f.begin({ level: "adaptive", rung: "G0" });
    playLong(f, 15, 0);
    expect(f.posts.find((p) => p.type === "rung-switch")).toEqual({ type: "rung-switch", game: "gomoku", rung: "G2" });
    // 页面在第 17 手（她那一手）换的
    playLong(f, 16, 0, 15);
    f.page({ type: "rung-used", rung: "G2", turn: 17 });
    const up = f.calls.filter((c) => c.req.kind === "moment").at(-1)!.req;
    expect(up.event).toContain("她刚才在试探主人");
    expect(up.fallback).toEqual({ kind: "adapt-probe-up" });
    // 不是插件叫的那一级、或者再报一次：不认
    f.page({ type: "rung-used", rung: "G2", turn: 18 });
    expect(f.calls.filter((c) => c.req.event?.includes("试探")).length).toBe(1);
    await flush();
  });

  it("往下换不说；一局完了：成绩记「跟着你」一栏，试探局不算连胜；水平分存进 level.json，下一局的推过去", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.begin({ level: "adaptive", rung: "G0" });
    playLong(f, 31, 0);
    f.page(end({ level: "adaptive", moves: 31, yourMoves: 16 }));
    const stats = f.posts.filter((p) => p.type === "stats").at(-1).stats;
    expect(stats.levels.adaptive).toEqual({ you: 1, her: 0, draw: 0 });
    expect(stats.streak).toBe(0);
    expect(f.records).toEqual([]);
    const lv = JSON.parse(readFileSync(join(f.dir, "level.json"), "utf8"));
    expect(lv.kinds.gomoku.n).toBe(1);
    expect(lv.kinds.gomoku.probe).toEqual({ games: 1 });
    expect(lv.kinds.gomoku.mu).toBeGreaterThan(1500);
    expect(adaptOf(f).rung).not.toBe("G0");
    expect(adaptOf(f).probe).toBe(true);
  });

  it("试探局以后的「跟着你」：连胜照认真算；棋缘当认真（第一次赢她记 win:gomoku:normal）", () => {
    const f = fake({ files: { "level.json": JSON.stringify({ v: 1, kinds: { gomoku: { mu: 1300, sigma: 90, n: 20, at: 0, bias: 0, rung: "G4", recent: [], probe: null, shift: {} } }, seeded: ["gomoku"] }) } });
    f.page({ type: "ready" });
    expect(adaptOf(f)).toMatchObject({ rung: "G4", probe: false, guide: "G6" });
    f.begin({ level: "adaptive", rung: "G4" });
    expect(openLine(f)?.kind).toBe("open-normal");
    playLong(f, 31, 0);
    f.page(end({ level: "adaptive", moves: 31, yourMoves: 16 }));
    expect(f.posts.filter((p) => p.type === "stats").at(-1).stats.streak).toBe(1);
    const bond = JSON.parse(readFileSync(join(f.dir, "bond.json"), "utf8"));
    expect(JSON.stringify(bond)).toContain("win:gomoku:normal");
  });

  it("手动选的三档也更新水平分（对手是梯子上那一级）；指导局不算", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.begin({ level: "hard" });
    playLong(f, 31, 0);
    f.page(end({ level: "hard", moves: 31, yourMoves: 16 }));
    const lv = JSON.parse(readFileSync(join(f.dir, "level.json"), "utf8"));
    expect(lv.kinds.gomoku.n).toBe(1);
    expect(lv.kinds.gomoku.recent[0]).toMatchObject({ rung: "G8", s: 1 });
    // （测试的 rng 是常数：同一秒里第二局的记录 id 会撞，所以指导局另开一个）
    const g = fake();
    g.page({ type: "ready" });
    g.begin({ mode: "guide" });
    playLong(g, 31, 0);
    g.page(end({ mode: "guide", moves: 31, yourMoves: 16 }));
    expect(JSON.parse(readFileSync(join(g.dir, "level.json"), "utf8")).kinds.gomoku.n).toBe(0);
  });

  it("你问「你是不是让我了」：跟着你照实说没有故意让；让着你那一档照实说在让", () => {
    const view = { mode: "play" as const, level: "adaptive" as const, you: "black" as const, moves: [], plies: [] };
    const a = askText(undefined, "你是不是让我了", view);
    expect(a.event).toContain("没有故意让");
    expect(a.style).toContain("别报任何数");
    expect(askText(undefined, "你是不是在放水", { ...view, level: "easy" }).event).toContain("确实让着");
  });

  it("parse：「跟着你」五子棋对弈有；围棋只有 9 路（13、19 路按认真）", () => {
    expect(parse({ type: "game-start", game: "gomoku", level: "adaptive", mode: "play", herColor: "white", by: "page", rung: "G3" })).toMatchObject({ level: "normal", adaptive: true, rung: "G3" });
    expect(parse({ type: "game-start", game: "gomoku", level: "adaptive", mode: "play", herColor: "white", by: "page", rung: "X9" })).not.toHaveProperty("rung");
    expect(parse({ type: "game-start", game: "go", level: "adaptive", mode: "play", herColor: "white", by: "page", size: 13 })).toMatchObject({ level: "normal" });
    expect(parse({ type: "game-start", game: "go", level: "adaptive", mode: "play", herColor: "white", by: "page", size: 13 })).not.toHaveProperty("adaptive");
    expect(parse({ ...end(), level: "adaptive" })).toMatchObject({ level: "normal", adaptive: true });
    expect(parse({ type: "rung-used", rung: "G2", turn: 9 })).toEqual({ type: "rung-used", rung: "G2", turn: 9 });
    expect(parse({ type: "rung-used", rung: "nope", turn: 9 })).toBeNull();
  });
});

describe("跟着你：象棋（L2 象棋）", () => {
  const iccs = (t: string) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7);
  const xqStart = (o: Record<string, unknown> = {}) => ({ type: "game-start", game: "xiangqi", level: "adaptive", mode: "play", herColor: "black", by: "page", handicap: "none", giver: "her", ...o });
  const xqEnd = (o: Record<string, unknown> = {}) =>
    end({ game: "xiangqi", level: "adaptive", herColor: "black", moves: 41, yourMoves: 21, result: "you", reason: "mate", handicap: "none", giver: "her", herResigned: false, ...o });
  const raw = (score: number, best: [string, number][] = []) => ({ score, mate: 0, depth: 7, best: best.map(([t, sc]) => ({ move: iccs(t), score: sc })) });

  it("ready 时象棋也推一份：没记录就是试探局，从 X0 开始；页面开局说「先看看你怎么下」，给模型的那一行和 style 照五子棋", () => {
    const f = fake();
    f.page({ type: "ready" });
    expect(adaptOf(f, "xiangqi")).toEqual({ type: "adapt", game: "xiangqi", rung: "X0", probe: true, guide: null });
    f.page(xqStart({ rung: "X0" }));
    expect(openLine(f)?.kind).toBe("adapt-first");
    const opening = f.calls.find((c) => c.req.kind === "opening")!.req;
    expect(opening.state).toContain("对弈（棋逢对手）");
    expect(opening.state).toContain("先看看主人怎么下");
    expect(opening.event).toContain("象棋（棋逢对手）");
    expect(opening.style).toContain("别说「难度」「档」「让你」");
    const rec = JSON.parse(readFileSync(join(f.dir, "records", "index.json"), "utf8")).rows[0];
    expect(rec).toMatchObject({ game: "xiangqi", level: "adaptive" });
  });

  it("parse：象棋对弈的 adaptive 换成 normal 带 adaptive、梯子上的级才收；指导不是跟着你", () => {
    expect(parse(xqStart({ rung: "X5" }))).toMatchObject({ game: "xiangqi", level: "normal", adaptive: true, rung: "X5" });
    expect(parse(xqStart({ rung: "G5" }))).not.toHaveProperty("rung");
    expect(parse(xqStart({ mode: "guide" }))).not.toHaveProperty("adaptive");
    expect(parse(xqEnd())).toMatchObject({ level: "normal", adaptive: true });
    expect(parse({ type: "rung-used", rung: "X3", turn: 30 })).toEqual({ type: "rung-used", rung: "X3", turn: 30 });
  });

  it("试探局一局完了：成绩记象棋「跟着你」一栏、不算连胜和最快将死；水平分存进 level.json；下一局还是试探局", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.page(xqStart({ rung: "X0" }));
    f.page(xqEnd());
    const stats = f.posts.filter((p) => p.type === "stats").at(-1).stats;
    expect(stats.xiangqi.levels.adaptive).toEqual({ you: 1, her: 0, draw: 0 });
    expect(stats.xiangqi.streak).toBe(0);
    expect(stats.xiangqi.fastestMate).toBeNull();
    expect(f.records).toEqual([]);
    expect(f.rounds.at(-1)!.summary).toContain("象棋（棋逢对手）");
    const lv = JSON.parse(readFileSync(join(f.dir, "level.json"), "utf8"));
    expect(lv.kinds.xiangqi).toMatchObject({ n: 1, probe: { games: 1 } });
    expect(lv.kinds.xiangqi.recent[0]).toMatchObject({ rung: "X0", s: 1, probe: true });
    expect(adaptOf(f, "xiangqi").probe).toBe(true);
  });

  it("试探局以后：连胜照认真算；棋缘当认真；指点局她落子用水平分 +2 级（X5 → X7）", () => {
    const st = { mu: 704, sigma: 90, n: 20, at: 0, bias: 0, rung: "X5", recent: [], probe: null, shift: {} };
    const f = fake({ files: { "level.json": JSON.stringify({ v: 1, kinds: { xiangqi: st }, seeded: ["xiangqi"] }) } });
    f.page({ type: "ready" });
    expect(adaptOf(f, "xiangqi")).toMatchObject({ rung: "X5", probe: false, guide: "X7" });
    f.page(xqStart({ rung: "X5" }));
    expect(openLine(f)?.kind).toBe("xq-open-normal");
    f.page(xqEnd());
    const stats = f.posts.filter((p) => p.type === "stats").at(-1).stats;
    expect(stats.xiangqi.streak).toBe(1);
    expect(JSON.stringify(JSON.parse(readFileSync(join(f.dir, "bond.json"), "utf8")))).toContain("win:xiangqi:normal");
  });

  it("手动选的三档也更新象棋的水平分（全力 = X14）；让子局只用质量（没有质量就不动）", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.page(xqStart({ level: "hard" }));
    f.page(xqEnd({ level: "hard" }));
    const lv = JSON.parse(readFileSync(join(f.dir, "level.json"), "utf8"));
    expect(lv.kinds.xiangqi.recent[0]).toMatchObject({ rung: "X14", s: 1 });
    const g = fake();
    g.page({ type: "ready" });
    g.page(xqStart({ level: "hard", handicap: "knight" }));
    g.page(xqEnd({ level: "hard", handicap: "knight" }));
    expect(JSON.parse(readFileSync(join(g.dir, "level.json"), "utf8")).kinds.xiangqi.n).toBe(0);
  });

  it("你问「是不是让我了」：象棋跟着你照实说没有故意让", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.page(xqStart({ rung: "X0" }));
    f.page({ type: "xq-move", turn: 1, move: iccs("h2e2"), by: "you" });
    f.page({ type: "xq-ply", turn: 1, before: raw(30, [["h2e2", 30]]), after: raw(-28, [["h7e7", -28]]) });
    f.page({ type: "ask", text: "你是不是让我了" });
    const a = f.calls.at(-1)!.req;
    expect(a.event).toContain("没有故意让");
    expect(a.style).toContain("别报任何数");
  });
});

describe("棋逢对手：围棋 9 路（L1–L3 围棋）", () => {
  const LOW = GO[0].id;
  const EASY = GO.find((r) => r.level === "easy")!.id;
  const HARD = GO.find((r) => r.level === "hard")!.id;
  const goStart = (o: Record<string, unknown> = {}) => ({ type: "game-start", game: "go", level: "adaptive", mode: "play", herColor: "white", by: "page", size: 9, handicap: 0, ...o });
  const goEnd = (o: Record<string, unknown> = {}) =>
    end({ game: "go", level: "adaptive", size: 9, handicap: 0, moves: 61, yourMoves: 31, result: "you", margin: 9.5, dead: [], herResigned: false, ...o });
  /** 你（黑）下第 2、3 行，她下第 6、7 行：谁也不挨谁。每一手的分析是假的：胜率五五，你的手就是访问最多的那手（损失 0）。 */
  const cellAt = (k: number) => (k % 2 === 0 ? 18 + (k >> 1) : 54 + (k >> 1));
  const rawAt = (cell: number) => ({ winrate: 0.5, over: false, top: [{ cell, visits: 900, winrate: 0.5 }] });
  function playGo(f: ReturnType<typeof fake>, n: number) {
    for (let k = 0; k < n; k++) {
      f.page({ type: "go-move", turn: k + 1, cell: cellAt(k), by: k % 2 ? "her" : "you", captured: 0, ko: false });
      if (k > 0) f.page({ type: "go-ply", turn: k, before: rawAt(cellAt(k - 1)), after: rawAt(cellAt(k)) });
    }
  }

  it("ready 时围棋也推一份：没记录就是试探局，从最低一级开始；开局说「先看看你怎么下」，给模型的那一行和 style 照五子棋", () => {
    const f = fake();
    f.page({ type: "ready" });
    expect(adaptOf(f, "go")).toEqual({ type: "adapt", game: "go", rung: LOW, probe: true, guide: null });
    f.page(goStart({ rung: LOW }));
    expect(openLine(f)?.kind).toBe("adapt-first");
    const opening = f.calls.find((c) => c.req.kind === "opening")!.req;
    expect(opening.state).toContain("先看看主人怎么下");
    expect(opening.state).not.toContain("她的难度");
    expect(opening.event).toContain("9 路、棋逢对手");
    expect(opening.event).toContain("头一回跟着主人的水平下");
    expect(opening.style).toContain("别说「难度」「档」「让你」");
    const rec = JSON.parse(readFileSync(join(f.dir, "records", "index.json"), "utf8")).rows[0];
    expect(rec).toMatchObject({ game: "go", level: "adaptive", size: 9 });
  });

  it("parse：9 路对弈的 adaptive 换成 normal 带 adaptive、梯子上的级才收；13、19 路、指点不是", () => {
    expect(parse(goStart({ rung: EASY }))).toMatchObject({ game: "go", level: "normal", adaptive: true, rung: EASY });
    expect(parse(goStart({ rung: "G5" }))).not.toHaveProperty("rung");
    expect(parse(goStart({ size: 19 }))).not.toHaveProperty("adaptive");
    expect(parse(goStart({ mode: "guide" }))).not.toHaveProperty("adaptive");
    expect(parse(goEnd())).toMatchObject({ level: "normal", adaptive: true });
    expect(parse(goEnd({ size: 13 }))).not.toHaveProperty("adaptive");
    expect(parse({ type: "rung-used", rung: EASY, turn: 30 })).toEqual({ type: "rung-used", rung: EASY, turn: 30 });
  });

  it("试探局一局完了：成绩记 9 路「棋逢对手」一栏、不算连胜；棋缘按手下留情；水平分存进 level.json 的 go9；下一局还是试探局", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.page(goStart({ rung: LOW }));
    playGo(f, 12);
    f.page(goEnd());
    const stats = f.posts.filter((p) => p.type === "stats").at(-1).stats;
    expect(stats.go["9"].levels.adaptive).toEqual({ you: 1, her: 0, draw: 0 });
    expect(stats.go["9"].levels.normal).toEqual({ you: 0, her: 0, draw: 0 });
    expect(stats.go["9"].streak).toBe(0);
    expect(f.records).toEqual([]);
    expect(f.rounds.at(-1)!.summary).toContain("围棋 9 路（棋逢对手）");
    const lv = JSON.parse(readFileSync(join(f.dir, "level.json"), "utf8"));
    expect(lv.kinds.go9).toMatchObject({ n: 1, probe: { games: 1 } });
    expect(lv.kinds.go9.recent[0]).toMatchObject({ rung: LOW, s: 1, probe: true });
    expect(lv.seeded).toContain("go9");
    expect(adaptOf(f, "go").probe).toBe(true);
    const bond = JSON.stringify(JSON.parse(readFileSync(join(f.dir, "bond.json"), "utf8")));
    expect(bond).toContain("win:go:easy");
    expect(bond).not.toContain("win:go:normal");
  });

  it("检查点：你第 8 手下得好，叫页面往上换；页面换了她说一句 adapt-probe-up（一局一句），记录里多一段", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.page(goStart({ rung: LOW }));
    playGo(f, 17);
    const sw = f.posts.filter((p) => p.type === "rung-switch");
    expect(sw).toHaveLength(1);
    expect(sw[0].game).toBe("go");
    expect(GO.findIndex((r) => r.id === sw[0].rung)).toBeGreaterThan(0);
    const before = f.calls.length;
    f.page({ type: "rung-used", rung: sw[0].rung, turn: 18 });
    const up = f.calls.at(-1)!.req;
    expect(f.calls.length).toBe(before + 1);
    expect(up.event).toContain("刚才在试探主人");
    expect(up.fallback).toEqual({ kind: "adapt-probe-up" });
    expect(up.state).toContain("现在按主人的样子认真下");
    f.page(goEnd());
    const lv = JSON.parse(readFileSync(join(f.dir, "level.json"), "utf8"));
    expect(lv.kinds.go9.rung).toBe(sw[0].rung);
    const id = f.index()[0].id;
    const rec = JSON.parse(readFileSync(join(f.dir, "records", `${id.slice(0, 4)}-${id.slice(4, 6)}`, `${id}.json`), "utf8"));
    expect(rec.meta.rungs).toEqual([
      { rung: LOW, from: 1 },
      { rung: sw[0].rung, from: 18 },
    ]);
    expect(rec.meta.probe).toBe(true);
  });

  it("试探局以后：连胜照认真算；棋缘当认真；指点局她落子用水平分 +2 级", () => {
    const at = 5;
    const st = { mu: GO[at].rating, sigma: 90, n: 20, at: 0, bias: 0, rung: GO[at].id, recent: [], probe: null, shift: {} };
    const f = fake({ files: { "level.json": JSON.stringify({ v: 1, kinds: { go9: st }, seeded: ["go9"] }) } });
    f.page({ type: "ready" });
    expect(adaptOf(f, "go")).toMatchObject({ probe: false, guide: GO[Math.max(at + 2, GO.findIndex((r) => r.id === EASY))].id });
    const rung = adaptOf(f, "go").rung;
    f.page(goStart({ rung }));
    expect(openLine(f)?.kind).toBe("go-open-normal");
    expect(f.calls[0].req.state).toContain("这盘她按主人最近的水平下（棋逢对手），一局里不变，没有故意让。");
    f.page(goEnd());
    const stats = f.posts.filter((p) => p.type === "stats").at(-1).stats;
    expect(stats.go["9"].streak).toBe(1);
    expect(JSON.stringify(JSON.parse(readFileSync(join(f.dir, "bond.json"), "utf8")))).toContain("win:go:normal");
    expect(f.records.at(-1)).toMatchObject({ name: "围棋 9 路最长连胜", value: 1 });
  });

  it("手动选的三档也更新 9 路的水平分（全力以赴 = 梯子最高一级）；让子局只用质量；13 路不算", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.page(goStart({ level: "hard" }));
    f.page(goEnd({ level: "hard" }));
    const lv = JSON.parse(readFileSync(join(f.dir, "level.json"), "utf8"));
    expect(lv.kinds.go9.recent[0]).toMatchObject({ rung: HARD, s: 1 });
    const g = fake();
    g.page({ type: "ready" });
    g.page(goStart({ level: "hard", handicap: 3 }));
    g.page(goEnd({ level: "hard", handicap: 3 }));
    expect(JSON.parse(readFileSync(join(g.dir, "level.json"), "utf8")).kinds.go9.n).toBe(0);
    const h = fake();
    h.page({ type: "ready" });
    h.page(goStart({ level: "adaptive", size: 13 }));
    expect(openLine(h)?.kind).toBe("go-open-normal");
    h.page(goEnd({ level: "adaptive", size: 13, moves: 120, yourMoves: 60 }));
    expect(JSON.parse(readFileSync(join(h.dir, "level.json"), "utf8")).kinds.go9.n).toBe(0);
    expect(h.posts.filter((p) => p.type === "stats").at(-1).stats.go["13"].levels.normal.you).toBe(1);
  });

  it("你问「是不是让我了」：围棋棋逢对手照实说没有故意让", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.page(goStart({ rung: LOW }));
    playGo(f, 3);
    f.page({ type: "ask", text: "你是不是让我了" });
    const a = f.calls.at(-1)!.req;
    expect(a.event).toContain("没有故意让");
    expect(a.style).toContain("别报任何数");
  });

  it("学完围棋启蒙以后第一盘「棋逢对手」的试探局：不改水平分，只换开局那句（一次）", () => {
    const f = fake({
      files: { "primer.json": JSON.stringify({ v: 1, asked: { go: "teach" }, go: { lessons: {}, current: null, doneAt: 1, told: { start: true, hard: false, done: true } } }) },
    });
    f.page({ type: "ready" });
    expect(adaptOf(f, "go")).toMatchObject({ rung: LOW, probe: true });
    f.page(goStart({ rung: LOW }));
    expect(openLine(f)?.kind).toBe("primer-probe");
    expect(f.calls.at(-1)!.req.event).toContain("刚学完启蒙");
    expect(JSON.parse(readFileSync(join(f.dir, "level.json"), "utf8")).kinds.go9).toMatchObject({ n: 0, sigma: 350 });
    f.page(goStart({ rung: LOW }));
    expect(f.reacts.at(-1)?.line?.kind).not.toBe("primer-probe");
  });
});

// ── 水平突变（docs/adaptive-level.md §6，L3）────────────

/**
 * level.json：五子棋 μ 1300、σ 100、算了 20 局；最近 base 局（有质量那份的）表现 1300，再往后几局是 xs（μ0 都是 1300）；bond.json 的阶段 stage。
 * 五子棋的门槛（docs/features.md「水平突变」）：最近 2 局（有质量那份的）比之前 8 局的平均高（低）≥ 250、两局各 ≥ 100。
 * 品已经定到头了（pin）：这几条只看突变，不让「头一回定品」那句掺进来（定品另测，文件最后）。
 */
function shiftFiles(xs: number[], stage = 0, extra: Record<string, unknown> = {}, at = Date.now(), base = 8) {
  // xs 那几局赢了（胜负要往同一个方向）
  const recent = [...Array.from({ length: base }, () => 1300), ...xs].map((x, k) => ({ at: at - 100 + k, p: x, sq: 300, ...(k >= base ? { s: 1 } : {}), e: 1276, rung: "G4", mu0: 1300, sg0: 100, x, dp: true }));
  const files: Record<string, string> = {
    "level.json": JSON.stringify({ v: 1, kinds: { gomoku: { mu: 1300, sigma: 100, n: 20, at, bias: 0, rung: "G4", recent, probe: null, shift: {}, ...extra } }, seeded: ["gomoku"], pin: { gomoku: { rank: 8, at: 1 } } }),
  };
  // 已经赢过认真（不然这局的「第一次赢她」会顶掉飞跃那件）
  files["bond.json"] = JSON.stringify({ v: 1, total: 200, carry: 200, flow: [], days: [], played: 40, stage, stages: [], told: stage, firsts: ["win:gomoku:normal", "win:gomoku:hard", "lost:gomoku:normal"], streak: {}, recent: [], reviewed: [], today: { day: "", games: 0, points: 0 }, unlocked: [], guideRun: {}, graduated: [] });
  return files;
}
const endingOf = (f: ReturnType<typeof fake>) => f.calls.filter((c) => c.req.kind === "ending").at(-1)!.req;
/** 局后深算回来：每一手都差 diff；突变在这以后判，她补一句（moment）。 */
function deepDone(f: ReturnType<typeof fake>, diff: number) {
  const ask = f.posts.filter((p) => p.type === "deep-review").at(-1);
  f.page({ type: "deep-result", game: ask.game, token: ask.token, items: ask.turns.map((turn: number) => ({ turn, before: 0, diff })) });
}
const shiftSaid = (f: ReturnType<typeof fake>) => f.calls.filter((c) => c.req.kind === "moment" && c.req.event?.includes("又从头看了一遍")).at(-1)?.req;
const ledgerOf = (f: ReturnType<typeof fake>) => JSON.parse(readFileSync(join(f.dir, "ledger.json"), "utf8")).items;

describe("水平突变", () => {
  it("飞跃（棋逢对手）：局后深算回来以后判，她补一句（不带数、不说难度）；终局那句照常；初识记恩；下一局挑级照常", () => {
    const f = fake({ files: shiftFiles([1600]) });
    f.page({ type: "ready" });
    f.begin({ level: "adaptive", rung: "G4" });
    playLong(f, 31, 0);
    f.page(end({ level: "adaptive", moves: 31, yourMoves: 16 }));
    // 终局那句不说突变（还没深算）
    expect(endingOf(f).event).not.toContain("明显比以前好");
    deepDone(f, 0);
    const e = shiftSaid(f)!;
    expect(e.weight).toBe("must");
    expect(e.event).toContain("主人最近这几盘下得明显比以前好");
    expect(e.event).toMatch(/主人比以前强了一截（现在.+）|她原来觉得主人.+，现在.+/);
    expect(e.event).not.toMatch(/\d{3,}|水平分|难度/);
    expect(e.style).toContain("偷偷练了");
    expect(e.fallback).toEqual({ kind: "adapt-up-0" });
    const lv = JSON.parse(readFileSync(join(f.dir, "level.json"), "utf8")).kinds.gomoku;
    expect(lv.shift.up).toBeGreaterThan(0);
    expect(lv.sigma).toBe(150);
    // 一局最多往上挪 1 级（σ 150 不放宽）
    expect(["G4", "G5"]).toContain(adaptOf(f).rung);
    expect(ledgerOf(f).find((i: { key: string }) => i.key === "shift-up")).toMatchObject({ kind: "en", text: "你那阵子突然下得好多了" });
    expect(f.posts.find((p) => p.type === "shift-offer")).toBeUndefined();
  });

  it("飞跃和这局的「第一次赢她」不重复记：只记第一次", () => {
    const files = shiftFiles([1600]);
    delete files["bond.json"];
    const f = fake({ files });
    f.page({ type: "ready" });
    f.begin({ level: "adaptive", rung: "G4" });
    playLong(f, 31, 0);
    f.page(end({ level: "adaptive", moves: 31, yourMoves: 16 }));
    deepDone(f, 0);
    expect(shiftSaid(f)!.event).toContain("明显比以前好");
    expect(ledgerOf(f).map((i: { key: string }) => i.key)).toEqual(["first-win-normal"]);
  });

  it("棋友起飞跃记仇；手动选档的给页面一个「换成高一档」", () => {
    const f = fake({ files: shiftFiles([1600], 2) });
    f.page({ type: "ready" });
    f.begin({ level: "easy" });
    playLong(f, 31, 0);
    f.page(end({ level: "easy", moves: 31, yourMoves: 16 }));
    deepDone(f, 0);
    expect(shiftSaid(f)!.event).toContain("要不要换成「认真」");
    expect(shiftSaid(f)!.fallback).toEqual({ kind: "adapt-up-2" });
    expect(f.posts.filter((p) => p.type === "shift-offer")).toEqual([{ type: "shift-offer", game: "gomoku", dir: "up", level: "normal" }]);
    expect(ledgerOf(f).find((i: { key: string }) => i.key === "shift-up")).toMatchObject({ kind: "chou", text: "你突然变强，她到现在不服" });
  });

  it("下滑：深夜、连着下了几盘写进事实；手动选认真的提议换手下留情；下滑不记旧事", () => {
    // 本机 00:40 起，一局隔 5 分钟
    // 之前有质量那份的只有 6 局：第 4 盘（窗口那 2 盘之前凑够 8 局）才判
    let t = new Date(2026, 10, 17, 0, 40).getTime();
    // μ 1700（对认真的预期得分高）：输了才「往下」得够（胜负要往同一个方向，得分比预期少 0.5 以上）
    const f = fake({ files: shiftFiles([], 0, { mu: 1700 }, t, 6), now: () => t });
    f.page({ type: "ready" });
    for (let g = 0; g < 4; g++) {
      f.begin({ level: "normal" });
      // 每盘走子不一样（一样的局棋缘不算）
      for (let k = 0; k < 31; k++) {
        const by = k % 2 ? "her" : "you";
        f.page({ type: "move", turn: k + 1, cell: LONG[k] + g, by });
        f.page({ type: "ply", ply: { turn: k + 1, cell: LONG[k] + g, by, before: 0, score: 0, diff: by === "you" ? 35 : null, label: "build" } });
      }
      t += 5 * 60_000;
      f.page(end({ moves: 31, yourMoves: 16, result: "her" }));
      deepDone(f, 35);
    }
    const e = f.calls.filter((c) => c.req.kind === "moment").find((c) => c.req.event?.includes("差不少"))!.req;
    expect(e.event).toContain("很晚了");
    expect(e.event).toContain("今天已经连着下了 4 盘");
    expect(e.event).toContain("现在 01:00");
    expect(e.event).toContain("要不要先换成「手下留情」");
    expect(e.style).toContain("不要说他变差了、不要笑他");
    expect(e.fallback).toEqual({ kind: "adapt-down-0" });
    expect(f.posts.find((p) => p.type === "shift-offer")).toEqual({ type: "shift-offer", game: "gomoku", dir: "down", level: "easy" });
    expect(existsSync(join(f.dir, "ledger.json")) ? ledgerOf(f).filter((i: { key: string }) => i.key.startsWith("shift")) : []).toEqual([]);
  });

  it("指点局不判；冷却里的同一方向不判", () => {
    const g = fake({ files: shiftFiles([1600]) });
    g.page({ type: "ready" });
    g.begin({ mode: "guide" });
    playLong(g, 31, 0);
    g.page(end({ mode: "guide", moves: 31, yourMoves: 16 }));
    expect(endingOf(g).event).not.toContain("明显比以前好");
    expect(g.posts.find((p) => p.type === "deep-review")).toBeUndefined();
    const f = fake({ files: shiftFiles([1600], 0, { shift: { up: Date.now() - 86_400_000, down: null } }) });
    f.page({ type: "ready" });
    f.begin({ level: "adaptive", rung: "G4" });
    playLong(f, 31, 0);
    f.page(end({ level: "adaptive", moves: 31, yourMoves: 16 }));
    deepDone(f, 0);
    expect(shiftSaid(f)).toBeUndefined();
  });
});


// 启蒙（docs/primer.md §6–§8）：问「会下吗」、开课、做完一道核一遍、一课学完（默契、只记三件「师」、课末叫模型）、考、第十课那一盘
describe("启蒙", async () => {
  const { lessonPuzzles: lp, FINAL_EXAM: FINAL } = await import("../web/primer-xq-bank.js");
  const { rightTrace } = await import("./primer-helpers.js");
  const doLesson = (f: ReturnType<typeof fake>, lesson: string) => {
    f.page({ type: "primer-open", game: "xiangqi", lesson, restart: false, puzzle: 0 });
    for (const p of lp(lesson)) {
      if (p.kind === "game") continue;
      f.page({ type: "primer-step", game: "xiangqi", lesson, id: p.id, own: true, demo: false, errors: 0, trace: rightTrace(p.id) });
    }
    f.page({ type: "primer-done", game: "xiangqi", lesson });
  };
  const bondFile = (f: ReturnType<typeof fake>) => JSON.parse(readFileSync(join(f.dir, "bond.json"), "utf8"));
  const ledgerFile = (f: ReturnType<typeof fake>) => JSON.parse(readFileSync(join(f.dir, "ledger.json"), "utf8"));

  it("ready 时给进度和「要不要问会下吗」；她问一句（台词，不叫模型）；答了就不再问", () => {
    const f = fake();
    f.page({ type: "ready" });
    expect(f.posts.find((p) => p.type === "primer")).toMatchObject({ game: "xiangqi", needAsk: true, view: { asked: null } });
    f.page({ type: "primer-asking", game: "xiangqi" });
    expect(f.reacts.at(-1)?.line?.kind).toBe("primer-ask-xq");
    expect(f.calls).toEqual([]);
    f.page({ type: "primer-ask", game: "xiangqi", answer: "teach" });
    expect(f.posts.filter((p) => p.type === "primer").at(-1)).toMatchObject({ needAsk: false, view: { asked: "teach" } });
    expect(f.reacts.at(-1)?.line?.kind).toBe("primer-open");
  });

  it("学完一课：核过每一道才算；默契 +1（teach）、记开蒙（师）、课末叫一次模型（叫不了说台词）；不进对局记录", async () => {
    const f = fake();
    f.page({ type: "ready" });
    doLesson(f, "pan");
    const pd = JSON.parse(readFileSync(join(f.dir, "primer.json"), "utf8"));
    expect(pd.xiangqi.lessons.pan.state).toBe("done");
    expect(bondFile(f).flow.map((e: { ev: string; pts: number }) => `${e.ev}:${e.pts}`)).toEqual(["teach:1"]);
    expect(ledgerFile(f).items.map((i: { kind: string; text: string }) => `${i.kind}:${i.text}`)).toEqual(["shi:她教你下象棋的第一课 · 盘"]);
    const ending = f.calls.find((c) => c.req.kind === "ending")!;
    expect(ending.req.state).toContain("棋枰 · 启蒙 · 象棋 · 第一课 · 盘（这一课讲：");
    expect(ending.req.state).toContain("自己做对 6 道");
    expect(ending.req.fallback).toMatchObject({ kind: "primer-lesson-done" });
    // 做对一道说一声（台词），最后一道不说（课末那句）
    expect(f.reacts.filter((r) => r.line?.kind === "primer-right" || r.line?.kind === "primer-try-right").length).toBe(5);
    expect(existsSync(join(f.dir, "records", "index.json")) ? f.index().length : 0).toBe(0);
    // 重学：不加分、不记旧事
    doLesson(f, "pan");
    expect(bondFile(f).flow.length).toBe(1);
    expect(ledgerFile(f).items.length).toBe(1);
  });

  it("乱报的一道（trace 对不上）不算；少一道不算学完", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.page({ type: "primer-open", game: "xiangqi", lesson: "che", restart: false, puzzle: 0 });
    f.page({ type: "primer-step", game: "xiangqi", lesson: "che", id: "xq-che-1", own: true, demo: false, errors: 0, trace: { moves: [mv("a4a7")] } });
    for (const p of lp("che").slice(1)) f.page({ type: "primer-step", game: "xiangqi", lesson: "che", id: p.id, own: true, demo: false, errors: 0, trace: rightTrace(p.id) });
    f.page({ type: "primer-done", game: "xiangqi", lesson: "che" });
    expect(JSON.parse(readFileSync(join(f.dir, "primer.json"), "utf8")).xiangqi.lessons.che.state).toBe("learning");
    expect(f.calls.filter((c) => c.req.kind === "ending")).toEqual([]);
  });

  it("第 3 次错：叫一次模型说句宽心的（一课最多一次，叫不了就不说）", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.page({ type: "primer-open", game: "xiangqi", lesson: "ma", restart: false, puzzle: 0 });
    f.page({ type: "primer-stuck", game: "xiangqi", lesson: "ma", id: "xq-ma-1" });
    f.page({ type: "primer-stuck", game: "xiangqi", lesson: "ma", id: "xq-ma-2" });
    const m = f.calls.filter((c) => c.req.kind === "moment");
    expect(m.length).toBe(1);
    expect(m[0].req.fallback).toBeUndefined();
    expect(m[0].req.event).toContain("错了第 3 次");
  });

  it("考一道、整套结业题：核过才算；全对结业 +3（first）、旧事「你考过了象棋的启蒙」", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.page({ type: "primer-exam", game: "xiangqi", scope: "ma", results: [{ id: "xq-ma-x", ok: true, trace: { picks: [0] } }] });
    expect(JSON.parse(readFileSync(join(f.dir, "primer.json"), "utf8")).xiangqi.lessons.ma).toBeUndefined();
    f.page({ type: "primer-exam", game: "xiangqi", scope: "all", results: FINAL.map((id: string) => ({ id, ok: true, trace: rightTrace(id) })) });
    const pd = JSON.parse(readFileSync(join(f.dir, "primer.json"), "utf8"));
    expect(pd.xiangqi.examPassed).toBe(true);
    expect(pd.xiangqi.lessons.pan.state).toBe("skipped");
    expect(bondFile(f).flow.map((e: { ev: string; key?: string }) => `${e.ev}:${e.key}`)).toEqual(["first:primer:xiangqi"]);
    expect(ledgerFile(f).items.map((i: { text: string }) => i.text)).toEqual(["你考过了象棋的启蒙"]);
    expect(f.reacts.at(-1)?.line?.kind).toBe("primer-exam-pass");
  });

  it("事迹（接口 1.37）：结业题全过，报一次「学完了象棋启蒙」；没有 cirra.deeds 的老 Cirra 照常结业不出错", () => {
    const f = fake({ deeds: true });
    f.page({ type: "ready" });
    f.page({ type: "primer-exam", game: "xiangqi", scope: "all", results: FINAL.map((id: string) => ({ id, ok: true, trace: rightTrace(id) })) });
    expect(f.deeds).toEqual([{ kind: "primer-done", weight: "medium", text: "学完了象棋启蒙的全部课。", ref: "xiangqi" }]);
    const old = fake();
    old.page({ type: "ready" });
    old.page({ type: "primer-exam", game: "xiangqi", scope: "all", results: FINAL.map((id: string) => ({ id, ok: true, trace: rightTrace(id) })) });
    expect(JSON.parse(readFileSync(join(old.dir, "primer.json"), "utf8")).xiangqi.examPassed).toBe(true);
    expect(old.deeds).toEqual([]);
  });

  it("事迹：第十课那一盘下完学完了，报一次", () => {
    const f = fake({ deeds: true });
    f.page({ type: "ready" });
    f.page({ type: "prefs", prefs: { mode: "primer", game: "xiangqi" } });
    f.page({ type: "game-start", game: "xiangqi", level: "easy", mode: "guide", herColor: "black", by: "page", handicap: "knights", giver: "her", primer: true });
    f.page({ type: "xq-move", turn: 1, move: mv("h2e2"), by: "you" });
    f.page({ type: "xq-move", turn: 2, move: mv("h7e7"), by: "her" });
    f.page({ type: "game-end", game: "xiangqi", level: "easy", mode: "guide", result: "her", resigned: true, moves: 2, yourMoves: 1, undos: 0, herColor: "black", reason: "resign", handicap: "knights", giver: "her" });
    expect(f.deeds.filter((d) => d.kind === "primer-done")).toEqual([{ kind: "primer-done", weight: "medium", text: "学完了象棋启蒙的全部课。", ref: "xiangqi" }]);
  });

  it("第十课那一盘：开局台词换成启蒙那句，下完这一课学过、结业，终局那句提议以后下指点局；玩法换成指点", async () => {
    const f = fake();
    f.page({ type: "ready" });
    f.page({ type: "prefs", prefs: { mode: "primer", game: "xiangqi" } });
    f.page({ type: "game-start", game: "xiangqi", level: "easy", mode: "guide", herColor: "black", by: "page", handicap: "knights", giver: "her", primer: true });
    expect(openLine(f)?.kind).toBe("primer-game");
    f.page({ type: "xq-move", turn: 1, move: mv("h2e2"), by: "you" });
    f.page({ type: "xq-move", turn: 2, move: mv("h7e7"), by: "her" });
    f.page({ type: "game-end", game: "xiangqi", level: "easy", mode: "guide", result: "her", resigned: true, moves: 2, yourMoves: 1, undos: 0, herColor: "black", reason: "resign", handicap: "knights", giver: "her" });
    const pd = JSON.parse(readFileSync(join(f.dir, "primer.json"), "utf8"));
    expect(pd.xiangqi.lessons.ju.state).toBe("done");
    expect(pd.xiangqi.doneAt).not.toBeNull();
    const ending = f.calls.filter((c) => c.req.kind === "ending").at(-1)!;
    expect(ending.req.event).toContain("学完了象棋的启蒙（结业）");
    expect(ending.req.style).toContain("指点局");
    expect(f.posts.filter((p) => p.type === "prefs").at(-1).prefs.mode).toBe("guide");
    expect(ledgerFile(f).items.map((i: { text: string }) => i.text)).toContain("你学完了象棋的启蒙");
  });

  it("学完以后第一盘「棋逢对手」的试探局：不改水平分，只换开局那句（一次）", () => {
    const f = fake({
      files: {
        "primer.json": JSON.stringify({ v: 1, asked: { xiangqi: "teach" }, xiangqi: { lessons: {}, current: null, doneAt: 1, told: { start: true, hard: false, done: true } } }),
      },
    });
    f.page({ type: "ready" });
    f.page({ type: "game-start", game: "xiangqi", level: "adaptive", mode: "play", herColor: "black", by: "page" });
    expect(openLine(f)?.kind).toBe("primer-probe");
    expect(f.calls.at(-1)!.req.event).toContain("刚学完启蒙");
    f.page({ type: "game-start", game: "xiangqi", level: "adaptive", mode: "play", herColor: "black", by: "page" });
    expect(f.reacts.at(-1)?.line?.kind).not.toBe("primer-probe");
  });

  it("侧边栏里问的：给这一课讲过的规则原文，叫 asked", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.page({ type: "primer-q", game: "xiangqi", text: "什么是长将？", lesson: "ma" });
    const c = f.calls.at(-1)!;
    expect(c.req.kind).toBe("asked");
    expect(c.req.state).toContain("马先直走一格");
    expect(c.req.state).toContain("启蒙没讲");
  });

  it("清掉启蒙的进度：只清它，不动棋缘", () => {
    const f = fake();
    f.page({ type: "ready" });
    doLesson(f, "pan");
    f.page({ type: "primer-reset", game: "xiangqi" });
    expect(JSON.parse(readFileSync(join(f.dir, "primer.json"), "utf8")).xiangqi).toBeNull();
    expect(bondFile(f).flow.length).toBe(1);
    expect(ledgerFile(f).items.length).toBe(1);
  });
});

// ── 局后深算────────────

describe("局后深算", () => {
  // 钟每问一次走一秒（测试的 rng 是常数：同一秒里第二局的记录 id 会撞）
  const seeded = () => {
    let t = Date.now();
    return fake({
      files: { "level.json": JSON.stringify({ v: 1, kinds: { gomoku: { mu: 1300, sigma: 90, n: 20, at: 0, bias: 0, rung: "G4", recent: [], probe: null, shift: {} } }, seeded: ["gomoku"] }) },
      now: () => (t += 1000),
    });
  };
  const level = (f: ReturnType<typeof fake>) => JSON.parse(readFileSync(join(f.dir, "level.json"), "utf8")).kinds.gomoku;
  const deepAsk = (f: ReturnType<typeof fake>) => f.posts.filter((p) => p.type === "deep-review").at(-1);

  it("一局完了：先用浅的更新；叫页面深算你算数的那几手（剔掉前 4 手），带着这局的着法", () => {
    const f = seeded();
    f.page({ type: "ready" });
    f.begin({ level: "adaptive", rung: "G4" });
    playLong(f, 31, 0);
    f.page(end({ level: "adaptive", moves: 31, yourMoves: 16 }));
    const ask = deepAsk(f);
    expect(ask).toMatchObject({ type: "deep-review", game: "gomoku" });
    expect(ask.moves).toEqual(LONG.slice(0, 31));
    // 你执黑：第 1、3、5…… 手；前 4 手不算
    expect(ask.turns).toEqual(Array.from({ length: 12 }, (_, i) => 9 + 2 * i));
    expect(level(f).n).toBe(21);
  });

  it("深算回来：换掉浅的那份（不是再加一次），观测打 dp；同一份再来一次不认；下一局的级重推", () => {
    const f = seeded();
    f.page({ type: "ready" });
    f.begin({ level: "adaptive", rung: "G4" });
    playLong(f, 31, 0);
    f.page(end({ level: "adaptive", moves: 31, yourMoves: 16 }));
    const shallow = level(f);
    const ask = deepAsk(f);
    const plans = f.posts.filter((p) => p.type === "adapt").length;
    const result = { type: "deep-result", game: "gomoku", token: ask.token, items: ask.turns.map((turn: number) => ({ turn, before: 0, diff: 40 })) };
    f.page(result);
    const deep = level(f);
    expect(deep.n).toBe(shallow.n);
    expect(deep.recent).toHaveLength(shallow.recent.length);
    expect(deep.recent.at(-1).dp).toBe(true);
    // 深算说每一手都是大错：表现分比浅的（每手 0 差）低得多
    expect(deep.recent.at(-1).p).toBeLessThan(shallow.recent.at(-1).p);
    expect(deep.mu).toBeLessThan(shallow.mu);
    expect(f.posts.filter((p) => p.type === "adapt").length).toBe(plans + 1);
    f.page(result);
    expect(level(f)).toEqual(deep);
  });

  it("没算完就开了新局：叫页面停，水平分留着浅的那份；晚到的结果不认", () => {
    const f = seeded();
    f.page({ type: "ready" });
    f.begin({ level: "adaptive", rung: "G4" });
    playLong(f, 31, 0);
    f.page(end({ level: "adaptive", moves: 31, yourMoves: 16 }));
    const shallow = level(f);
    const ask = deepAsk(f);
    f.begin({ level: "adaptive", rung: "G4" });
    expect(f.posts.at(-1)?.type === "deep-stop" || f.posts.some((p) => p.type === "deep-stop")).toBe(true);
    f.page({ type: "deep-result", game: "gomoku", token: ask.token, items: ask.turns.map((turn: number) => ({ turn, before: 0, diff: 40 })) });
    expect(level(f)).toEqual(shallow);
    expect(level(f).recent.at(-1).dp).toBeUndefined();
  });

  it("算数的手不到 8 手：不深算；指点局（五子棋）整局不算，也不深算", () => {
    const f = seeded();
    f.page({ type: "ready" });
    f.begin({ level: "adaptive", rung: "G4" });
    playLong(f, 21, 0);
    f.page(end({ level: "adaptive", moves: 21, yourMoves: 11 }));
    expect(deepAsk(f)).toBeUndefined();
    const g = seeded();
    g.page({ type: "ready" });
    g.begin({ mode: "guide" });
    playLong(g, 31, 0);
    g.page(end({ mode: "guide", moves: 31, yourMoves: 16 }));
    expect(deepAsk(g)).toBeUndefined();
  });

  it("深算回来也交给局后反应：按深算重挑关键一手（你的手换成深算的局势），只发「看那一手」，不再叫她", () => {
    const f = seeded();
    f.page({ type: "ready" });
    f.begin({ level: "adaptive", rung: "G4" });
    playLong(f, 31, 0);
    f.page(end({ level: "adaptive", moves: 31, yourMoves: 16 }));
    const ask = deepAsk(f);
    const talks = f.calls.length;
    // 浅分析里每一手都是 0 分（没有关键一手）；深算说你第 21 手从 +10 掉到 −50
    f.page({ type: "deep-result", game: "gomoku", token: ask.token, items: ask.turns.map((turn: number) => ({ turn, before: 10, diff: turn === 21 ? 60 : 0 })) });
    const key = f.posts.filter((p) => p.type === "key-move").at(-1);
    expect(key).toMatchObject({ type: "key-move", turn: 21 });
    expect(typeof key.recordId).toBe("string");
    expect(f.calls.filter((c) => c.req.kind === "ending").length).toBe(f.calls.slice(0, talks).filter((c) => c.req.kind === "ending").length);
  });

  it("parse：deep-result 查格式", () => {
    expect(parse({ type: "deep-result", game: "gomoku", token: "d1", items: [{ turn: 9, before: 12, diff: 3 }] })).toEqual({
      type: "deep-result",
      game: "gomoku",
      token: "d1",
      items: [{ turn: 9, before: 12, diff: 3 }],
    });
    expect(parse({ type: "deep-result", game: "go", token: "d1", items: [] })).toBeNull();
    expect(parse({ type: "deep-result", game: "gomoku", token: "d1", items: [{ turn: 0 }] })).toBeNull();
    expect(parse({ type: "deep-result", game: "gomoku", token: "d1", items: [{ turn: 3, before: null, diff: null }] })).toMatchObject({ items: [{ turn: 3, before: null, diff: null }] });
  });
});

describe("围棋启蒙、指点局（docs/primer.md §3、docs/go.md G2）", async () => {
  const { lessonPuzzles: lp, FINAL_EXAM: FINAL } = await import("../web/primer-go-bank.js");
  const { goRightTrace } = await import("./primer-go-helpers.js");
  const { Game } = await import("../web/go-rules.js");
  const bondFile = (f: ReturnType<typeof fake>) => JSON.parse(readFileSync(join(f.dir, "bond.json"), "utf8"));
  const ledgerFile = (f: ReturnType<typeof fake>) => JSON.parse(readFileSync(join(f.dir, "ledger.json"), "utf8"));
  const primerFile = (f: ReturnType<typeof fake>) => JSON.parse(readFileSync(join(f.dir, "primer.json"), "utf8"));
  const doLesson = (f: ReturnType<typeof fake>, lesson: string) => {
    f.page({ type: "primer-open", game: "go", lesson, restart: false, puzzle: 0 });
    for (const p of lp(lesson)) f.page({ type: "primer-step", game: "go", lesson, id: p.id, own: true, demo: false, errors: 0, trace: goRightTrace(p.id) });
    f.page({ type: "primer-done", game: "go", lesson });
  };
  /** 一盘合法的 9 路棋（让 4 子时白先）：从左上往右下挑能下的点，n 手。 */
  const legalMoves = (n: number, handicap = 0) => {
    const g = new Game({ size: 9, handicap });
    const out: number[] = [];
    for (let c = 0; out.length < n && c < 400; c++) {
      const cell = (c * 7) % 81;
      if (g.play(cell)) out.push(cell);
    }
    return out;
  };

  it("第一次选围棋问一次「会下吗」（台词 primer-ask-go）；答「不会，你教我」开蒙那句换成围棋的；不再问", () => {
    const f = fake();
    f.page({ type: "ready" });
    expect(f.posts.filter((p) => p.type === "primer").map((p) => [p.game, p.needAsk])).toEqual([
      ["xiangqi", true],
      ["go", true],
    ]);
    f.page({ type: "primer-asking", game: "go" });
    expect(f.reacts.at(-1)?.line?.kind).toBe("primer-ask-go");
    f.page({ type: "primer-ask", game: "go", answer: "teach" });
    expect(f.reacts.at(-1)?.line?.kind).toBe("primer-open-go");
    expect(f.posts.filter((p) => p.type === "primer" && p.game === "go").at(-1)).toMatchObject({ needAsk: false, view: { asked: "teach" } });
    // 象棋那一份不动
    expect(primerFile(f).asked).toEqual({ xiangqi: null, go: "teach" });
  });

  it("下过围棋的不问", () => {
    const f = fake();
    f.page({ type: "game-start", game: "go", level: "normal", mode: "play", herColor: "white", by: "page", size: 9, handicap: 0 });
    f.page({ type: "game-end", game: "go", level: "normal", mode: "play", result: "her", resigned: true, moves: 2, yourMoves: 1, undos: 0, herColor: "white", size: 9, handicap: 0 });
    f.page({ type: "ready" });
    expect(f.posts.filter((p) => p.type === "primer" && p.game === "go").at(-1)!.needAsk).toBe(false);
  });

  it("学完第一课 · 气：核过每一道；默契 +1、记开蒙「她教你下围棋的第一课 · 气」、课末叫一次模型（state 是这一课的规则原文）", () => {
    const f = fake();
    f.page({ type: "ready" });
    doLesson(f, "qi");
    expect(primerFile(f).go.lessons.qi.state).toBe("done");
    expect(bondFile(f).flow.map((e: { ev: string; pts: number }) => `${e.ev}:${e.pts}`)).toEqual(["teach:1"]);
    expect(ledgerFile(f).items.map((i: { kind: string; text: string; game: string }) => `${i.game}:${i.kind}:${i.text}`)).toEqual(["go:shi:她教你下围棋的第一课 · 气"]);
    const ending = f.calls.find((c) => c.req.kind === "ending")!;
    expect(ending.req.state).toContain("棋枰 · 启蒙 · 围棋 · 第一课 · 气（这一课讲：上下左右挨着的空点才是气");
    expect(ending.req.state).toContain("自己做对 6 道");
  });

  it("乱报的一道（征子题报一手不叫吃的）不算，这一课不算学完", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.page({ type: "primer-open", game: "go", lesson: "ti", restart: false, puzzle: 0 });
    for (const p of lp("ti")) f.page({ type: "primer-step", game: "go", lesson: "ti", id: p.id, own: true, demo: false, errors: 0, trace: p.id === "go-ti-5" ? { moves: [0] } : goRightTrace(p.id) });
    f.page({ type: "primer-done", game: "go", lesson: "ti" });
    expect(primerFile(f).go.lessons.ti.state).toBe("learning");
  });

  it("整套结业题全对：前七课学过（跳过）、结业 +3、旧事「你考过了围棋的启蒙」", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.page({ type: "primer-exam", game: "go", scope: "all", results: FINAL.map((id: string) => ({ id, ok: true, trace: goRightTrace(id) })) });
    const pd = primerFile(f);
    expect(pd.go.examPassed).toBe(true);
    expect(pd.go.lessons.shu.state).toBe("skipped");
    expect(pd.go.lessons.ju).toBeUndefined();
    expect(ledgerFile(f).items.map((i: { text: string }) => i.text)).toEqual(["你考过了围棋的启蒙"]);
  });

  it("第八课那一盘（9 路指点、她让 4 子）：开局台词换成启蒙那句；下完这一课学过、结业，玩法换成指点", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.page({ type: "prefs", prefs: { mode: "primer", game: "go" } });
    f.page({ type: "game-start", game: "go", level: "easy", mode: "guide", herColor: "white", by: "page", size: 9, handicap: 4, primer: true });
    expect(openLine(f)?.kind).toBe("primer-game-go");
    expect(f.calls.at(-1)!.req.event).toContain("启蒙第八课那一盘");
    const moves = legalMoves(4, 4);
    moves.forEach((cell, k) => f.page({ type: "go-move", turn: k + 1, cell, by: k % 2 === 0 ? "her" : "you", captured: 0, ko: false }));
    f.page({ type: "game-end", game: "go", level: "easy", mode: "guide", result: "her", resigned: true, moves: 4, yourMoves: 2, undos: 0, herColor: "white", size: 9, handicap: 4 });
    const pd = primerFile(f);
    expect(pd.go.lessons.ju.state).toBe("done");
    expect(pd.go.doneAt).not.toBeNull();
    const ending = f.calls.filter((c) => c.req.kind === "ending").at(-1)!;
    expect(ending.req.event).toContain("学完了围棋的启蒙（结业）");
    expect(f.posts.filter((p) => p.type === "prefs").at(-1).prefs.mode).toBe("guide");
    expect(ledgerFile(f).items.map((i: { text: string }) => i.text)).toContain("你学完了围棋的启蒙");
    expect(f.index()[0]).toMatchObject({ game: "go", mode: "guide" });
  });

  it("指点局：拦了一手说「确定吗？」；收回改下没问题记「她教你」（拦下改对）、默契 teach；棋缘接上（下完一局）、不记仇", () => {
    const f = fake();
    f.page({ type: "game-start", game: "go", level: "normal", mode: "guide", herColor: "white", by: "page", size: 9, handicap: 0 });
    expect(openLine(f)?.kind).toBe("go-guide-open");
    expect(f.calls.at(-1)!.req.state).toContain("这是指点局");
    const moves = legalMoves(32);
    f.page({ type: "go-confirm", turn: 1, cell: moves[0] });
    expect(f.reacts.at(-1)?.line?.kind).toBe("confirm");
    moves.forEach((cell, k) => {
      const by = k % 2 === 0 ? "you" : "her";
      f.page({ type: "go-move", turn: k + 1, cell, by, captured: 0, ko: false, ...(k === 0 ? { help: ["confirm", "retracted"] } : {}) });
      f.page({ type: "go-ply", turn: k + 1, before: { winrate: 0.5, top: [{ cell, visits: 100, winrate: 0.5 }] }, after: { winrate: 0.5, top: [] } });
    });
    // 每一手的分析存进对局记录（给以后的围棋梯子）
    f.page({ type: "game-end", game: "go", level: "easy", mode: "guide", result: "her", resigned: true, moves: 32, yourMoves: 16, undos: 0, herColor: "white", size: 9, handicap: 0 });
    const rec = JSON.parse(readFileSync(join(f.dir, "records", f.index()[0].id.slice(0, 4) + "-" + f.index()[0].id.slice(4, 6), `${f.index()[0].id}.json`), "utf8"));
    expect(rec.moves[0]).toMatchObject({ help: ["confirm", "retracted"], score: expect.any(Number) });
    const items = ledgerFile(f).items.map((i: { kind: string; text: string; game: string }) => `${i.game}:${i.kind}:${i.text}`);
    expect(items).toContain("go:shi:她拦下你一步坏棋，你改对了");
    expect(items.every((t: string) => t.includes(":shi:") || t.includes(":en:"))).toBe(true);
    const flow = bondFile(f).flow.map((e: { ev: string }) => e.ev);
    expect(flow).toContain("game");
    expect(flow).toContain("teach");
  });

  it("围棋也管解说时机（0.57.0 以前围棋的那句从没记下、撤不掉）：开局那句过了 4 手还没说完就撤", () => {
    const f = fake();
    f.page({ type: "game-start", game: "go", level: "normal", mode: "play", herColor: "white", by: "page", size: 9, handicap: 0 });
    const opening = f.calls.at(-1)!;
    expect(opening.req.kind).toBe("opening");
    const moves = legalMoves(4);
    moves.forEach((cell, k) => {
      f.page({ type: "go-move", turn: k + 1, cell, by: k % 2 === 0 ? "you" : "her", captured: 0, ko: false });
      expect(opening.cancelled).toBe(k === 3);
    });
  });

  it("你问「提示」「这步怎么样」：照分析的事实（推荐点、这一手的档），不说目数", () => {
    const f = fake();
    f.page({ type: "game-start", game: "go", level: "normal", mode: "guide", herColor: "white", by: "page", size: 9, handicap: 0 });
    const moves = legalMoves(2);
    moves.forEach((cell, k) => {
      f.page({ type: "go-move", turn: k + 1, cell, by: k % 2 === 0 ? "you" : "her", captured: 0, ko: false });
      f.page({ type: "go-ply", turn: k + 1, before: { winrate: 0.5, top: [{ cell: 40, visits: 900, winrate: 0.55 }] }, after: { winrate: 0.5, top: [{ cell: 40, visits: 900, winrate: 0.55 }, { cell: 31, visits: 800, winrate: 0.54 }] } });
    });
    f.page({ type: "ask", text: "提示", preset: "hint" });
    expect(f.calls.at(-1)!.req).toMatchObject({ kind: "hint", event: expect.stringContaining("推荐 E5、E6") });
    f.page({ type: "ask", text: "这步怎么样", preset: "this-move" });
    expect(f.calls.at(-1)!.req.event).toMatch(/主人问自己第 1 手（.+）怎么样：/);
    expect(f.calls.at(-1)!.req.style).toContain("别说目数");
  });
});

describe("一局下完的时刻（finale.ts，接口 1.32）", () => {
  it("五子棋她赢了：她 cheer（只做动作不说话），ending 带 happy、退路是终局那句；记下来的那一局写着是哪一行", () => {
    const f = fake();
    f.begin();
    f.page(end({ result: "her", moves: 9 }));
    expect(f.reacts.at(-1)).toMatchObject({ emotion: "happy", moment: "cheer" });
    expect(f.reacts.at(-1)!.line).toBeUndefined();
    expect(endLineOf(f)?.kind).toBe("she-won");
    expect(f.calls.find((c) => c.req.kind === "ending")!.req.emotion).toBe("happy");
    expect(JSON.parse(readFileSync(join(f.dir, "aftermath.json"), "utf8")).last.finale).toBe("she-won");
  });

  it("你赢了全力以赴的她：you-won-hard + stunned；认真档赢了 pout；你认输照旧 annoyed", () => {
    const f = fake();
    f.begin({ level: "hard" });
    f.page(end({ level: "hard" }));
    expect(f.reacts.at(-1)).toMatchObject({ emotion: "surprised", moment: "stunned" });
    expect(f.reacts.at(-1)!.line).toBeUndefined();
    expect(endLineOf(f)?.kind).toBe("you-won-hard");
    f.begin();
    f.page(end());
    expect(f.reacts.at(-1)).toMatchObject({ emotion: "sad", moment: "pout" });
    expect(f.reacts.at(-1)!.line).toBeUndefined();
    expect(endLineOf(f)?.kind).toBe("you-won");
    f.begin();
    f.page(end({ result: "her", resigned: true, moves: 6 }));
    expect(f.reacts.at(-1)).toMatchObject({ moment: "annoyed" });
    expect(f.reacts.at(-1)!.line).toBeUndefined();
    expect(endLineOf(f)?.kind).toBe("resign");
  });

  it("终局只说一句：没有 games.talk 又没有别的要说，直接说那句台词、带动作", () => {
    const f = fake({ talk: false });
    f.begin();
    const n = f.reacts.length;
    f.page(end({ result: "her", moves: 9 }));
    expect(f.reacts.slice(n).map((r) => r.line?.kind)).toEqual(["she-won"]);
    expect(f.reacts.at(-1)).toMatchObject({ emotion: "happy", moment: "cheer" });
  });

  it("旧主线（1.31）：cheer 退回 greet、pout 退回 annoyed", () => {
    const f = fake({ api: "1.31" });
    f.begin();
    f.page(end({ result: "her", moves: 9 }));
    expect(f.reacts.at(-1)).toMatchObject({ moment: "greet" });
    expect(f.reacts.at(-1)!.line).toBeUndefined();
    expect(endLineOf(f)?.kind).toBe("she-won");
    f.begin();
    f.page(end());
    expect(f.reacts.at(-1)).toMatchObject({ moment: "annoyed" });
    expect(f.reacts.at(-1)!.line).toBeUndefined();
    expect(endLineOf(f)?.kind).toBe("you-won");
  });

  it("围棋数子只赢 1 目：险胜那句 + relieved；象棋她赢了 cheer", () => {
    const f = fake();
    f.page({ type: "game-start", game: "go", level: "normal", mode: "play", herColor: "white", by: "page", size: 13, handicap: 0 });
    f.page({ type: "game-end", game: "go", level: "normal", mode: "play", result: "her", resigned: false, moves: 120, yourMoves: 60, undos: 0, herColor: "white", size: 13, handicap: 0, margin: 1 });
    expect(f.reacts.at(-1)).toMatchObject({ emotion: "happy", moment: "relieved" });
    expect(f.reacts.at(-1)!.line).toBeUndefined();
    expect(endLineOf(f)?.kind).toBe("she-won-close");
    const g = fake();
    g.page({ type: "game-start", game: "xiangqi", level: "normal", mode: "play", herColor: "black", by: "page" });
    g.page({ type: "game-end", game: "xiangqi", level: "normal", mode: "play", result: "her", resigned: false, moves: 40, yourMoves: 20, undos: 0, herColor: "black", reason: "mate" });
    expect(g.reacts.at(-1)).toMatchObject({ moment: "cheer" });
    expect(g.reacts.at(-1)!.line).toBeUndefined();
    expect(endLineOf(g)?.kind).toBe("xq-she-won");
  });
});

describe("棋缘 Q2（docs/board-games/bond.md §3.3、§3.5）", () => {
  const DAY = 86_400_000;
  const ALL = ["recall", "mimic", "naming", "wager", "critique", "month", "blitz", "series", "renju", "mirror"];
  const ym = () => `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}`;
  const bondJson = (o: Record<string, unknown> = {}) =>
    JSON.stringify({ v: 1, total: 150, carry: 150, flow: [], days: ["2026-11-01"], played: 40, stage: 2, stages: [], told: 2, firsts: [], streak: {}, recent: [], reviewed: [], today: { day: "", games: 0, points: 0 }, unlocked: ALL.map((id) => ({ id, at: Date.now() - DAY })), lastGameAt: Date.now() - DAY, topics: { month: ym(), critiqueAt: Date.now() }, ...o });
  const bondOf = (f: { dir: string }) => JSON.parse(readFileSync(join(f.dir, "bond.json"), "utf8"));
  const ledgerOf = (f: { dir: string }) => (existsSync(join(f.dir, "ledger.json")) ? JSON.parse(readFileSync(join(f.dir, "ledger.json"), "utf8")) : { items: [] });
  const lastOf = (f: { posts: any[] }, type: string) => [...f.posts].reverse().find((p) => p.type === type);
  const opening = (f: ReturnType<typeof fake>) => f.calls.filter((c) => c.req.kind === "opening").at(-1)!.req;
  const ending = (f: ReturnType<typeof fake>) => f.calls.filter((c) => c.req.kind === "ending").at(-1)!;
  /** 一局不一样的棋（前 3 手同 GAME，后面换着下，这样不算「和最近的局一样」）。 */
  const playVar = (f: ReturnType<typeof fake>, n: number, seed: number) => {
    const cells = [...GAME.slice(0, 3)];
    for (let c = seed * 7; cells.length < n; c = (c + 11) % 225) if (!cells.includes(c)) cells.push(c);
    cells.forEach((cell, k) => f.page({ type: "move", turn: k + 1, cell, by: k % 2 ? "her" : "you" }));
  };

  it("赌注：落子前定下；你输了下一盘照着摆、上沿写着，算了的局下完算兑现（+1 默契、记一件恩）", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const t0 = Date.now();
    const f = fake({ files: { "bond.json": bondJson() } });
    f.page({ type: "ready" });
    f.begin();
    expect(lastOf(f, "wager").wager).toMatchObject({ can: true, open: true, cur: null });
    f.page({ type: "wager-set", stake: "second" });
    expect(lastOf(f, "wager").wager.cur).toMatchObject({ stake: "second", by: "you" });
    expect(f.reacts.at(-1)!.line?.kind).toBe("wager-set");
    f.play(10);
    // 落了子就不能再改
    expect(lastOf(f, "wager").wager.open).toBe(false);
    f.page(end({ moves: 10, yourMoves: 5, thinkMs: 20_000, result: "her" }));
    expect(ending(f).req.event).toContain("这盘赌的是「执后手」：主人输了");
    expect(bondOf(f).wager.owe).toMatchObject({ stake: "second", loser: "you" });
    vi.setSystemTime(t0 + 60_000);
    f.begin({ herColor: "black" });
    expect(opening(f).state).toContain("上一盘主人赌输了（赌的是：输的人下一盘执后手）：这盘你执后手");
    expect(lastOf(f, "wager").wager.owe).toMatchObject({ on: true, loser: "you", text: "这盘你执后手" });
    playVar(f, 12, 1);
    f.page(end({ moves: 12, yourMoves: 6, thinkMs: 24_000, result: "her" }));
    const b = bondOf(f);
    expect(b.wager.owe).toBeUndefined();
    expect(b.flow.some((e: { ev: string; pts: number }) => e.ev === "wager" && e.pts === 1)).toBe(true);
    expect(ledgerOf(f).items.map((i: { text: string }) => i.text)).toContain("你兑现了赌注");
    vi.useRealTimers();
  });

  it("赌注：你赖账——她记一件「趣」（裂缝，下一盘下完才过去）、说一句，不加默契；她输了下一盘开局先认", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const t0 = Date.now();
    const owe = { stake: "undo", loser: "you", game: "gomoku", at: t0 - DAY };
    const f = fake({ files: { "bond.json": bondJson({ wager: { owe, history: [{ ...owe, by: "you", end: "owed" }] } }) } });
    f.page({ type: "ready" });
    f.begin();
    expect(lastOf(f, "wager").wager.owe).toMatchObject({ on: true, text: "这盘你不许悔棋" });
    f.page({ type: "wager-welch" });
    expect(f.reacts.at(-1)!.line?.kind).toBe("wager-welch");
    const item = ledgerOf(f).items.find((i: { key: string }) => i.key === "wager-welch");
    expect(item).toMatchObject({ kind: "qu", crack: true, text: "你赖了一次赌注（不许悔棋）" });
    f.play(10);
    f.page(end({ moves: 10, yourMoves: 5, thinkMs: 20_000 }));
    expect(bondOf(f).flow.some((e: { ev: string }) => e.ev === "wager")).toBe(false);
    // 这一盘里赖的：这盘下完还不算过去
    expect(ledgerOf(f).items.find((i: { key: string }) => i.key === "wager-welch").settled).toBeUndefined();
    // 这一盘没赌；再来一盘她输了的
    const g = fake({ files: { "bond.json": bondJson({ wager: { owe: { stake: "say", loser: "her", game: "xiangqi", at: t0 - DAY }, history: [] } }) } });
    g.page({ type: "ready" });
    g.begin();
    expect(openLine(g)?.kind).toBe("wager-pay");
    expect(opening(g).style).toContain("愿赌服输");
    vi.useRealTimers();
    await flush();
  });

  it("赌注：你开的她可以不应（刚输给你的那样）；欠一句你赢了挑一句，下一盘开局她原话说出口", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const t0 = Date.now();
    const lost = { at: t0 - DAY, game: "gomoku", stake: "second", by: "you", loser: "her", end: "paid" };
    const f = fake({ files: { "bond.json": bondJson({ stage: 4, unlocked: [...ALL, "wager2", "wager3"].map((id) => ({ id, at: t0 - DAY })), wager: { history: [lost] } }) } });
    f.page({ type: "ready" });
    f.begin();
    expect(lastOf(f, "wager").wager.stakes.map((s: { stake: string }) => s.stake)).toEqual(["second", "undo", "say", "nick", "grip", "ink"]);
    f.page({ type: "wager-set", stake: "second" });
    expect(lastOf(f, "wager").wager).toMatchObject({ cur: null, refused: { stake: "second", name: "执后手" } });
    expect(f.reacts.at(-1)!.line?.kind).toBe("wager-refuse");
    // 一天只不应一次
    f.page({ type: "wager-set", stake: "say" });
    expect(lastOf(f, "wager").wager).toMatchObject({ cur: { stake: "say", by: "you" }, refused: null });
    f.play(10);
    f.page(end({ moves: 10, yourMoves: 5, thinkMs: 20_000, result: "you" }));
    expect(ending(f).req.event).toContain("这盘赌的是「欠一句」：她输了，她欠主人一句");
    const claim = lastOf(f, "wager").wager.claim;
    expect(claim).toMatchObject({ stake: "say" });
    expect(claim.lines).toContain("其实我在等你来下");
    f.page({ type: "wager-line", line: "其实我在等你来下" });
    expect(bondOf(f).wager.owe).toMatchObject({ stake: "say", loser: "her", line: "其实我在等你来下" });
    expect(lastOf(f, "wager").wager.owe.text).toBe("她欠你一句「其实我在等你来下」");
    vi.setSystemTime(t0 + 60_000);
    const openings = f.calls.filter((c) => c.req.kind === "opening").length;
    f.begin();
    const said = f.reacts.find((r) => r.line?.kind === "wager-owe-say");
    expect(said?.say).toContain("其实我在等你来下");
    // 得原话说：开局只说这一句，不叫 opening
    expect(f.calls.filter((c) => c.req.kind === "opening")).toHaveLength(openings);
    vi.useRealTimers();
  });

  it("赌注：她赢了「起外号」，那一路开局叫她起的名；你改了照样改，算赖账", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const t0 = Date.now();
    const f = fake({ files: { "bond.json": bondJson({ stage: 3, openSeeded: true, unlocked: [...ALL, "wager2"].map((id) => ({ id, at: t0 - DAY })) }) } });
    f.page({ type: "ready" });
    f.begin();
    f.page({ type: "wager-set", stake: "nick" });
    playVar(f, 12, 2);
    f.page(end({ moves: 12, yourMoves: 6, thinkMs: 24_000, result: "her" }));
    const e = ending(f);
    expect(e.req.event).toContain("她给主人这盘那一路开局");
    expect(e.req.style).toContain("起外号");
    e.resolve({ status: "said", text: "就叫它「缩头开局」吧。" });
    await flush();
    const o = bondOf(f).openings.find((x: { name?: string }) => x.name);
    expect(o).toMatchObject({ name: "缩头开局", by: "her", nick: true });
    expect(bondOf(f).wager.history.at(-1)).toMatchObject({ stake: "nick", end: "paid", note: "缩头开局" });
    f.page({ type: "opening-rename", key: o.key, name: "稳扎稳打" });
    expect(ledgerOf(f).items.map((i: { text: string }) => i.text)).toContain("你把她起的外号「缩头开局」改了");
    expect(bondOf(f).openings.find((x: { key: string }) => x.key === o.key)).toMatchObject({ name: "稳扎稳打", by: "you" });
    vi.useRealTimers();
  });

  it("赌注：你赢了「题字」写一行，收进棋谱本那一页带着；「把柄」攥着能翻一次旧账", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const t0 = Date.now();
    const f = fake({ files: { "bond.json": bondJson({ stage: 3, unlocked: [...ALL, "wager2"].map((id) => ({ id, at: t0 - DAY })) }) } });
    f.page({ type: "ready" });
    f.begin();
    f.page({ type: "wager-set", stake: "ink" });
    f.play(10);
    f.page(end({ moves: 10, yourMoves: 5, thinkMs: 20_000, result: "you" }));
    expect(lastOf(f, "wager").wager.claim).toMatchObject({ stake: "ink", max: 20 });
    f.page({ type: "wager-ink", text: "  一子定乾坤  " });
    expect(f.reacts.at(-1)!.line?.kind).toBe("wager-ink");
    const id = f.index()[0].id;
    f.page({ type: "album-add", recordId: id });
    expect(JSON.parse(readFileSync(join(f.dir, "album", `${id}.json`), "utf8")).ink).toEqual({ by: "you", text: "一子定乾坤" });
    // 把柄
    vi.setSystemTime(t0 + 60_000);
    f.begin();
    expect(lastOf(f, "wager").wager.claim).toBeNull();
    f.page({ type: "wager-set", stake: "grip" });
    playVar(f, 12, 3);
    f.page(end({ moves: 12, yourMoves: 6, thinkMs: 24_000, result: "you" }));
    expect(ledgerOf(f).items.map((i: { text: string }) => i.text)).toContain("她赌输了，你攥着她一个把柄");
    vi.setSystemTime(t0 + 120_000);
    f.begin();
    expect(lastOf(f, "wager").wager.grip).toBe(true);
    f.page({ type: "wager-grip" });
    expect(f.reacts.at(-1)!.line?.kind).toBe("wager-grip-you");
    expect(lastOf(f, "wager").wager.grip).toBe(false);
    vi.useRealTimers();
  });

  it("赌注：她只在棋友以后、提过「赌一盘」才有；指点局、让子局不赌", () => {
    const f = fake({ files: { "bond.json": bondJson({ stage: 1, told: 1, unlocked: [{ id: "recall", at: 1 }] }) } });
    f.page({ type: "ready" });
    f.begin();
    expect(lastOf(f, "wager").wager).toMatchObject({ can: false, open: false });
    const g = fake({ files: { "bond.json": bondJson() } });
    g.page({ type: "ready" });
    g.begin({ mode: "guide" });
    expect(lastOf(g, "wager").wager.open).toBe(false);
    g.page({ type: "wager-set", stake: "say" });
    expect(lastOf(g, "wager").wager.cur).toBeNull();
  });

  it("开局起名：同一路下到第 3 次，终局那句请她起名；她说的「」里的名字合格就存下，以后开局下到那一手她叫出来", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const t0 = Date.now();
    const f = fake({ files: { "bond.json": bondJson({ openSeeded: true }) } });
    f.page({ type: "ready" });
    for (const [k, n] of [10, 12, 14].entries()) {
      vi.setSystemTime(t0 + k * 60_000);
      f.begin();
      playVar(f, n, k + 1);
      f.page(end({ moves: n, yourMoves: n / 2, thinkMs: n * 3000 }));
    }
    const e = ending(f);
    expect(e.req.event).toContain("这路开局主人下了 3 次了");
    expect(e.req.style).toContain("「」括起来");
    e.resolve({ status: "said", text: "又是这一路……我叫它「天外飞星」。" });
    await flush();
    expect(bondOf(f).openings.find((o: { name?: string }) => o.name)).toMatchObject({ name: "天外飞星", by: "her", n: 3 });
    expect(lastOf(f, "bond").openings).toEqual([expect.objectContaining({ name: "天外飞星", game: "gomoku" })]);
    vi.setSystemTime(t0 + 5 * 60_000);
    f.begin();
    expect(opening(f).state).toContain("主人常下的开局她起过名：「天外飞星」");
    f.play(2);
    expect(f.reacts.some((r) => r.line?.kind === "opening-name")).toBe(false);
    f.play(3, 2);
    expect(f.reacts.filter((r) => r.line?.kind === "opening-name").map((r) => r.say)).toEqual(["又是「天外飞星」。"]);
    // 改名、删名
    const key = bondOf(f).openings.find((o: { name?: string }) => o.name).key;
    f.page({ type: "opening-rename", key, name: "x" });
    expect(lastOf(f, "opening-rename")).toMatchObject({ key, error: "名字要 2–6 个汉字" });
    f.page({ type: "opening-rename", key, name: "我的开局" });
    expect(lastOf(f, "bond").openings[0]).toMatchObject({ name: "我的开局", by: "you" });
    f.page({ type: "opening-forget", key });
    expect(lastOf(f, "bond").openings).toEqual([]);
    vi.useRealTimers();
  });

  it("新得：到了这一段，以后的开局她一次顺口提一样（叫不了模型说台词）；说了才进「新得」，不重复提", async () => {
    const f = fake({ files: { "bond.json": bondJson({ unlocked: [{ id: "recall", at: 1 }] }) } });
    f.page({ type: "ready" });
    f.begin();
    const req = opening(f);
    expect(req.state).toContain("可以顺口提一句新的：她开始学主人的下法");
    expect(req.style).toContain("别说「解锁」");
    expect(req.fallback).toEqual({ kind: "unlock-mimic" });
    f.calls.filter((c) => c.req.kind === "opening").at(-1)!.resolve({ status: "fallback", reason: "off", text: "你那几手习惯……我也学着下下看。" });
    await flush();
    expect(bondOf(f).unlocked.map((u: { id: string }) => u.id)).toEqual(["recall", "mimic"]);
    expect(lastOf(f, "bond-unlocks").ids).toEqual(["recall", "mimic"]);
    f.begin();
    expect(opening(f).fallback).toEqual({ kind: "unlock-naming" });
  });

  it("三局两胜：开着时上沿写比分，先赢两盘那一局终局带结果；快棋超时说台词、给她「超时」", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const t0 = Date.now();
    const f = fake({ files: { "bond.json": bondJson(), "prefs.json": JSON.stringify({ series: true, blitz: true, adaptOffered: true }) } });
    f.page({ type: "ready" });
    f.begin();
    expect(opening(f).state).toContain("三局两胜：现在主人 0 : 0 她");
    expect(opening(f).state).toContain("快棋：主人每手限 20 秒，超时算输");
    f.play(10);
    f.page(end({ moves: 10, yourMoves: 5, thinkMs: 20_000 }));
    expect(lastOf(f, "series").series).toMatchObject({ game: "gomoku", you: 1, her: 0 });
    vi.setSystemTime(t0 + 60_000);
    f.begin();
    playVar(f, 12, 2);
    f.page(end({ moves: 12, yourMoves: 6, thinkMs: 24_000, result: "her", resigned: true, timeout: true }));
    expect(endLineOf(f)?.kind).toBe("blitz-timeout");
    expect(ending(f).req.event).toContain("快棋里主人超时了，她赢了");
    vi.setSystemTime(t0 + 120_000);
    f.begin();
    playVar(f, 14, 3);
    f.page(end({ moves: 14, yourMoves: 7, thinkMs: 28_000 }));
    expect(ending(f).req.event).toContain("三局两胜这一场完了：主人 2 : 1 赢了");
    expect(lastOf(f, "series").series).toBeNull();
    vi.useRealTimers();
  });

  it("没提过的玩法：设置里开着也不算（页面、插件同一套）", () => {
    const f = fake({ files: { "bond.json": bondJson({ unlocked: [{ id: "recall", at: 1 }] }), "prefs.json": JSON.stringify({ series: true, mirror: true, adaptOffered: true }) } });
    f.page({ type: "ready" });
    f.begin();
    expect(opening(f).state).not.toContain("三局两胜");
    expect(opening(f).state).not.toContain("镜子局");
  });
});

describe("象棋 X3（docs/xiangqi.md §3.4、§1.4）", () => {
  const iccsMove = (t: string) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7);
  const xqStart = (o: Record<string, unknown> = {}) => ({ type: "game-start", game: "xiangqi", level: "normal", mode: "play", herColor: "black", by: "page", handicap: "none", giver: "her", ...o });
  const xqEnd = (o: Record<string, unknown> = {}) =>
    end({ game: "xiangqi", herColor: "black", moves: 16, yourMoves: 8, result: "her", reason: "resign", resigned: true, handicap: "none", giver: "her", herResigned: false, ...o });
  const raw = (score: number, best: [string, number][] = [], pv: string[] = []) => ({ score, mate: 0, depth: 7, best: best.map(([t, sc]) => ({ move: iccsMove(t), score: sc })), pv: pv.map(iccsMove) });
  // 你执红：第 15 步车九平八送车（炮2进3 吃）
  const MOVES = "h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 c3c4 g6g5 h0h6 g7f5 g2e1 f5g7 b0c2 b7b3 a0b0 b3b0".split(" ");
  const before15 = raw(40, [["h6g6", 40]], ["h6g6", "c6c5", "g6g5"]);
  const after15 = raw(460, [["b3b0", 460]], ["b3b0"]);

  function played(f = fake()) {
    f.page(xqStart());
    MOVES.forEach((t, k) => {
      f.page({ type: "xq-move", turn: k + 1, move: iccsMove(t), by: k % 2 ? "her" : "you" });
      // 每一步都报分：第 15 步损失 500 分
      const b = k === 14 ? before15 : raw(k % 2 ? -10 : 10, [[t, k % 2 ? -10 : 10]]);
      const a = k === 14 ? after15 : raw(k % 2 ? 10 : -10, []);
      f.page({ type: "xq-ply", turn: k + 1, before: b, after: a });
    });
    f.page(xqEnd());
    const id = f.index()[0].id as string;
    return { f, id };
  }

  it("复盘讲转折点：插件按记录自己挑（对得上才讲），按页面报的 raw 重拼那一步；讲过的存进记录", async () => {
    const { f, id } = played();
    f.calls.length = 0;
    // 第 15 步是大错（插件挑的）：讲它，带「该走的那一路」
    f.page({ type: "xq-review-say", id, turn: 15, kind: "bad", raws: { 15: [before15, after15] } });
    expect(f.calls.at(-1)!.req.kind).toBe("review");
    expect(f.calls.at(-1)!.req.event).toContain("复盘，讲第 15 步");
    expect(f.calls.at(-1)!.req.event).toContain("该走的那一路（算法算的，棋盘上摆出来了，标 1 2 3）：车二平三 卒3进1 车三退一");
    f.calls.at(-1)!.resolve({ status: "said", text: "八路正对着我的炮，车一出来就被吃了。" });
    await flush();
    // 存进记录了：再要一次直接回存着的，不叫模型
    const n = f.calls.length;
    f.page({ type: "xq-review-say", id, turn: 15, kind: "bad", raws: { 15: [before15, after15] } });
    expect(f.calls.length).toBe(n);
    expect(f.posts.at(-1)).toMatchObject({ type: "review-her", turn: 15, cached: true, text: "八路正对着我的炮，车一出来就被吃了。" });
    // 种类对不上（第 16 步是她吃车，不是你的大错）、第 3 步不是转折点：不讲
    f.page({ type: "xq-review-say", id, turn: 16, kind: "bad", raws: { 16: [after15, raw(-460, [])] } });
    expect(f.posts.at(-1)).toMatchObject({ type: "review-her", turn: 16, reason: "bad" });
    f.page({ type: "xq-review-say", id, turn: 3, kind: "bad", raws: {} });
    expect(f.posts.at(-1)).toMatchObject({ type: "review-her", turn: 3, reason: "bad" });
    // 总评：带开局名
    f.page({ type: "xq-review-say", id, turn: 0, kind: "sum", raws: { 15: [before15, after15] } });
    expect(f.calls.at(-1)!.req.event).toContain("开局：中炮过河车对屏风马左马盘河");
    expect(f.calls.at(-1)!.req.event).toContain("第 15 步 车九平八 大错");
    // 复盘里问这一步
    f.page({ type: "xq-review-ask", id, turn: 15, text: "这步哪里不好？", kind: "bad", raws: { 15: [before15, after15] } });
    expect(f.calls.at(-1)!.req.question).toBe("这步哪里不好？");
    expect(f.calls.at(-1)!.req.event).toContain("复盘里，主人在看第 15 步（这一步是转折点：大错）");
  });

  it("导出棋谱：中文记谱、PGN 存进数据文件夹 exports，回给页面文件名", () => {
    const { f, id } = played();
    f.page({ type: "xq-export", id });
    const out = f.posts.at(-1);
    expect(out).toMatchObject({ type: "xq-exported", id });
    const [pgnName, txtName] = out.files as string[];
    const pgn = readFileSync(join(f.dir, "exports", pgnName), "utf8");
    expect(pgn).toContain('[Format "ICCS"]');
    expect(pgn).toContain("1. H2-E2 H9-G7");
    expect(readFileSync(join(f.dir, "exports", txtName), "utf8")).toContain("  1. 炮二平五 马8进7");
    // 不是象棋的、没有的记录：回 null
    f.page({ type: "xq-export", id: "20200101-000000-0000" });
    expect(f.posts.at(-1)).toEqual({ type: "xq-exported", id: "20200101-000000-0000", files: null });
    expect(out.how).toBe("folder");
  });

  // docs/standalone.md §18
  it("单独运行（给了 saveFile）：PGN、中文记谱也交给浏览器下载，exports 里照样有", () => {
    const got: [string, string][] = [];
    const { f, id } = played(fake({ saveFile: (n, t) => got.push([n, t]) }));
    f.page({ type: "xq-export", id });
    const out = f.posts.at(-1);
    expect(out).toMatchObject({ type: "xq-exported", id, how: "download" });
    expect(got.map(([n]) => n)).toEqual(out.files);
    expect(got[0][1]).toContain('[Format "ICCS"]');
    expect(readFileSync(join(f.dir, "exports", got[1][0]), "utf8")).toBe(got[1][1]);
  });

  // docs/standalone.md §19
  it("桌面版（给了 saveAs）：弹另存为，两个文件一起交过去；存好了回 saved 和选的文件夹，取消了回 unsaved；exports 里照样有", async () => {
    const asked: [string, string][][] = [];
    let answer: { dir: string; names: string[] } | null = { dir: "D:\\棋谱", names: [] };
    const { f, id } = played(fake({ saveAs: async (files) => (asked.push(files), answer && { ...answer, names: files.map(([n]) => n) }) }));
    f.page({ type: "xq-export", id });
    // 等对话框：这时还没回给页面
    expect(f.posts.filter((p) => p.type === "xq-exported")).toHaveLength(0);
    await flush();
    const out = f.posts.at(-1);
    expect(out).toMatchObject({ type: "xq-exported", id, how: "saved", where: "D:\\棋谱" });
    expect(asked[0].map(([n]) => n)).toEqual(out.files);
    expect(readFileSync(join(f.dir, "exports", out.files[0]), "utf8")).toBe(asked[0][0][1]);
    answer = null;
    f.page({ type: "xq-export", id });
    await flush();
    expect(f.posts.at(-1)).toMatchObject({ type: "xq-exported", id, how: "unsaved", files: out.files });
  });

  it("桌面版：选的地方写不进去，当没存成（files: null）", async () => {
    const { f, id } = played(fake({ saveAs: async () => Promise.reject("D:\\x.pgn：拒绝访问。") }));
    f.page({ type: "xq-export", id });
    await flush();
    expect(f.posts.at(-1)).toEqual({ type: "xq-exported", id, files: null });
  });

  it("换一手：前面那几步照规则摆好，不开记录、不算成绩；说一句台词", () => {
    const f = fake();
    f.page(xqStart({ mode: "guide", from: MOVES.slice(0, 14).map(iccsMove) }));
    expect(f.reacts.at(-1)!.line).toEqual({ kind: "xq-try-open", values: { turn: 15 } });
    expect(existsSync(join(f.dir, "records", "index.json")) ? f.index().length : 0).toBe(0);
    f.page({ type: "xq-move", turn: 15, move: iccsMove("h6g6"), by: "you" });
    f.page(xqEnd({ moves: 15, mode: "guide", result: "you", resigned: false, herResigned: true, reason: "resign" }));
    expect(existsSync(join(f.dir, "stats.json")) ? JSON.parse(readFileSync(join(f.dir, "stats.json"), "utf8")).guide : { you: 0 }).toMatchObject({ you: 0 });
    // 摆不通的不认
    expect(parse(xqStart({ from: [1, 2, 3] }))).toMatchObject({ mode: "guide", from: [1, 2, 3] });
    const g = fake();
    g.page(xqStart({ from: [iccsMove("e2e9")] }));
    expect(g.reacts.length).toBe(0);
  });

  it("让子她提议：同一难度、同一种让子连赢 3 局，下一局开局她提议少让一点（台词 + 给页面一个小按钮）", () => {
    // 时钟每问一次走一分钟（记录 id 按时间起，几局不能同一刻）
    let t = Date.UTC(2026, 10, 17, 12);
    const f = fake({ now: () => (t += 60_000) });
    for (let k = 0; k < 3; k++) {
      f.page(xqStart({ handicap: "knight" }));
      f.page({ type: "xq-move", turn: 1, move: iccsMove("h2e2"), by: "you" });
      f.page(xqEnd({ handicap: "knight", result: "you", resigned: false, herResigned: true, moves: 1, yourMoves: 1 }));
    }
    f.page(xqStart({ handicap: "knight" }));
    expect(f.posts).toContainEqual({ type: "xq-hc-offer", handicap: "none", giver: "her", dir: "less" });
    expect(f.reacts.at(-1)!.line).toEqual({ kind: "xq-hc-less", values: { what: "一匹马" } });
    // 提过一次就重新数
    const stats = JSON.parse(readFileSync(join(f.dir, "stats.json"), "utf8"));
    expect(stats.xiangqi.hcRun).toBeNull();
  });

  it("揭棋不提让子：平时象棋连输 3 局后开揭棋，她不问让不让、不给按钮；揭棋输赢不动连着的局数", () => {
    let t = Date.UTC(2026, 10, 17, 12);
    const run = { key: "normal|none|her", who: "her", n: 3 };
    const f = fake({
      now: () => (t += 60_000),
      files: { "prefs.json": JSON.stringify({ debug: { on: true, as: null } }), "stats.json": JSON.stringify({ xiangqi: { hcRun: run } }) },
    });
    const fen = dealFen(1);
    f.page(xqStart({ jieqi: { fen, free: false, dark: false } }));
    expect(f.posts.some((p) => p.type === "xq-hc-offer")).toBe(false);
    const op = f.calls.filter((c) => c.req.kind === "opening").at(-1)!.req;
    // 揭棋没有「跟着你」：也不问换不换（留到下一盘平时的象棋）
    expect(op.fallback).toEqual({ kind: "xq-open-normal", values: { what: "" } });
    expect(op.event).toContain("开了一局揭棋");
    expect(op.style).toContain(JIEQI_STYLE);
    f.page(xqEnd({ result: "her", reason: "resign", resigned: true, moves: 0, yourMoves: 0 }));
    expect(endingOf(f).style).toContain(JIEQI_STYLE);
    expect(JSON.parse(readFileSync(join(f.dir, "stats.json"), "utf8")).xiangqi.hcRun).toEqual(run);
    // 回到平时的象棋：先问换不换「跟着你」（只问一次），下一盘连着的 3 局还在，照常提让子
    f.page(xqStart());
    expect(f.reacts.at(-1)!.line).toMatchObject({ kind: "adapt-offer" });
    expect(f.posts.some((p) => p.type === "xq-hc-offer")).toBe(false);
    f.page(xqStart());
    expect(f.posts).toContainEqual({ type: "xq-hc-offer", handicap: "knight", giver: "her", dir: "more" });
  });

  it("tally：揭棋那一局不进让子提议的连着几局（页面报的 jieqi 不认，插件自己补）", () => {
    const s = emptyStats();
    const lost = parse(xqEnd({ result: "her", reason: "resign", resigned: true, jieqi: true }))!;
    expect("jieqi" in lost).toBe(false);
    tally(s, { ...lost, jieqi: true } as never);
    expect(s.xiangqi?.hcRun ?? null).toBeNull();
    tally(s, lost as never);
    expect(s.xiangqi!.hcRun).toEqual({ key: "normal|none|her", who: "her", n: 1 });
  });
});

describe("围棋 G4（docs/go.md §3.4、§1.5、§7）", () => {
  const goStart = (o: Record<string, unknown> = {}) => ({ type: "game-start", game: "go", level: "normal", mode: "play", herColor: "white", by: "page", size: 9, handicap: 0, ...o });
  const goEnd = (o: Record<string, unknown> = {}) =>
    end({ game: "go", size: 9, handicap: 0, moves: G9_MOVES.length, yourMoves: 34, result: "her", margin: G9_MARGIN, dead: [], herResigned: false, ...o });
  const C = (name: string) => goCell(name, 9)!;
  // 第 39 手 J9 送吃之前：算法推荐 H9（pv H9 G9 J8）；下了以后她那边胜率 95%
  const before39 = { winrate: 0.9, over: false, top: [{ cell: C("H9"), visits: 900, winrate: 0.9 }, { cell: C("J8"), visits: 500, winrate: 0.88 }], pv: [C("H9"), C("G9"), C("J8")] };
  const after39 = { winrate: 0.95, over: false, top: [{ cell: C("G9"), visits: 1500, winrate: 0.95 }], pv: [C("G9")] };

  function played(f = fake(), moves = G9_MOVES) {
    f.page(goStart());
    const g = new GoGame({ size: 9 });
    moves.forEach((cell, k) => {
      g.play(cell);
      f.page({ type: "go-move", turn: k + 1, cell, by: k % 2 ? "her" : "you", captured: g.moves.at(-1)!.captured.length, ko: false });
      if (k === 38) f.page({ type: "go-ply", turn: 39, before: before39, after: after39 });
    });
    f.page(goEnd({ moves: moves.length }));
    const id = f.index()[0].id as string;
    return { f, id };
  }

  it("复盘讲转折点：插件按记录自己挑（对得上才讲），按页面报的 raw 重拼那一手；只说档、不说目数；讲过的存进记录", { timeout: 30_000 }, async () => {
    const { f, id } = played();
    f.calls.length = 0;
    f.page({ type: "go-review-say", id, turn: 39, kind: "bad", raws: { 39: [before39, after39] } });
    const req = f.calls.at(-1)!.req;
    expect(req.kind).toBe("review");
    expect(req.event).toContain("复盘，讲第 39 手。主人下在 J9：送吃（5 子）");
    expect(req.event).toContain("该下的那一路（算法算的，棋盘上摆出来了，标 1 2 3）：H9 G9 J8");
    expect(req.style).toContain("别说目数");
    expect(`${req.event}${req.style}`).not.toMatch(/\d[\d.]*\s*目/);
    expect(req.state).toContain("结果：数子她胜");
    f.calls.at(-1)!.resolve({ status: "said", text: "J9 一下去，这五颗就只剩一口气了，该先在 H9 连回来。" });
    await flush();
    const n = f.calls.length;
    f.page({ type: "go-review-say", id, turn: 39, kind: "bad", raws: {} });
    expect(f.calls.length).toBe(n);
    expect(f.posts.at(-1)).toMatchObject({ type: "review-her", turn: 39, cached: true });
    // 种类对不上（第 40 手是她提子，不是你的大错）、第 3 手不是转折点：不讲
    f.page({ type: "go-review-say", id, turn: 40, kind: "bad", raws: {} });
    expect(f.posts.at(-1)).toMatchObject({ type: "review-her", turn: 40, reason: "bad" });
    f.page({ type: "go-review-say", id, turn: 3, kind: "good", raws: {} });
    expect(f.posts.at(-1)).toMatchObject({ type: "review-her", turn: 3, reason: "bad" });
    // 她提一块：没报 raw 也讲（事实是规则查的）
    f.page({ type: "go-review-say", id, turn: 40, kind: "take", raws: {} });
    expect(f.calls.at(-1)!.req.event).toContain("她下在 G9：吃掉一块（5 子）");
    // 总评
    f.page({ type: "go-review-say", id, turn: 0, kind: "sum", raws: {} });
    expect(f.calls.at(-1)!.req.event).toContain("对弈 · 9 路 · 一共 67 手 · 数子她胜");
    expect(f.calls.at(-1)!.req.event).toContain("第 39 手 J9 大错");
    // 复盘里问这一手
    f.page({ type: "go-review-ask", id, turn: 39, text: "这手哪里不好？", kind: "bad", raws: { 39: [before39, after39] } });
    expect(f.calls.at(-1)!.req.question).toBe("这手哪里不好？");
    expect(f.calls.at(-1)!.req.event).toContain("复盘里，主人在看第 39 手（这一手是转折点：大错）");
    // 外来的数据照查：kind 不认识的、raw 坏的不认
    expect(parse({ type: "go-review-say", id, turn: 39, kind: "boom", raws: {} })).toBeNull();
    expect(parse({ type: "go-review-say", id, turn: 39, kind: "bad", raws: { 39: [1] } })).toEqual({ type: "go-review-say", id, turn: 39, kind: "bad", raws: {} });
  });

  it("导出 SGF：存进数据文件夹 exports，她讲过的挂在那一手上；读回来着法一样", async () => {
    const { f, id } = played();
    f.page({ type: "go-review-say", id, turn: 39, kind: "bad", raws: { 39: [before39, after39] } });
    f.calls.at(-1)!.resolve({ status: "said", text: "该先在 H9 连回来。" });
    await flush();
    f.page({ type: "go-export", id });
    const out = f.posts.at(-1);
    expect(out).toMatchObject({ type: "go-exported", id });
    const [name] = out.files as string[];
    expect(name).toMatch(/^go-9-\d{8}-\d{4}\.sgf$/);
    const sgf = readFileSync(join(f.dir, "exports", name), "utf8");
    expect(sgf).toContain("RU[Chinese]KM[7.5]");
    expect(sgf).toContain("RE[W+18.5]");
    const r = parseSgf(sgf);
    expect(r.moves).toEqual(G9_MOVES);
    expect(r.comments[39]).toBe("该先在 H9 连回来。");
    // 不是围棋的、没有的记录：回 null
    f.page({ type: "go-export", id: "20200101-000000-0000" });
    expect(f.posts.at(-1)).toEqual({ type: "go-exported", id: "20200101-000000-0000", files: null });
    expect(out.how).toBe("folder");
  });

  it("单独运行（给了 saveFile）：SGF 也交给浏览器下载", () => {
    const got: [string, string][] = [];
    const { f, id } = played(fake({ saveFile: (n, t) => got.push([n, t]) }));
    f.page({ type: "go-export", id });
    const out = f.posts.at(-1);
    expect(out).toMatchObject({ type: "go-exported", id, how: "download" });
    expect(got).toHaveLength(1);
    expect(got[0][0]).toBe(out.files[0]);
    expect(parseSgf(got[0][1]).moves).toEqual(G9_MOVES);
  });

  it("桌面版（给了 saveAs）：SGF 弹另存为，你在对话框里改了名，回给页面的是改过的名字", async () => {
    const { f, id } = played(fake({ saveAs: async () => ({ dir: "/home/me/棋谱", names: ["那盘好棋.sgf"] }) }));
    f.page({ type: "go-export", id });
    await flush();
    expect(f.posts.at(-1)).toEqual({ type: "go-exported", id, files: ["那盘好棋.sgf"], how: "saved", where: "/home/me/棋谱" });
  });

  it("换一手：前面那几手照规则摆好，不开记录、不算成绩、不交代给她；说一句台词；摆不通的不认", () => {
    const f = fake();
    f.page(goStart({ mode: "guide", from: G9_MOVES.slice(0, 38) }));
    expect(f.reacts.at(-1)!.line).toEqual({ kind: "try-open", values: { turn: 39 } });
    expect(existsSync(join(f.dir, "records", "index.json")) ? f.index().length : 0).toBe(0);
    expect(f.calls.length).toBe(0);
    f.page({ type: "go-move", turn: 39, cell: C("H9"), by: "you", captured: 0, ko: false });
    f.page(goEnd({ moves: 40, mode: "guide", level: "easy", result: "you", resigned: false, herResigned: true }));
    const stats = existsSync(join(f.dir, "stats.json")) ? JSON.parse(readFileSync(join(f.dir, "stats.json"), "utf8")) : {};
    expect(stats.go).toBeUndefined();
    expect(f.rounds.length).toBe(0);
    expect(parse(goStart({ from: [1, -1, 3] }))).toMatchObject({ game: "go", mode: "guide", from: [1, -1, 3], komi: 7.5 });
    expect(parse(goStart({ from: [81] }))).toBeNull();
    const g = fake();
    // 同一点下两次：摆不通
    g.page(goStart({ from: [40, 40] }));
    expect(g.reacts.length).toBe(0);
  });

  it("让子她提议：同一路数、同一难度、同一种让子连赢 3 局，下一局开局她说一句，给页面一个小按钮；提过一次重新数", () => {
    let t = Date.UTC(2026, 10, 17, 12);
    const f = fake({ now: () => (t += 60_000) });
    for (let k = 0; k < 3; k++) {
      f.page(goStart({ handicap: 2 }));
      f.page({ type: "go-move", turn: 1, cell: C("E5"), by: "her", captured: 0, ko: false });
      f.page(goEnd({ handicap: 2, result: "you", herResigned: true, moves: 1, yourMoves: 0, margin: null }));
    }
    f.page(goStart({ handicap: 2 }));
    expect(f.posts).toContainEqual({ type: "go-hc-offer", handicap: 0, giver: "her", dir: "less", size: 9 });
    expect(f.reacts.at(-1)!.line).toEqual({ kind: "go-hc-even", values: { stones: 0 } });
    const stats = JSON.parse(readFileSync(join(f.dir, "stats.json"), "utf8"));
    expect(stats.go["9"].hcRun).toBeNull();
    // 指点局不算、不提
    const g = fake({ now: () => (t += 60_000) });
    for (let k = 0; k < 3; k++) {
      g.page(goStart({ mode: "guide" }));
      g.page(goEnd({ mode: "guide", level: "easy", result: "you", herResigned: true, moves: 1, yourMoves: 1, margin: null }));
    }
    g.page(goStart());
    expect(g.posts.some((p) => p.type === "go-hc-offer")).toBe(false);
  });
});

describe("棋缘 Q3（docs/board-games/bond.md §3.4、§3.7、§3.8）", () => {
  const DAY = 86_400_000;
  const lastOf = (f: { posts: any[] }, type: string) => [...f.posts].reverse().find((p) => p.type === type);
  const ALL = ["recall", "mimic", "naming", "wager", "critique", "month", "blitz", "series", "renju", "mirror"];
  const ym = () => `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}`;
  const bondJson = (o: Record<string, unknown> = {}) =>
    JSON.stringify({ v: 1, total: 400, carry: 400, flow: [], days: ["2026-01-01"], played: 40, stage: 3, stages: [], told: 3, firsts: ["win:gomoku:normal", "lost:gomoku:normal"], streak: {}, recent: [], reviewed: [], today: { day: "", games: 0, points: 0 }, unlocked: ALL.map((id) => ({ id, at: Date.now() - DAY })), lastGameAt: Date.now() - DAY, topics: { month: ym(), critiqueAt: Date.now() }, ...o });

  it("一局完了值得留：她问收不收（一天一次）；收下存副本、叫她题一句（windowOnly）；对局记录清掉那一页还在，「看这局」放回去", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const t0 = Date.now();
    // 单独运行那样给 saveFile：棋谱本导出也交给浏览器下载（docs/standalone.md §18）
    const saved: [string, string][] = [];
    const f = fake({ saveFile: (n, t) => saved.push([n, t]) });
    f.page({ type: "ready" });
    f.begin();
    f.play(10);
    f.page(end({ moves: 10, yourMoves: 5, thinkMs: 20_000 }));
    const offer = lastOf(f, "album").offer;
    const id = f.index()[0].id;
    expect(offer).toMatchObject({ recordId: id, game: "gomoku", full: false });
    expect(offer.reasons).toContain("第一次在「认真」赢她");
    // 小结里带着她记下的事
    expect(f.rounds[0].summary).toContain("；她记下了：第 8 手翻盘，她到现在不服");
    f.page({ type: "album-add", recordId: id });
    expect(lastOf(f, "album-added")).toEqual({ type: "album-added", recordId: id, id });
    expect(lastOf(f, "album").list).toMatchObject([{ id, game: "gomoku", result: "你赢" }]);
    expect(lastOf(f, "album").offer).toBeNull();
    const ask = f.calls.at(-1)!;
    expect(ask.req).toMatchObject({ kind: "review", windowOnly: true, filler: false });
    expect(ask.req.event).toContain("主人把这局收进了棋谱本");
    ask.resolve({ status: "said", text: "「这一盘，算你的。」" });
    await flush();
    await flush();
    expect(lastOf(f, "album-page").page).toMatchObject({ id, inscription: { text: "这一盘，算你的。", by: "her" }, there: true });
    // 第二盘同一天：值得留也不再问（记录 id 按秒，假时钟往后拨一分钟）
    vi.setSystemTime(t0 + 60_000);
    f.begin({ herColor: "black" });
    expect(lastOf(f, "album").offer).toBeNull();
    // 对局记录清掉
    f.page({ type: "clear-records" });
    expect(f.index().some((r: { id: string }) => r.id === id)).toBe(false);
    f.page({ type: "album-page", id });
    expect(lastOf(f, "album-page").page).toMatchObject({ id, there: false, moves: 10 });
    f.page({ type: "album-open", id, how: "review" });
    expect(lastOf(f, "album-opened")).toMatchObject({ id, ok: true, how: "review", turn: 8 });
    f.page({ type: "record", id });
    expect(lastOf(f, "record").record.moves).toHaveLength(10);
    // 导出、拿掉
    f.page({ type: "album-export", id });
    expect(lastOf(f, "album-exported")).toEqual({ type: "album-exported", id, files: [`album-gomoku-${id}.txt`], how: "download" });
    expect(readFileSync(join(f.dir, "exports", `album-gomoku-${id}.txt`), "utf8")).toContain("1. H8");
    expect(saved.at(-1)).toEqual([`album-gomoku-${id}.txt`, readFileSync(join(f.dir, "exports", `album-gomoku-${id}.txt`), "utf8")]);
    f.page({ type: "album-export", id: null });
    expect(lastOf(f, "album-exported").files[0]).toMatch(/^album-\d{8}\.md$/);
    expect(saved.at(-1)![0]).toBe(lastOf(f, "album-exported").files[0]);
    f.page({ type: "album-remove", id });
    expect(lastOf(f, "album").list).toEqual([]);
    vi.useRealTimers();
  });

  it("叫不了模型：题记用模板，能「让她写一句」再叫一次", async () => {
    const f = fake();
    f.page({ type: "ready" });
    f.begin();
    f.play(10);
    f.page(end({ moves: 10, yourMoves: 5, thinkMs: 20_000 }));
    const id = f.index()[0].id;
    f.page({ type: "album-add", recordId: id });
    f.calls.at(-1)!.resolve({ status: "fallback", reason: "day" });
    await flush();
    await flush();
    expect(lastOf(f, "album-page").page.inscription).toMatchObject({ by: "tpl", text: "头一回输给你。记下了。" });
    f.page({ type: "album-inscribe", id });
    f.calls.at(-1)!.resolve({ status: "said", text: "下次不会了。" });
    await flush();
    await flush();
    expect(lastOf(f, "album-page").page.inscription).toMatchObject({ by: "her", text: "下次不会了。" });
  });

  it("「以前的」里任一局能自己收；清掉棋谱本不动对局记录", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.begin();
    f.play(4);
    f.page(end({ moves: 4, yourMoves: 2, result: "her", resigned: true }));
    const id = f.index()[0].id;
    // 开局阶段就认输：不算，她不问
    expect(lastOf(f, "album").offer).toBeNull();
    f.page({ type: "album-add", recordId: id });
    expect(lastOf(f, "album").list).toMatchObject([{ id, why: "你自己收的" }]);
    f.page({ type: "clear-album" });
    expect(lastOf(f, "album").list).toEqual([]);
    expect(f.index()[0].id).toBe(id);
  });

  it("邀约的退路：到了老对手、有由头，你开局那句换成邀约那句（一天一次）；不约的设置、不到老对手不换", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 17, 20, 0));
    try {
      // 由头：新得的「镜子局」还没提
      const f = fake({ files: { "bond.json": bondJson({ unlocked: ALL.filter((x) => x !== "mirror").map((id) => ({ id, at: Date.now() - DAY })) }) } });
      f.page({ type: "ready" });
      f.begin();
      // 开局只说一句：叫 opening，state 里写着在约他；退路是新得的那样（由头就是它），邀约那句让给它
      expect(openLine(f)).toEqual({ kind: "unlock-mirror" });
      expect(f.calls.at(-1)!.req.state).toContain("她正想找主人下棋（由头：有一样新的想跟主人说）");
      f.page(end({ moves: 4, yourMoves: 2, result: "her", resigned: true }));
      f.reacts.length = 0;
      vi.setSystemTime(new Date(2026, 10, 17, 20, 5));
      f.begin({ herColor: "black" });
      expect(f.calls.filter((c) => c.req.kind === "opening").at(-1)!.req.state).not.toContain("她正想找主人下棋");
      // 设置「不约」
      const g = fake({ files: { "bond.json": bondJson({ unlocked: ALL.filter((x) => x !== "mirror").map((id) => ({ id, at: Date.now() - DAY })) }), "prefs.json": JSON.stringify({ invite: "never", adaptOffered: true }) } });
      g.page({ type: "ready" });
      g.begin();
      expect(g.calls.filter((c) => c.req.kind === "opening").at(-1)!.req.state).not.toContain("她正想找主人下棋");
      // 棋友：不约
      const h = fake({ files: { "bond.json": bondJson({ stage: 2, told: 2, unlocked: ALL.filter((x) => x !== "mirror").map((id) => ({ id, at: Date.now() - DAY })) }) } });
      h.page({ type: "ready" });
      h.begin();
      expect(h.calls.filter((c) => c.req.kind === "opening").at(-1)!.req.state).not.toContain("她正想找主人下棋");
      expect(lastOf(h, "invite").invite).toMatchObject({ can: false });
      expect(lastOf(f, "invite").invite).toMatchObject({ can: true, desk: false });
    } finally {
      vi.useRealTimers();
    }
  });

  it("不写长期记忆：第一次赢她、值得收的一局都不碰 cirra.memory；旧开关（notesToMemory）不沿用", () => {
    const f = fake({ files: { "prefs.json": JSON.stringify({ notesToMemory: true }) } });
    f.page({ type: "ready" });
    expect(lastOf(f, "prefs").prefs).toMatchObject({ invite: "sometimes" });
    f.begin();
    f.play(10);
    f.page(end({ moves: 10, yourMoves: 5, thinkMs: 20_000 }));
    expect(f.memTouched).toEqual([]);
  });
});

// 五子棋「残局」（R1，docs/board-games/plan-done.md §9）：页面要题、做完核一遍、默契（一天最多 3 道）、休息提醒开的
describe("残局", async () => {
  const { BANK } = await import("../src/puzzle.js");
  const { mainLine } = await import("../web/solvers/gomoku.js");
  const bondFile = (f: ReturnType<typeof fake>) => JSON.parse(readFileSync(join(f.dir, "bond.json"), "utf8"));
  const movesOf = (id: string) => mainLine(BANK.find((p) => p.id === id)!)!.filter((_, k) => k % 2 === 0);

  it("要一道：从第 1 档挑；休息开的不超过第 2 档", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.page({ type: "puzzle-want", brk: false });
    const got = f.posts.filter((p) => p.type === "puzzle").at(-1);
    expect(got.view.puzzle.level).toBe(1);
    expect(got.view).toMatchObject({ level: 1, done: 0, total: BANK.length, brk: false });
    f.page({ type: "puzzle-want", brk: true, avoid: got.view.puzzle.id });
    const brk = f.posts.filter((p) => p.type === "puzzle").at(-1);
    expect(brk.view.puzzle.level).toBeLessThanOrEqual(2);
    expect(brk.view.puzzle.id).not.toBe(got.view.puzzle.id);
  });

  it("做完核一遍：照主线下的 +1 默契（记 level），一天最多 3 道；乱报的不认；她说一句台词", () => {
    const f = fake();
    f.page({ type: "ready" });
    const ids = BANK.filter((p) => p.level === 1).slice(0, 4).map((p) => p.id);
    f.page({ type: "puzzle-done", id: ids[0], moves: [0, 1], errors: 0, level: 0 });
    expect(f.warns.some((w) => w.includes("核不过"))).toBe(true);
    for (const id of ids) f.page({ type: "puzzle-done", id, moves: movesOf(id), errors: 0, level: 0 });
    const flow = bondFile(f).flow.filter((e: { ev: string }) => e.ev === "level");
    expect(flow.length).toBe(3);
    expect(f.reacts.at(-1)?.line?.kind).toBe("puzzle-right");
    expect(f.posts.filter((p) => p.type === "puzzle-progress").at(-1).view.done).toBe(4);
  });

  it("休息提醒的「玩一局」：告诉页面 by break（页面开一道题）", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.start({ mode: "round", by: "break" });
    expect(f.posts.at(-1)).toMatchObject({ type: "start", by: "break" });
  });
});

describe("事迹（接口 1.37，src/deeds.ts）", () => {
  it("第一次赢她「认真」：报 first-win，再赢不报；「手下留情」赢不报", () => {
    // （测试的 rng 是常数：同一秒里第二局的记录 id 会撞，所以让时间走起来）
    let t = Date.UTC(2026, 10, 17, 12);
    const f = fake({ deeds: true, now: () => (t += 60_000) });
    f.begin({ level: "easy" });
    playLong(f, 31);
    f.page(end({ level: "easy", result: "you" }));
    expect(f.deeds.filter((d) => d.kind === "first-win")).toEqual([]);
    f.begin();
    playLong(f, 32);
    f.page(end({ result: "you" }));
    expect(f.deeds.filter((d) => d.kind === "first-win")).toEqual([{ kind: "first-win", weight: "medium", text: "第一次在五子棋里赢了她「认真」那一档。", ref: "gomoku:normal" }]);
    f.begin();
    playLong(f, 33);
    f.page(end({ result: "you" }));
    expect(f.deeds.filter((d) => d.kind === "first-win")).toHaveLength(1);
  });

  it("收进棋谱本：报 album（小事，ref 是那一页的 id，句子带为什么收）；没有 cirra.deeds 照常收", () => {
    let t = Date.UTC(2026, 10, 17, 12);
    const f = fake({ deeds: true, now: () => (t += 60_000) });
    f.page({ type: "ready" });
    f.begin();
    f.play(10);
    f.page(end({ moves: 10, yourMoves: 5, thinkMs: 20_000 }));
    const id = f.index()[0].id;
    expect(f.deeds.filter((d) => d.kind === "album")).toEqual([]);
    f.page({ type: "album-add", recordId: id });
    expect(f.posts.filter((p) => p.type === "album-added").at(-1)).toEqual({ type: "album-added", recordId: id, id });
    expect(f.deeds.filter((d) => d.kind === "album")).toEqual([{ kind: "album", weight: "small", text: "把一盘五子棋收进了棋谱本（第一次在「认真」赢她）。", ref: id }]);
    // 已经在本子里：收不进，不再报
    f.page({ type: "album-add", recordId: id });
    expect(f.deeds.filter((d) => d.kind === "album")).toHaveLength(1);

    let t2 = Date.UTC(2026, 10, 17, 12);
    const old = fake({ now: () => (t2 += 60_000) });
    old.page({ type: "ready" });
    old.begin();
    old.play(10);
    old.page(end({ moves: 10, yourMoves: 5, thinkMs: 20_000 }));
    const oid = old.index()[0].id;
    old.page({ type: "album-add", recordId: oid });
    expect(old.posts.filter((p) => p.type === "album-added").at(-1)).toEqual({ type: "album-added", recordId: oid, id: oid });
    expect(old.deeds).toEqual([]);
  });

  it("满 100 盘：报 games（中），ref 是 100；只报一次", () => {
    const d = emptyBond();
    d.played = 99;
    let t = Date.UTC(2026, 10, 17, 12);
    const f = fake({ deeds: true, now: () => (t += 60_000), files: { "bond.json": JSON.stringify(d) } });
    f.begin();
    f.page(end({ result: "her" }));
    expect(f.deeds.filter((x) => x.kind === "games")).toEqual([{ kind: "games", weight: "medium", text: "和她下棋满 100 盘了（三种棋一起算）。", ref: "100" }]);
    f.begin();
    f.page(end({ result: "her" }));
    expect(f.deeds.filter((x) => x.kind === "games")).toHaveLength(1);
    expect(f.memTouched).toEqual([]);
  });

  it("没有 cirra.deeds（老 Cirra）：赢了照常记，不报、不出错", () => {
    const f = fake();
    f.begin();
    f.page(end({ result: "you" }));
    expect(f.deeds).toEqual([]);
    expect(f.warns).toEqual([]);
  });

  it("棋缘到了新阶段：报 stage（大事）", () => {
    const d = emptyBond();
    d.carry = 27;
    d.total = 27;
    d.played = 9;
    d.days = ["2026-10-01", "2026-10-02", "2026-10-03"];
    const f = fake({ deeds: true, files: { "bond.json": JSON.stringify(d) } });
    f.begin();
    f.page(end({ result: "you" }));
    expect(f.deeds.filter((x) => x.kind === "stage")).toEqual([{ kind: "stage", weight: "big", text: "和你下棋的棋缘到了「熟识」。", ref: "1" }]);
  });
});

describe("封盘（docs/board-games-ui.md U2）", () => {
  const SNAP = (n: number) => ({ moves: GAME.slice(0, n), herColor: "white", level: "normal", mode: "play", feed: [{ kind: "mv", text: "开局" }] });
  const seals = (dir: string) => JSON.parse(readFileSync(join(dir, "seals.json"), "utf8")).games;
  // 两份记录要两个不同的 id（假的 rng 一直是 0，时间得往前走）
  const ticking = () => {
    let t = Date.parse("2026-11-17T12:00:00Z");
    return () => (t += 1000);
  };

  it("切走：这一局放下（记录写好、不再是这一局、她不说话），存进 seals.json；切回来接着记同一份记录，她提一句", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.begin();
    f.play(4);
    const id = f.index()[0].id;
    f.page({ type: "seal", game: "gomoku", snap: SNAP(4) });
    expect(seals(f.dir).gomoku).toMatchObject({ recordId: id, snap: { moves: GAME.slice(0, 4) }, start: { type: "game-start", game: "gomoku" } });
    // 封着的时候五子棋的「这一手」不认（不是现在这一局）
    f.page({ type: "move", turn: 5, cell: GAME[4], by: "you" });
    expect(JSON.parse(readFileSync(join(f.dir, "records", `${id.slice(0, 4)}-${id.slice(4, 6)}`, `${id}.json`), "utf8")).moves).toHaveLength(4);
    const said = f.reacts.length;
    f.page({ type: "unseal", game: "gomoku" });
    expect(f.reacts.length).toBe(said + 1);
    expect(f.reacts.at(-1)!.line).toEqual({ kind: "seal-back", values: { game: "五子棋" } });
    expect(() => seals(f.dir).gomoku).not.toThrow();
    expect(seals(f.dir).gomoku).toBeUndefined();
    f.play(6, 4);
    f.page(end({ moves: 6, yourMoves: 3 }));
    const rows = f.index();
    expect(rows[0]).toMatchObject({ id, turns: 6, result: "you" });
    expect(rows).toHaveLength(1);
  });

  it("封着五子棋去下象棋：象棋另开一份记录，五子棋那份不动；象棋下完不碰五子棋封着的那盘", () => {
    const f = fake({ now: ticking() });
    f.page({ type: "ready" });
    f.begin();
    f.play(4);
    f.page({ type: "seal", game: "gomoku", snap: SNAP(4) });
    f.page({ type: "game-start", game: "xiangqi", level: "normal", mode: "play", herColor: "black", by: "page" });
    expect(f.index()).toHaveLength(2);
    f.page({ type: "game-end", game: "xiangqi", level: "normal", mode: "play", result: "her", resigned: true, moves: 0, yourMoves: 0, undos: 0, herColor: "black" });
    expect(seals(f.dir).gomoku).toBeDefined();
  });

  it("关小窗时正下着的那一局封起来；开窗时把封着的给页面", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.begin();
    f.play(4);
    f.page({ type: "snap", game: "gomoku", snap: SNAP(4) });
    f.close();
    expect(seals(f.dir).gomoku).toMatchObject({ snap: { moves: GAME.slice(0, 4) } });
    f.posts.length = 0;
    f.page({ type: "ready" });
    const s = f.posts.find((p) => p.type === "seals");
    expect(s.seals.gomoku).toMatchObject({ moves: GAME.slice(0, 4), recordId: f.index()[0].id });
  });

  it("Cirra 重开：照开局那一条重建，下过的几手摆回去（她不说话、记录不重写），接着记同一份", () => {
    const a = fake();
    a.page({ type: "ready" });
    a.begin();
    a.play(4);
    const id = a.index()[0].id;
    a.page({ type: "seal", game: "gomoku", snap: SNAP(4) });
    const b = fake({ dir: a.dir });
    b.page({ type: "ready" });
    expect(b.posts.find((p) => p.type === "seals").seals.gomoku).toMatchObject({ recordId: id });
    const said = b.reacts.length;
    const talks = b.calls.length;
    b.page({ type: "unseal", game: "gomoku" });
    // 只说「接着来」那一句，没有开局那句、没有叫模型
    expect(b.reacts.length).toBe(said + 1);
    expect(b.reacts.at(-1)!.line?.kind).toBe("seal-back");
    expect(b.calls.length).toBe(talks);
    expect(b.index()).toHaveLength(1);
    b.play(6, 4);
    b.page(end({ moves: 6, yourMoves: 3 }));
    expect(b.index()[0]).toMatchObject({ id, turns: 6, result: "you" });
  });

  it("围棋、象棋也一样：Cirra 重开以后重建，下过的几手摆回去，接着走的那一手照规则认", () => {
    const iccs = (t: string) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7);
    const XQ = ["h2e2", "h9g7"].map(iccs);
    const a = fake({ now: ticking() });
    a.page({ type: "ready" });
    a.page({ type: "game-start", game: "xiangqi", level: "normal", mode: "play", herColor: "black", by: "page" });
    XQ.forEach((mv, k) => a.page({ type: "xq-move", turn: k + 1, move: mv, by: k % 2 ? "her" : "you" }));
    a.page({ type: "seal", game: "xiangqi", snap: { moves: XQ } });
    a.page({ type: "game-start", game: "go", level: "normal", mode: "play", herColor: "white", by: "page", size: 9, handicap: 0 });
    // 黑 C7（20），白 E5（40）
    [20, 40].forEach((c, k) => a.page({ type: "go-move", turn: k + 1, cell: c, by: k % 2 ? "her" : "you", captured: 0 }));
    a.page({ type: "seal", game: "go", snap: { moves: [20, 40] } });
    const b = fake({ dir: a.dir, now: ticking() });
    b.page({ type: "ready" });
    expect(Object.keys(b.posts.find((p) => p.type === "seals").seals).sort()).toEqual(["go", "xiangqi"]);
    b.page({ type: "unseal", game: "xiangqi" });
    // 第 3 步：马二进三（h0g2），你的
    b.page({ type: "xq-move", turn: 3, move: iccs("h0g2"), by: "you" });
    b.page({ type: "seal", game: "xiangqi", snap: { moves: [...XQ, iccs("h0g2")] } });
    b.page({ type: "unseal", game: "go" });
    b.page({ type: "go-move", turn: 3, cell: 60, by: "you", captured: 0 });
    // 关小窗：记录马上写（平时 2 秒后写）
    b.close();
    const rows = b.index();
    expect(rows.find((r: { game?: string }) => r.game === "xiangqi")).toMatchObject({ turns: 3, result: null });
    expect(rows.find((r: { game?: string }) => r.game === "go")).toMatchObject({ turns: 3, result: null });
    expect(rows).toHaveLength(2);
  });

  it("在封着的那种棋上开新局：封着的那盘作废（记录留着「没下完」）", () => {
    const f = fake({ now: ticking() });
    f.page({ type: "ready" });
    f.begin();
    f.play(4);
    f.page({ type: "seal", game: "gomoku", snap: SNAP(4) });
    f.begin();
    expect(seals(f.dir).gomoku).toBeUndefined();
    expect(f.index()[1]).toMatchObject({ result: null, turns: 4 });
  });

  it("太大的 snap、不认识的棋不收", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.begin();
    f.play(2);
    f.page({ type: "seal", game: "chess", snap: SNAP(2) });
    f.page({ type: "snap", game: "gomoku", snap: { moves: [], pad: "x".repeat(60_000) } });
    f.close();
    expect(existsSync(join(f.dir, "seals.json"))).toBe(false);
  });
});

describe("调试模式（docs/board-games/debug-mode.md「调试模式」）", () => {
  const bondOf = (f: { dir: string }) => (existsSync(join(f.dir, "bond.json")) ? JSON.parse(readFileSync(join(f.dir, "bond.json"), "utf8")) : null);
  const fileText = (f: { dir: string }, name: string) => (existsSync(join(f.dir, name)) ? readFileSync(join(f.dir, name), "utf8") : null);
  const lastAccess = (f: { posts: any[] }) => [...f.posts].reverse().find((p) => p.type === "access")?.access;
  /** 时钟往前走（假的 rng 总是 0：同一秒开两局，记录 id 撞了会一直重抽）。 */
  const ticking = () => {
    let t = Date.UTC(2026, 10, 17, 4);
    return () => (t += 1000);
  };

  it("不让开（单独运行、地址没带 ?debug）：页面拿到 debuggable: false；存档里开着的当关着，页面发来的打开不认", () => {
    const f = fake({ debug: false, files: { "prefs.json": JSON.stringify({ debug: { on: true, as: 3 } }) } });
    f.page({ type: "ready" });
    expect(lastAccess(f)).toMatchObject({ debug: false, debuggable: false, as: null, stage: 0 });
    f.page({ type: "prefs", prefs: { debug: { on: true, as: 2 } } });
    expect(lastAccess(f)).toMatchObject({ debug: false, debuggable: false, stage: 0 });
    expect(JSON.parse(readFileSync(join(f.dir, "prefs.json"), "utf8")).debug).toEqual({ on: false, as: null });
  });

  it("打开：页面拿到的 access 都能用、照「当作」那一段；开局她照那一段说；下完不涨棋缘、不动水平分、不报事迹、不提议收进棋谱本，记录标「调试」", () => {
    const f = fake({ deedProxy: true, now: ticking() });
    f.page({ type: "ready" });
    expect(lastAccess(f)).toMatchObject({ debug: false, debuggable: true, stage: 0, can: { mirror: false, journey: false, invite: false } });
    const levelBefore = fileText(f, "level.json");
    f.page({ type: "prefs", prefs: { debug: { on: true, as: 3 } } });
    const a = lastAccess(f);
    expect(a).toMatchObject({ debug: true, as: 3, stage: 3, real: 0, stageName: "老对手" });
    expect(Object.values(a.can).every(Boolean)).toBe(true);
    // 游历入口（熟识）也重推了
    expect([...f.posts].reverse().find((p) => p.type === "journey")?.view.open).toBe(true);
    // 设置存进 prefs.json（重开还在）
    expect(JSON.parse(readFileSync(join(f.dir, "prefs.json"), "utf8")).debug).toEqual({ on: true, as: 3 });
    f.begin();
    const op = f.calls.find((c) => c.req.kind === "opening")!;
    expect(op.req.state).toContain("和主人下棋的交情：老对手");
    expect(op.req.style).toContain("她开始记你赢她的那几盘了。");
    expect(op.req.fallback).toEqual({ kind: "bond-stage-3" });
    op.resolve({ status: "said", text: "老对手了，这盘别想轻松。" });
    f.play(10);
    f.page(end({ moves: 10, yourMoves: 5, thinkMs: 5 * 4000 }));
    const b = bondOf(f);
    expect(b?.total ?? 0).toBe(0);
    expect(b?.stage ?? 0).toBe(0);
    expect(b?.told ?? 0).toBe(0);
    expect(b?.unlocked ?? []).toEqual([]);
    expect(b?.flow ?? []).toEqual([]);
    expect(fileText(f, "level.json")).toBe(levelBefore);
    expect(f.deedCalls).toEqual([]);
    expect([...f.posts].reverse().find((p) => p.type === "album")?.album?.offer ?? null).toBeNull();
    expect(f.index()[0]).toMatchObject({ debug: true, result: "you" });
    // 「以前的」里点「收进棋谱本」也不收
    f.page({ type: "album-add", recordId: f.index()[0].id });
    expect(f.posts.at(-1)).toMatchObject({ type: "album-added", error: "调试模式里下的局不收进棋谱本" });
  });

  it("关掉：一切回原样（她照真的那一段说，按棋缘的又关上）；接着下的照常算、照常报", () => {
    const f = fake({ deedProxy: true, now: ticking() });
    f.page({ type: "ready" });
    f.page({ type: "prefs", prefs: { debug: { on: true, as: null } } });
    f.begin();
    f.play(10);
    f.page(end({ moves: 10, yourMoves: 5, thinkMs: 5 * 4000 }));
    expect(f.deedCalls).toEqual([]);
    f.page({ type: "prefs", prefs: { debug: { on: false, as: null } } });
    expect(lastAccess(f)).toMatchObject({ debug: false, stage: 0, can: { mirror: false, blitz: false, journey: false } });
    f.begin();
    f.play(9);
    f.page({ type: "move", turn: 10, cell: GAME[9], by: "her" });
    f.page(end({ moves: 11, yourMoves: 6, thinkMs: 6 * 4000, result: "her" }));
    const b = bondOf(f);
    expect(b.total).toBeGreaterThan(0);
    expect(f.index()[0].debug).toBeUndefined();
    expect(f.index()[1].debug).toBe(true);
  });

  it("关掉以后第一次赢她「认真」照常报事迹（Proxy 记到了）", () => {
    const f = fake({ deedProxy: true, now: ticking() });
    f.page({ type: "ready" });
    f.page({ type: "prefs", prefs: { debug: { on: true, as: null } } });
    f.page({ type: "prefs", prefs: { debug: { on: false, as: null } } });
    f.begin();
    f.play(10);
    f.page(end({ moves: 10, yourMoves: 5, thinkMs: 5 * 4000 }));
    expect(f.deedCalls.map((c) => c[0])).toContain("report");
    expect(JSON.stringify(f.deedCalls)).toContain("第一次");
  });
});

describe("开新局的规矩：求和、执子", () => {
  const goStart = (o: Record<string, unknown> = {}) => ({ type: "game-start", game: "go", level: "normal", mode: "play", herColor: "white", by: "page", size: 9, handicap: 0, ...o });

  it("五子棋求和：她不接说一句、接着下（不算一局）；接了记和棋，记录写求和，终局说「求和答应」那一句", () => {
    const f = fake();
    f.begin();
    f.play(6);
    const n = f.reacts.length;
    f.page({ type: "draw", game: "gomoku", answer: "no" });
    expect(f.reacts.length).toBe(n + 1);
    expect(f.reacts.at(-1)!.line?.kind).toMatch(/^draw-no(-[12])?$/);
    expect(f.rounds).toEqual([]);
    // 接了：页面随后报 game-end（agreed）
    f.page({ type: "draw", game: "gomoku", answer: "yes" });
    expect(f.reacts.length).toBe(n + 1);
    f.page(end({ result: "draw", moves: 6, yourMoves: 3, agreed: true }));
    expect(loadStats(join(f.dir, "stats.json")).levels.normal.draw).toBe(1);
    // 终局只说一句：这局有关键一手，退路是那句；ending 的事实写着求和答应了
    expect(f.calls.filter((c) => c.req.kind === "ending").at(-1)!.req.event).toContain("主人求和，她答应了，和棋");
    expect(f.rounds[0].summary).toContain("主人求和，她答应了，和棋");
    expect(f.index()[0]).toMatchObject({ result: "draw" });
    const id = f.index()[0].id;
    const rec = JSON.parse(readFileSync(join(f.dir, "records", `${id.slice(0, 4)}-${id.slice(4, 6)}`, `${id}.json`), "utf8"));
    expect(rec.meta).toMatchObject({ result: "draw", reason: "agreed" });
  });

  it("围棋求和：接了不数子，结果写「主人求和，她答应了」", () => {
    const f = fake();
    f.page(goStart());
    f.page({ type: "draw", game: "go", answer: "no" });
    expect(f.reacts.at(-1)!.line?.kind).toMatch(/^draw-no(-[12])?$/);
    f.page(end({ game: "go", size: 9, handicap: 0, moves: 20, yourMoves: 10, result: "draw", margin: null, dead: [], agreed: true }));
    expect(f.rounds[0].summary).toContain("主人求和，她答应了，和棋");
    expect(endLineOf(f)?.kind).toMatch(/^draw-agreed(-[12])?$/);
  });

  it("求和的消息照外来的数据查：只认五子棋、围棋和 yes / no；agreed 只跟和棋走", () => {
    expect(parse({ type: "draw", game: "gomoku", answer: "yes" })).toEqual({ type: "draw", game: "gomoku", answer: "yes" });
    expect(parse({ type: "draw", game: "xiangqi", answer: "yes" })).toBeNull();
    expect(parse({ type: "draw", game: "go", answer: "early" })).toBeNull();
    expect(parse(end({ result: "draw", agreed: true }))).toMatchObject({ agreed: true });
    expect(parse(end({ result: "you", agreed: true }))).not.toHaveProperty("agreed");
    expect(endKind(parse(end({ result: "draw", agreed: true })) as never)).toBe("draw-agreed");
    expect(endKind(parse(end({ result: "draw" })) as never)).toBe("draw");
  });

  it("没有在下的那一盘：她不搭话", () => {
    const f = fake();
    f.page({ type: "draw", game: "gomoku", answer: "no" });
    f.page({ type: "draw", game: "go", answer: "no" });
    expect(f.reacts).toEqual([]);
  });

  it("执子按棋种存下来；不认得的值丢掉", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.page({ type: "prefs", prefs: { sides: { gomoku: "first", go: "random", xiangqi: "second", chess: "first" } } });
    expect(JSON.parse(readFileSync(join(f.dir, "prefs.json"), "utf8")).sides).toEqual({ gomoku: "first", go: "random", xiangqi: "second" });
    f.page({ type: "prefs", prefs: { sides: { gomoku: "sideways" } } });
    expect(JSON.parse(readFileSync(join(f.dir, "prefs.json"), "utf8")).sides).toEqual({});
  });

  it("新求和的台词都在（三档），一句不超过 30 字", () => {
    for (const id of ["draw-agreed", "draw-agreed-1", "draw-agreed-2", "draw-no", "draw-no-1", "draw-no-2"]) {
      const l = LINES.find((x) => x.id === id);
      expect(l, id).toBeTruthy();
      for (const d of l!.defaults) expect([...d].length).toBeLessThanOrEqual(30);
    }
  });
});

// ── 定品（src/pin.ts，docs/board-games/gufeng-refs.md §2）────────────

describe("定品", () => {
  const xqStart = (o: Record<string, unknown> = {}) => ({ type: "game-start", game: "xiangqi", level: "adaptive", mode: "play", herColor: "black", by: "page", handicap: "none", giver: "her", ...o });
  const xqEnd = (o: Record<string, unknown> = {}) =>
    end({ game: "xiangqi", level: "adaptive", herColor: "black", moves: 41, yourMoves: 21, result: "you", reason: "mate", handicap: "none", giver: "her", herResigned: false, ...o });
  const xqFiles = (pin?: Record<string, unknown>) => ({
    "level.json": JSON.stringify({ v: 1, kinds: { xiangqi: { mu: 704, sigma: 90, n: 20, at: 0, bias: 0, rung: "X5", recent: [], probe: null, shift: {} } }, seeded: ["xiangqi"], ...(pin ? { pin } : {}) }),
  });
  const pinsOf = (f: ReturnType<typeof fake>) => [...f.posts].reverse().find((p) => p.type === "bond")?.pins;
  const levelFile = (f: ReturnType<typeof fake>) => JSON.parse(readFileSync(join(f.dir, "level.json"), "utf8"));

  it("头一回定品（象棋）：终局那句带上事实和口气、兜底台词 pin-first；旧事记一条「师」；棋缘页多一枚印；叫页面响一声", () => {
    const f = fake({ files: xqFiles() });
    f.page({ type: "ready" });
    // 还没定过：棋缘页没有印
    expect(pinsOf(f)).toEqual([]);
    f.page(xqStart({ rung: "X5" }));
    f.page(xqEnd());
    const e = endingOf(f);
    expect(e.event).toMatch(/这盘以后她头一回给主人的象棋定品：「(若愚|斗力)」（借围棋九品的叫法/);
    expect(e.style).toContain("别报数、别说水平分");
    expect(e.fallback).toMatchObject({ kind: "pin-first", values: { name: expect.stringMatching(/若愚|斗力/) } });
    const rank = levelFile(f).pin.xiangqi.rank;
    expect([1, 2]).toContain(rank);
    expect(ledgerOf(f).find((i: { key: string }) => i.key === `pin-${rank}`)).toMatchObject({ kind: "shi", game: "xiangqi", text: expect.stringMatching(/^她给你定了「(若愚|斗力)」$/), rec: expect.any(String) });
    expect(f.posts.filter((p) => p.type === "pin-up")).toEqual([{ type: "pin-up", game: "xiangqi" }]);
    expect(pinsOf(f)).toEqual([{ game: "xiangqi", name: expect.stringMatching(/若愚|斗力/), words: expect.any(String) }]);
  });

  it("只升不降：已经定得更高，这一局不提、不响、不记；印还是原来那一品", () => {
    const f = fake({ files: xqFiles({ xiangqi: { rank: 6, at: 1 } }) });
    f.page({ type: "ready" });
    expect(pinsOf(f)).toEqual([{ game: "xiangqi", name: "具体", words: "入神的样子都有了，只差火候。" }]);
    f.page(xqStart({ rung: "X5" }));
    f.page(xqEnd({ result: "her" }));
    expect(endingOf(f).event).not.toContain("定");
    expect(f.posts.some((p) => p.type === "pin-up")).toBe(false);
    expect(ledgerOf(f).some((i: { key: string }) => i.key.startsWith("pin-"))).toBe(false);
    expect(levelFile(f).pin).toEqual({ xiangqi: { rank: 6, at: 1 } });
    // 「让她重新看你的水平」：品留着
    f.page({ type: "level-reset" });
    expect(levelFile(f).pin).toEqual({ xiangqi: { rank: 6, at: 1 } });
    expect(levelFile(f).kinds.xiangqi.n).toBe(0);
  });

  it("不算的局（太短）不定品", () => {
    const f = fake({ files: xqFiles() });
    f.page({ type: "ready" });
    f.page(xqStart({ rung: "X5" }));
    f.page(xqEnd({ moves: 4, yourMoves: 2, result: "her", resigned: true, reason: "resign" }));
    expect(f.posts.some((p) => p.type === "pin-up")).toBe(false);
    expect(levelFile(f).pin).toBeUndefined();
  });

  it("五子棋要等局后深算：终局那句不提；深算回来她补一句（moment，must）", () => {
    let t = Date.now();
    const f = fake({
      files: { "level.json": JSON.stringify({ v: 1, kinds: { gomoku: { mu: 1300, sigma: 90, n: 20, at: 0, bias: 0, rung: "G4", recent: [], probe: null, shift: {} } }, seeded: ["gomoku"] }) },
      now: () => (t += 1000),
    });
    f.page({ type: "ready" });
    f.begin({ level: "adaptive", rung: "G4" });
    playLong(f, 31, 0);
    f.page(end({ level: "adaptive", moves: 31, yourMoves: 16 }));
    expect(endingOf(f).event).not.toContain("定品");
    expect(f.posts.some((p) => p.type === "pin-up")).toBe(false);
    deepDone(f, 0);
    const said = f.calls.filter((c) => c.req.kind === "moment" && c.req.event?.includes("又从头看了一遍")).at(-1)!.req;
    expect(said.weight).toBe("must");
    expect(said.event).toContain("头一回给主人的五子棋定品：「");
    expect(said.event).not.toMatch(/\d{3,}|水平分/);
    expect(said.fallback).toMatchObject({ kind: "pin-first" });
    expect(f.posts.filter((p) => p.type === "pin-up")).toEqual([{ type: "pin-up", game: "gomoku" }]);
    expect(pinsOf(f)).toHaveLength(1);
  });

  it("调试页「升品 / 降品」：升品她说台词、叫页面响一声、印换掉；降品只退印；不写 level.json、不记旧事；关掉调试回到真的；调试关着不认", () => {
    const f = fake({ files: xqFiles({ xiangqi: { rank: 4, at: 1 } }) });
    f.page({ type: "ready" });
    const before = readFileSync(join(f.dir, "level.json"), "utf8");
    // 调试关着：不认
    f.page({ type: "debug-pin", dir: "up", game: "xiangqi" });
    expect(f.posts.some((p) => p.type === "pin-up")).toBe(false);
    f.page({ type: "prefs", prefs: { debug: { on: true, as: null } } });
    const said = f.reacts.length;
    f.page({ type: "debug-pin", dir: "up", game: "xiangqi" });
    expect(pinsOf(f)).toEqual([{ game: "xiangqi", name: "通幽", words: "看得懂局面，能随机应变。" }]);
    expect(f.posts.filter((p) => p.type === "pin-up")).toEqual([{ type: "pin-up", game: "xiangqi" }]);
    expect(f.reacts.slice(said).map((r) => r.line?.kind)).toEqual(["pin-up"]);
    expect(f.reacts.at(-1)!.line?.values).toMatchObject({ name: "通幽" });
    // 没定过的棋：头一回定守拙
    f.page({ type: "debug-pin", dir: "up", game: "go" });
    expect(f.reacts.at(-1)!.line?.kind).toBe("pin-first");
    expect(pinsOf(f).map((p: { name: string }) => p.name)).toEqual(["守拙", "通幽"]);
    // 降品：只退印，不说不响
    const n = f.reacts.length;
    f.page({ type: "debug-pin", dir: "down", game: "xiangqi" });
    f.page({ type: "debug-pin", dir: "down", game: "xiangqi" });
    expect(pinsOf(f).find((p: { game: string }) => p.game === "xiangqi").name).toBe("小巧");
    expect(f.reacts.length).toBe(n);
    expect(f.posts.filter((p) => p.type === "pin-up")).toHaveLength(2);
    // 不改存档
    expect(readFileSync(join(f.dir, "level.json"), "utf8")).toBe(before);
    expect(existsSync(join(f.dir, "ledger.json")) ? ledgerOf(f).some((i: { key: string }) => i.key.startsWith("pin-")) : false).toBe(false);
    // 关掉调试：回到真的
    f.page({ type: "prefs", prefs: { debug: { on: false, as: null } } });
    expect(pinsOf(f)).toEqual([{ game: "xiangqi", name: "用智", words: "会用计谋取胜。" }]);
    expect(parse({ type: "debug-pin", dir: "sideways", game: "xiangqi" })).toBeNull();
    expect(parse({ type: "debug-pin", dir: "up", game: "chess" })).toBeNull();
  });
});
