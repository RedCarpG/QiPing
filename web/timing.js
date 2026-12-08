// @ts-check
// 限时（docs/board-games/timer-design.md）：和她下只限你每一手（她是电脑，给她限时没有意义）；档位表、每手限时的状态机、钟本身。
// 状态机全是纯函数（不碰时钟和 DOM），插件和页面各读一份；表只在这里改。
// 每一手从整长度开始倒数，落子就停，轮到你下一手再给满；倒数到 0 就超时（判负，照认输进记录）。

/**
 * @typedef {{ perMs: number }} LimitSpec 你每一手的长度（毫秒）
 * @typedef {{ left: number, per: number }} TimeState 这一手还剩多少、每手多长
 * @typedef {"off" | "fast" | "mid" | "slow"} Tier
 * @typedef {{ text: string, red: boolean, on: boolean }} SealSide 盘边那一枚印
 */

export const TIERS = /** @type {readonly Tier[]} */ (["off", "fast", "mid", "slow"]);
export const TIER_NAME = { off: "不限时", fast: "短香", mid: "中香", slow: "长香" };

/** 每种棋每一档：[快, 中, 慢] 每手几秒（围棋按路数分档：9 路一行，13、19 路一行）。 */
const TABLE = {
  gomoku: [20, 30, 60],
  go9: [20, 30, 60],
  go13: [30, 60, 90],
  xiangqi: [40, 60, 120],
};

const rowOf = (game, size) => (game === "go" ? (size >= 13 ? TABLE.go13 : TABLE.go9) : game === "gomoku" ? TABLE.gomoku : TABLE.xiangqi);
const idx = (tier) => (tier === "fast" ? 0 : tier === "mid" ? 1 : tier === "slow" ? 2 : -1);

/** 这一档的钟；不限时（或认不得的档）是 null。 */
export function limitSpec(game, tier, size = 0) {
  const i = idx(tier);
  return i < 0 ? null : { perMs: rowOf(game, size)[i] * 1000 };
}

/** 新局页上按钮的字：「短香 20 秒」。 */
export const tierLabel = (game, tier, size = 0) => (idx(tier) < 0 ? TIER_NAME.off : `${TIER_NAME[tier]} ${rowOf(game, size)[idx(tier)]} 秒`);

/** 新局页「限时」下面那行小字。 */
export function tierNote(game, tier, size = 0) {
  const s = limitSpec(game, tier, size);
  return s ? `你每一手点一炷香，${s.perMs / 1000} 秒燃尽，香尽判负。她不限时。` : "";
}

/**
 * 这一种棋用哪一档：prefs.limit 里记着的（以前总时间的「快 · 中 · 慢」也存成这三个字，照同名的每手档读）；
 * 没记过、老存档里 blitz（以前细则里的「快棋」）开着的当「快」。
 * @param {{ limit?: Record<string, unknown>, blitz?: unknown }} prefs
 * @returns {Tier}
 */
export function limitOf(prefs, game) {
  const t = prefs?.limit?.[game];
  if (t === "off" || t === "fast" || t === "mid" || t === "slow") return t;
  return prefs?.blitz === true ? "fast" : "off";
}

// ── 状态机（纯函数）──────

/** @param {LimitSpec} spec @returns {TimeState} */
export const newState = (spec) => ({ left: Math.max(0, spec.perMs), per: Math.max(0, spec.perMs) });

/** 这一段用掉 dt 毫秒：回新状态和有没有超时。 @param {TimeState} st */
export function spend(st, dt) {
  const left = st.left - Math.max(0, dt);
  return left > 0 ? { st: { ...st, left }, out: false } : { st: { ...st, left: 0 }, out: true };
}

/** 走了一手（或悔棋）：下一手重新给满。 @param {TimeState} st */
export const moved = (st) => (st.left === st.per ? st : { ...st, left: st.per });

/** 盘边那枚印上写的剩余毫秒。 */
export const shown = (/** @type {TimeState} */ st) => st.left;

