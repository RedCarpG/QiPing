// @ts-check
// 限时（docs/board-games/timer-design.md）：一个钟模型 { 总时间, 读秒次数, 每次几秒 }，档位表，总时间 + 读秒的状态机，钟本身。
// 状态机全是纯函数（不碰时钟和 DOM），插件和页面各读一份；表只在这里改。
// 读秒（日式简化）：总时间用完后每一手有一个整长度，这个长度内落子读秒次数不减；超了用掉一次、再给一个整长度，次数用光再超就超时。

/**
 * @typedef {{ mainMs: number, byoN: number, byoMs: number }} LimitSpec 总时间、读秒次数、每次几秒（毫秒）
 * @typedef {{ main: number, byo: boolean, cur: number, byoLeft: number, per: number }} TimeState
 * @typedef {"off" | "fast" | "mid" | "slow"} Tier
 * @typedef {{ text: string, red: boolean, dots: number, on: boolean }} SealSide 盘边一枚印
 */

export const TIERS = /** @type {readonly Tier[]} */ (["off", "fast", "mid", "slow"]);
export const TIER_NAME = { off: "不限时", fast: "快", mid: "中", slow: "慢" };
/** 读秒次数（每一档都是 3 次）。 */
export const BYO_N = 3;
const MIN = 60_000;

/** 每种棋每一档：[快, 中, 慢] 分钟，读秒每次几秒（围棋、象棋按路数分档）。 */
const TABLE = {
  gomoku: { mins: [3, 10, 20], byo: 10 },
  go9: { mins: [5, 15, 30], byo: 15 },
  go13: { mins: [7, 20, 45], byo: 20 },
  go19: { mins: [10, 30, 60], byo: 30 },
  xiangqi: { mins: [5, 15, 30], byo: 20 },
};

const rowOf = (game, size) => (game === "go" ? (size >= 19 ? TABLE.go19 : size >= 13 ? TABLE.go13 : TABLE.go9) : game === "gomoku" ? TABLE.gomoku : TABLE.xiangqi);

/** 这一档的钟；不限时（或认不得的档）是 null。 */
export function limitSpec(game, tier, size = 0) {
  const i = tier === "fast" ? 0 : tier === "mid" ? 1 : tier === "slow" ? 2 : -1;
  if (i < 0) return null;
  const r = rowOf(game, size);
  return { mainMs: r.mins[i] * MIN, byoN: BYO_N, byoMs: r.byo * 1000 };
}

/** 新局笺上按钮的字：「快 · 3 分」。 */
export const tierLabel = (game, tier, size = 0) => (tier === "off" ? TIER_NAME.off : `${TIER_NAME[tier]} ${rowOf(game, size).mins[tier === "fast" ? 0 : tier === "mid" ? 1 : 2]} 分`);

/** 新局笺上「限时」下面那行小字。 */
export function tierNote(game, tier, size = 0) {
  const s = limitSpec(game, tier, size);
  if (!s) return "";
  return `每人 ${s.mainMs / MIN} 分钟，用完后读秒 ${s.byoN} 次、每次 ${s.byoMs / 1000} 秒，超时判负。她也一样守时，棋力不变。`;
}

/**
 * 这一种棋用哪一档：prefs.limit 里记着的；没记过、老存档里 blitz 开着的当「快」（只五子棋；围棋、象棋的快棋还是每手限时）。
 * @param {{ limit?: Record<string, unknown>, blitz?: unknown }} prefs
 * @returns {Tier}
 */
export function limitOf(prefs, game) {
  const t = prefs?.limit?.[game];
  if (t === "off" || t === "fast" || t === "mid" || t === "slow") return t;
  return game === "gomoku" && prefs?.blitz === true ? "fast" : "off";
}

// ── 状态机（纯函数）──────

/** @param {LimitSpec} spec @returns {TimeState} */
export function newState(spec) {
  const inByo = !(spec.mainMs > 0);
  return { main: Math.max(0, spec.mainMs), byo: inByo, cur: inByo ? spec.byoMs : 0, byoLeft: spec.byoN, per: spec.byoMs };
}

/** 这一段用掉 dt 毫秒：回新状态和有没有超时。 @param {TimeState} st */
export function spend(st, dt) {
  let { main, byo, cur, byoLeft } = st;
  if (!byo) {
    if (dt < main) return { st: { ...st, main: main - dt }, out: false };
    dt -= main;
    main = 0;
    byo = true;
    cur = st.per;
  }
  if (!(st.per > 0)) return { st: { ...st, main: 0, byo: true, cur: 0, byoLeft: 0 }, out: true };
  cur -= dt;
  while (cur <= 0) {
    if (byoLeft <= 0) return { st: { ...st, main: 0, byo: true, cur: 0, byoLeft: 0 }, out: true };
    byoLeft--;
    cur += st.per;
  }
  return { st: { ...st, main: 0, byo: true, cur, byoLeft }, out: false };
}

