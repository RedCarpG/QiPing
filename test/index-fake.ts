// 棋枰后台那一半的假宿主（index.test.ts、game-host.test.ts 共用）：activate() 接上一个假的 cirra，
// 页面发来的、她说的、存的都记下来给测试查。trace 按先后记下终局时碰到宿主的每一样（game-host.test.ts 用）。
import type { SaveAs } from "../src/hand-out.js";
import { tmpDir } from "./tmp-dir.js";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CirraHost, PluginDeed, PluginGameRecord, PluginGameStart, PluginPlace, PluginReaction, PluginSource, PluginWeatherNow } from "cirra-plugins-kit/api";
import { activate } from "../src/index.js";
import type { PluginGameChat, PluginGameContext, PluginTalkRequest, PluginTalkResult } from "../src/talk-host.js";
import { buildPly } from "../web/gomoku-analysis.js";
import { GAME, analyses } from "./helpers.js";

export const flush = () => new Promise((r) => setTimeout(r, 0));

/** §3.1 那一局每一手的分析（页面会发的 ply）。 */
export const RES = analyses(GAME);
export const PLIES = GAME.map((cell, j) => buildPly({ moves: GAME, k: j + 1, cell, before: RES[j], after: RES[j + 1], you: 1, note: j === 9 ? "win" : "search" }));

export interface Call {
  req: PluginTalkRequest;
  cancelled: boolean;
  /** done 回了（说完、退回台词）。 */
  settled?: boolean;
  /** 桌面上冒出来了（小窗里的那句：念完了）。测试自己置。 */
  shown?: boolean;
  /** 说完以后、冒出来之前被 cancel：主线撤回（event-drop / 停语音）。 */
  retracted?: boolean;
  resolve(r: PluginTalkResult): void;
}

/**
 * 开局那一句（开局只说一句、叫 opening）：最近那次 opening 的退路台词。
 * 问你要不要、「欠一句」的不叫 opening，直接看 f.reacts。
 */
export function openLine(f: { calls: Call[] }) {
  return f.calls.filter((c) => c.req.kind === "opening").at(-1)?.req.fallback as { kind: string; values?: Record<string, string | number> } | undefined;
}

/** 终局那一句（终局也只说一句、叫 ending）：最近那次 ending 的退路台词。她的表情、动作是 f.reacts 最后一条（不带台词）。 */
export function endLineOf(f: { calls: Call[] }) {
  return f.calls.filter((c) => c.req.kind === "ending").at(-1)?.req.fallback as { kind: string; values?: Record<string, string | number> } | undefined;
}

export function fake({ talk = true, files = {}, now, api = "1.32", deeds: withDeeds = false, deedProxy = false, dir: reuse, weatherOk = true, saveFile, saveAs, debug, trace = [] }: { debug?: boolean; talk?: boolean; files?: Record<string, string>; now?: () => number; api?: string; deeds?: boolean; deedProxy?: boolean; dir?: string; weatherOk?: boolean; saveFile?: (name: string, text: string) => void; saveAs?: SaveAs; trace?: string[] } = {}) {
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
  /** 去掉过的 ⚠（key）。 */
  const cleared: string[] = [];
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
    record: (r: PluginGameRecord) => (trace.push(`record:${r.name}=${r.value}`), records.push(r), false),
    round: (r: { summary: string; recordId?: string }) => (trace.push("round"), order.push("round"), void rounds.push(r)),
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
        trace.push(`talk:${req.kind}:${(req.fallback as { kind?: string } | undefined)?.kind ?? ""}`);
        return {
          id: `h${calls.length}`,
          done,
          cancel() {
            trace.push(`cancel:${req.kind}`);
            call.cancelled = true;
            // 照主线：说完了的，还没冒出来才撤得回来；没说完的停生成
            if (call.settled) call.retracted = !call.shown;
            else resolve({ status: "cancelled" });
          },
        };
      },
      talkLeft: () => ({ round: 3, day: 78, dayMax: 100, low: false, ready: true, level }),
      talkLevel: () => level,
      setTalkLevel: (l: string) => void (level = l),
      setContext: (c: PluginGameContext | null) => (trace.push(`context:${c ? "on" : "null"}`), void contexts.push(c)),
      onChat: (fn: (e: PluginGameChat) => void) => ((onChat = fn), () => {}),
      onOpenRecord: (fn: (id: string) => void) => ((onOpen = fn), () => {}),
      showCenter: () => true,
    });
  const host = {
    api,
    data: { dir, path: (n: string) => join(dir, n) },
    log: { info() {}, warn: (what: string) => void warns.push(what), error() {} },
    windows: {
      post: (_id: string, data: unknown) => (trace.push(`post:${(data as { type?: string }).type}`), posts.push(data), true),
      onMessage: (_id: string, fn: (d: unknown) => void) => ((onMsg = fn), () => {}),
      onClosed: (_id: string, fn: () => void) => ((onClose = fn), () => {}),
    },
    games,
    // 1.25 的主线回她实际说了什么；旧的回 undefined
    pet: { react: (r: PluginReaction) => (trace.push(`react:${r.line?.kind ?? ""}:${r.emotion ?? ""}`), reacts.push(r), talk ? { said: r.say, via: "line", shown: true, spoken: true } : undefined) },
    notifications: { addSource: (src: PluginSource) => void sources.push(src) },
    diary: { count: (l: string) => (trace.push("diary"), void diary.push(l)) },
    ...(withDeeds ? { deeds: { report: (d: PluginDeed) => (deeds.push(d), "recorded" as const) } } : {}),
    ...(deedProxy ? { deeds: new Proxy({}, { get: (_t, k) => (...a: unknown[]) => (deedCalls.push([String(k), ...a]), "recorded") }) } : {}),
    problems: { report: (key: string, text: string) => void problems.push(`${key}: ${text}`), clear: (key: string) => void cleared.push(key) },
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
    cleared,
    order,
    trace,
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

export const end = (over: Partial<Record<string, unknown>> = {}) => ({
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