/** 变朱的界线：10 秒和每手长度三分之一里小的那个。 */
export const redAt = (/** @type {TimeState} */ st) => Math.min(10_000, st.per / 3);
export const isRed = (/** @type {TimeState} */ st) => shown(st) <= redAt(st);

/** 「0:19」「1:00」；向上取整到秒。 */
export function fmt(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * 盘边那一枚印（只有你的）：轮到你才亮；轮到她时淡着、写下一手的整长度，不变朱。
 * @param {TimeState} st
 * @returns {SealSide}
 */
export const sealView = (st, youTurn) => ({ text: fmt(shown(st)), red: !!youTurn && isRed(st), on: !!youTurn });

// ── 钟 ──────

/** 页面显示用：现在在走的那个钟（没有是 null；left、per 是这一手还剩、每手多长，毫秒），main.js 每次 render 和钟跳一下时读，画盘边的香。 */
/** @type {{ view: null | { kind: string, you: SealSide, left: number, per: number } }} */
export const timeSeals = { view: null };

/**
 * 钟：轮到你时 start / resume、你落子后 pause，暂停时 pause / resume（停表），到点 onOut。onTick 每 250 毫秒一次（只改字，不做动画）。
 * start(数字) 是围棋、象棋细则里的「快棋」（那一手的毫秒，stop 时清掉，不出印）；
 * start(LimitSpec) 是限时：整局挂着一个钟（persistent，轮到她时只停表、印还在），你每走一手 moved() 给满。
 * @param {{ onTick?: (left: number) => void, onOut?: () => void, now?: () => number, timers?: Pick<typeof globalThis, "setInterval" | "clearInterval">, kind?: string, limit?: () => LimitSpec | null }} [opts]
 * limit：现在这一局的钟（hold 摆回封着的局时用来认是不是限时的钟）。
 */
export function createClock({ onTick, onOut, now = () => Date.now(), timers = globalThis, kind = "", limit } = {}) {
  /** @type {TimeState | null} */
  let st = null;
  let persistent = false;
  let youTurn = true;
  let since = 0;
  let timer = null;
  let running = false;
  const clear = () => {
    if (timer) timers.clearInterval(timer);
    timer = null;
  };
  const publish = () => {
    timeSeals.view = persistent && st ? { kind, you: sealView(st, youTurn), left: shown(st), per: st.per } : null;
  };
  const tick = () => {
    if (!running || !st) return;
    const t = now();
    const r = spend(st, t - since);
    st = r.st;
    since = t;
    publish();
    if (r.out) {
      running = false;
      clear();
      onTick?.(0);
      onOut?.();
      return;
    }
    onTick?.(shown(st));
  };
  const go = () => {
    since = now();
    running = true;
    timer = timers.setInterval(tick, 250);
  };
  return {
    /** @param {number | LimitSpec} v */
    start(v) {
      clear();
      persistent = typeof v === "object";
      st = newState(typeof v === "object" ? v : { perMs: v });
      go();
      publish();
      onTick?.(shown(st));
    },
    stop() {
      running = false;
      st = null;
      persistent = false;
      clear();
      publish();
    },
    pause() {
      if (!running) return;
      tick();
      running = false;
      clear();
    },
    /** 封盘（docs/board-games-ui.md U2）：停着，这一手剩 ms（关窗再开、切回来时接着走）。 */
    hold(ms) {
      clear();
      running = false;
      if (typeof ms === "number" && ms > 0) {
        const lim = limit?.();
        persistent = !!lim;
        st = { left: ms, per: lim ? lim.perMs : ms };
        publish();
      } else st = null;
    },
    resume() {
      if (running || !st || shown(st) <= 0) return;
      go();
    },
    /** 走了一手（或悔了棋）：下一手给满。 */
    moved() {
      if (st) st = moved(st);
      publish();
    },
    /** 轮到谁（只影响那枚印亮不亮）。 */
    turn(you) {
      youTurn = !!you;
      publish();
    },
    get left() {
      return st ? shown(st) : null;
    },
    get running() {
      return running;
    },
    /** 限时的钟（整局挂着、出印）；围棋、象棋的快棋是 false。 */
    get persistent() {
      return persistent && st !== null;
    },
  };
}
