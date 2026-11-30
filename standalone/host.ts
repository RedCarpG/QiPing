// 单独运行（docs/standalone.md §2.1、§5.1）：一份本地的 CirraHost，插件后台 activate(host) 照在 Cirra 里一样跑。
//   · 存档：data.path 指到内存文件系统里的 /board-games/（插件 id 不变，文件名、格式都不变）
//   · 小窗：windows.post / onMessage 直连同一页里的页面（排到下一拍，JSON 来回一遍，和隔着进程一样不共用对象）
//   · games.onStart：页面准备好就当作你手动开了一局；没有 talk（talkLeft 这些都不给）：talk-host.ts 走「主线没有 talk」那一路，只说台词
//   · pet.react：不出桌面气泡，回「说了 say 那句」（侧边栏照常显示）
//   · 天气、城市 null；状态当「在、不忙」；problems 打到控制台、交给 onProblem（页面上出一行小提示）；log → console
//   · 没有的：deeds（deeds.ts 认「没有 cirra.deeds」）、memory、chatLog、invite、nextLeg……碰到了抛「单独运行时没有」
import type { CirraHost, PluginGameStart, PluginReaction, PluginSaid, PluginStatus } from "cirra-plugins-kit/api";
import { PLUGIN_API } from "cirra-plugins-kit/api";

export const PLUGIN_ID = "board-games";
export const WINDOW_ID = "board";
/** 内存文件系统里插件的数据文件夹（Cirra 里是 plugin-data\qiping\，里面的文件一样）。 */
export const DATA_DIR = `/${PLUGIN_ID}`;

export interface StandaloneOptions {
  /** 插件版本（plugin.json 的 version）。 */
  version: string;
  /** 后台发给页面（已经排到下一拍、JSON 来回过一遍）。 */
  toPage(data: unknown): void;
  /** 建数据文件夹（内存文件系统的 mkdirSync）。 */
  mkdir(path: string): void;
  /** ⚠ 出了一条（text 为 null 是这一条好了）。 */
  onProblem?(key: string, text: string | null, hint?: string): void;
  log?: Pick<Console, "info" | "warn" | "error">;
  /** 假模型（只为演示、测试：地址带 ?demo，standalone/fake-talk.ts）：给了就补进 games，talk-host.ts 走「叫模型」那一路。 */
  talk?: Record<string, unknown>;
  /** 排到下一拍（测试换成同步的）。 */
  defer?: (fn: () => void) => void;
}

export interface Standalone {
  host: CirraHost;
  /** 页面发来的（window.cirra.send）。 */
  fromPage(data: unknown): void;
  /** 开一局：Cirra 里是主线开了小窗、叫 games.onStart；这里页面准备好就叫一次。 */
  start(how?: PluginGameStart): void;
  /** 关页面（pagehide）：叫 windows.onClosed、games.onStop。 */
  closed(): void;
}

const clone = (v: unknown) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

const NOT_HERE = (what: string) => () => {
  throw new Error(`单独运行时没有 ${what}`);
};

export const IDLE_STATUS: PluginStatus = { fullscreen: false, gameMode: false, dnd: false, focus: false, away: false };

export function createStandalone(o: StandaloneOptions): Standalone {
  const defer = o.defer ?? ((fn) => void setTimeout(fn, 0));
  const log = o.log ?? console;
  const pageFns = new Set<(d: unknown) => void>();
  const closedFns = new Set<() => void>();
  const startFns = new Set<(how: PluginGameStart) => void>();
  const stopFns = new Set<() => void>();
  let open = true;
  o.mkdir(DATA_DIR);

  const games = {
    onStart: (fn: (how: PluginGameStart) => void) => (startFns.add(fn), () => void startFns.delete(fn)),
    onStop: (fn: () => void) => (stopFns.add(fn), () => void stopFns.delete(fn)),
    // 没有游戏中心、主线的对话记录：成绩本来就记在 stats.json
    record: () => false,
    round: () => {},
    raise: () => {},
    showCenter: () => false,
    // talk、talkLeft、talkLevel、setTalkLevel、setContext、onChat、onOpenRecord 平常故意不给：talk-host.ts 看 typeof games.talk 走台词那一路
    // ?demo：补上假模型那一套（o.talk）
    ...(o.talk ?? {}),
  };

  const react = (r: PluginReaction): PluginSaid =>
    r.say ? { said: r.say, via: r.line ? "line" : "say", shown: true, spoken: false } : { said: null, why: "noLine" };

  const host = {
    api: PLUGIN_API,
    plugin: { id: PLUGIN_ID, version: o.version, dir: "/" },
    data: { dir: DATA_DIR, path: (name: string) => `${DATA_DIR}/${String(name).replace(/\\/g, "/").replace(/^\/+/, "")}` },
    log: {
      info: (...a: unknown[]) => log.info("[棋枰]", ...a),
      warn: (...a: unknown[]) => log.warn("[棋枰]", ...a),
      error: (...a: unknown[]) => log.error("[棋枰]", ...a),
    },
    problems: {
      report(key: string, text: string, hint?: string) {
        log.warn("[棋枰] ⚠", text, hint ?? "");
        o.onProblem?.(key, text, hint);
      },
      clear(key: string) {
        o.onProblem?.(key, null);
      },
    },
    windows: {
      open: () => true,
      close: () => {},
      isOpen: () => open,
      post(_id: string, data: unknown) {
        if (!open) return false;
        const copy = clone(data);
        defer(() => o.toPage(copy));
        return true;
      },
      onMessage: (_id: string, fn: (d: unknown) => void) => (pageFns.add(fn), () => void pageFns.delete(fn)),
      onClosed: (_id: string, fn: () => void) => (closedFns.add(fn), () => void closedFns.delete(fn)),
    },
    games,
    pet: { react },
    status: { get: () => ({ ...IDLE_STATUS }), onChange: () => () => {} },
    notifications: { addSource: () => {}, emit: () => {}, onRelay: () => () => {} },
    diary: { count: () => {} },
    place: () => null,
    weather: { now: () => null, onChange: () => () => {} },
    every(ms: number, fn: () => void) {
      const h = setInterval(fn, ms);
      return () => clearInterval(h);
    },
    after(ms: number, fn: () => void) {
      const h = setTimeout(fn, ms);
      return () => clearTimeout(h);
    },
    confirm: async () => false,
    memory: { list: NOT_HERE("memory"), add: NOT_HERE("memory"), remove: NOT_HERE("memory"), rename: NOT_HERE("memory"), onChange: NOT_HERE("memory") },
    chatLog: { recent: () => [], onChange: () => () => {}, addElsewhere: () => () => {}, add: () => {} },
  };

  return {
    host: host as unknown as CirraHost,
    fromPage(data) {
      const copy = clone(data);
      defer(() => {
        for (const fn of pageFns) fn(copy);
      });
    },
    start(how = { mode: "free", by: "you" }) {
      open = true;
      for (const fn of startFns) fn(how);
    },
    closed() {
      if (!open) return;
      for (const fn of closedFns) fn();
      for (const fn of stopFns) fn();
      open = false;
    },
  };
}