/** 走了一手（或悔棋）：读秒阶段这一手的长度重新给满，不退还已用的时间，也不动读秒次数。 @param {TimeState} st */
export const moved = (st) => (st.byo ? { ...st, cur: st.per } : st);

/** 盘边那枚印上写的剩余毫秒：总时间阶段是总时间剩的，读秒阶段是这一手剩的。 */
export const shown = (/** @type {TimeState} */ st) => (st.byo ? st.cur : st.main);

/** 变朱的界线：10 秒和（读秒的）每手长度的三分之一里小的那个；总时间阶段 10 秒。 */
export const redAt = (/** @type {TimeState} */ st) => (st.byo && st.per > 0 ? Math.min(10_000, st.per / 3) : 10_000);
export const isRed = (/** @type {TimeState} */ st) => shown(st) <= redAt(st);

/** 「12:40」「0:19」；向上取整到秒。 */
export function fmt(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * 盘边两枚印要画的：{ you, her }，各是 { text, red, dots（还剩几次读秒）, on（轮到谁谁亮） }。
 * 她那一枚这一版不走表，一直停在总时间（她守时是下一步）。
 * @param {TimeState} st
 * @param {LimitSpec} spec
 */
export function sealView(st, spec, youTurn) {
  return {
    you: { text: fmt(shown(st)), red: isRed(st), dots: st.byoLeft, on: !!youTurn },
    her: { text: fmt(spec.mainMs > 0 ? spec.mainMs : spec.byoMs), red: false, dots: spec.byoN, on: !youTurn },
  };
}

// ── 钟 ──────

/** 页面显示用：现在在走的那个钟的印（没有是 null），main.js 每次 render 和钟跳一下时读。 */
/** @type {{ view: null | { kind: string, you: SealSide, her: SealSide } }} */
export const timeSeals = { view: null };

/**
 * 钟：轮到你时 start、你落子后 pause，暂停时 pause / resume（停表），到点 onOut。onTick 每 250 毫秒一次（只改字，不做动画）。
 * start(数字) 是老的「每手限时」（那一手的毫秒，stop 时清掉）；start(LimitSpec) 是总时间 + 读秒，整局一个钟（persistent，pause 不清）。
 * @param {{ onTick?: (left: number) => void, onOut?: () => void, now?: () => number, timers?: Pick<typeof globalThis, "setInterval" | "clearInterval">, kind?: string, limit?: () => LimitSpec | null }} [opts]
 * limit：现在这一局的钟（hold 摆回封着的局时用来认是不是整局一个钟）。
 */
export function createClock({ onTick, onOut, now = () => Date.now(), timers = globalThis, kind = "", limit } = {}) {
  /** @type {TimeState | null} */
  let st = null;
  /** @type {LimitSpec | null} */
  let spec = null;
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
    timeSeals.view = persistent && st && spec ? { kind, ...sealView(st, spec, youTurn) } : null;
  };
  const left = () => (st ? shown(st) : null);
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
      spec = typeof v === "object" ? v : { mainMs: v, byoN: 0, byoMs: 0 };
      st = newState(spec);
      go();
      publish();
      onTick?.(shown(st));
    },
    stop() {
      running = false;
      st = null;
      spec = null;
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
    /** 封盘（docs/board-games-ui.md U2）：停着，剩 ms（关窗再开、切回来时接着走）。只存了剩余毫秒，读秒次数回到满。 */
    hold(ms) {
      clear();
      running = false;
      if (typeof ms === "number" && ms > 0) {
        const lim = limit?.();
        persistent = !!lim;
        spec = lim ? { ...lim, mainMs: ms } : { mainMs: ms, byoN: 0, byoMs: 0 };
        st = newState(spec);
        publish();
      } else st = null;
    },
    resume() {
      if (running || !st || shown(st) <= 0) return;
      go();
    },
    /** 你走了一手（或悔了棋）：读秒的这一手重新给满。 */
    moved() {
      if (st) st = moved(st);
      publish();
    },
    /** 轮到谁（只影响哪一枚印亮）。 */
    turn(you) {
      youTurn = !!you;
      publish();
    },
    get left() {
      return left();
    },
    get running() {
      return running;
    },
    /** 整局一个钟（总时间 + 读秒）；老的每手限时是 false。 */
    get persistent() {
      return persistent && st !== null;
    },
  };
}
