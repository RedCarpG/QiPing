// @ts-check
// 象棋用哪个引擎（docs/xiangqi.md §2.5，X4）：装了 Pikafish、检查过能用时，分析（对局里、复盘、「看那一手」）和「最强」落子
// 问插件（插件起 Pikafish，src/pikafish.ts）；没装、出错、超时就用页面自带的（xiangqi-analysis.js、xiangqi-engine.js）。
// 页面只认插件回来的 raw（和自带分析同一个格子），后面的 buildPly、指导、形势、复盘都不用改。不碰 DOM。

/** 插件迟迟不回（进程卡了、插件重载了）：多等这么久就自己算。 */
export const REPLY_GRACE_MS = 15_000;

/** 状态的一句话（设置里、对局上沿用）。 */
export function engineLabel(state) {
  if (!state) return "自带引擎";
  if (state.kind === "ok") return state.version ? `Pikafish ${state.version}` : state.name || "Pikafish";
  return "自带引擎";
}

/** 象棋（Pikafish）那一路的消息名；五子棋（Rapfi，web/gomoku-rapfi.js）换一套。 */
export const XQ_MSG = { engine: "xq-engine", ask: "xq-pika", stop: "xq-pika-stop", off: "xq-pika-off", set: "xq-engine-set", find: "xq-engine-find", check: "xq-engine-check" };

/**
 * @param {(m: unknown) => void} send 发给插件
 * @param {{ setTimer?: (fn: () => void, ms: number) => unknown, clearTimer?: (h: unknown) => void,
 *   msg?: typeof XQ_MSG, by?: string, config?: object, valid?: (raw: any) => boolean, extra?: (input: any) => object }} [opts]
 *   msg 消息名、by 插件算的标在 raw 上的名字（"pikafish" / "rapfi"）、config 默认设置、valid 插件回的 raw 认不认、extra 问插件时多带的（五子棋的 moves、renju）。
 */
export function createEngineClient(send, opts = {}) {
  const setTimer = opts.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = opts.clearTimer ?? ((h) => clearTimeout(/** @type {number | undefined} */ (h)));
  const MSG = opts.msg ?? XQ_MSG;
  const BY = opts.by ?? "pikafish";
  const valid = opts.valid ?? ((raw) => Array.isArray(raw?.best));
  const extra = opts.extra ?? ((input) => ({ fen: input.startFen, moves: [...input.moves] }));
  let state = { kind: "none" };
  let config = opts.config ? { ...opts.config } : { on: true, path: "", evalFile: "", ms: 1000 };
  let found = null;
  let programs = true;
  let seq = 0;
  /** 最近一次分析实际是谁算的：BY（"pikafish" / "rapfi"）| "builtin" | null（还没算过）。 */
  let last = null;
  const waiting = new Map();

  function finish(id, raw) {
    const w = waiting.get(id);
    if (!w) return;
    waiting.delete(id);
    clearTimer(w.timer);
    w.reply(raw);
  }

  return {
    get state() {
      return state;
    },
    get config() {
      return config;
    },
    get found() {
      return found;
    },
    /** 后台起得了别的程序（Pikafish）没有。 */
    get programs() {
      return programs;
    },
    get last() {
      return last;
    },
    /** 现在问分析会走 Pikafish。 */
    usable: () => state.kind === "ok",
    /** 装了（能用、或者还没检查、正在检查）：设置里「最强」那一档出现。 */
    installed: () => state.kind === "ok" || state.kind === "idle" || state.kind === "checking",

    /** 插件来的消息：是引擎的就处理、回 true。 */
    onMessage(m) {
      if (m?.type === MSG.engine) {
        if (m.state && typeof m.state.kind === "string") state = m.state;
        if (m.config && typeof m.config === "object") config = { ...config, ...m.config };
        found = Array.isArray(m.found) ? m.found.map(String).slice(0, 5) : found;
        // 起不起得了别的程序：后台说 false（网页版）时设置里不出 Pikafish 那几项；没说当作起得了（照旧）
        if (typeof m.programs === "boolean") programs = m.programs;
        // 用不了了：等着的那些都自己算
        if (state.kind !== "ok") for (const id of [...waiting.keys()]) finish(id, null);
        return true;
      }
      if (m?.type === MSG.ask && typeof m.id === "string") {
        finish(m.id, m.raw && typeof m.raw === "object" && valid(m.raw) ? m.raw : null);
        return true;
      }
      return false;
    },

    /**
     * 算一个局面。input：象棋 { startFen, moves }、五子棋 { moves, renju }（extra 拼进消息）；local(done) 跑自带的那一份、回取消函数；done(raw, by) by 是 BY | "builtin"。
     * purpose：analyze 分析、move「最强」落子；ms：每步多久（不给用设置里的）。回取消函数。
     * @param {any} input
     * @param {(raw: any, by: string) => void} done
     * @param {(done: (raw: any) => void) => (() => void) | null | void} local
     * @param {{ purpose?: string, ms?: number }} [o]
     */
    analyze(input, done, local, { purpose = "analyze", ms } = {}) {
      let cancelLocal = null;
      let off = false;
      const fallback = () => {
        if (off) return;
        last = "builtin";
        cancelLocal = local((raw) => {
          if (!off) done(raw, "builtin");
        });
      };
      if (state.kind !== "ok") {
        fallback();
        return () => {
          off = true;
          cancelLocal?.();
        };
      }
      const id = `p${++seq}`;
      const wait = (ms ?? config.ms ?? 1000) + REPLY_GRACE_MS;
      waiting.set(id, {
        timer: setTimer(() => finish(id, null), wait),
        reply: (raw) => {
          if (off) return;
          if (!raw) return fallback();
          last = BY;
          // 标在 raw 上：这一步的分析是 Pikafish（Rapfi）的尺子（水平分、突变、关键一手不用它）
          raw.by = BY;
          done(raw, BY);
        },
      });
      send({ type: MSG.ask, id, ...extra(input), ...(ms ? { ms } : {}), purpose });
      return () => {
        off = true;
        if (waiting.has(id)) {
          const w = waiting.get(id);
          waiting.delete(id);
          clearTimer(w.timer);
          send({ type: MSG.stop });
        }
        cancelLocal?.();
      };
    },

    /** 全屏、打游戏时：插件先关掉进程（回来用到时再起）；等着的都自己算。 */
    pause() {
      send({ type: MSG.off });
      for (const id of [...waiting.keys()]) finish(id, null);
    },

    set(c) {
      send({ type: MSG.set, config: c });
    },
    find() {
      send({ type: MSG.find });
    },
    check() {
      send({ type: MSG.check });
    },
  };
}
