// @ts-check
// 关键时刻的镜头（设计 docs/board-games-feel.md §16）：只在开局、终局那一下发生一次，播完就停，平常什么都没有。
//   终局（胜、负，由最后一手定的）：决胜那一手落定以后先停 HOLD 毫秒（大字还不起，桌上静着），
//     大字起来时上下压黑边（各占窗口高的 BARS）、棋盘那一栏推近 PUSH、四周的界面淡下去，停一会儿，收回。
//     停的那一段算在大字的时长里（web/feel-end.js 把大字压短 HOLD），终局整段还是 ≤ 1.8 秒。
//   开局（对弈、指点开出来、播开局墨雾的那一次）：一开始黑边压着、棋盘推近、界面淡着，停一下，退开。
// 三档（web/motion.js）：正常全有；少 = 不压黑边、不推近、不停，只把四周的界面淡下去再淡回来；关（含系统减少动态效果）= 什么都没有。
// 怎么动：只改 CSS——黑边两条 div 的 height、#wrap 的 scale（个别变换属性，和棋盘一颤的 transform 叠得上）、
//   #card 上一个变量 --cine-fade（四周界面的 filter: opacity()，和它们自己的 opacity 相乘，不顶掉）；走合成器，每帧 JS 只是几个数。
//   全是 t 的解析式（同一个 t 同一个样子）：假时钟逐帧录、真时钟播、跳到最后都一样。
// 推近时 #wrap 的 getBoundingClientRect 会跟着放大：终局时大字播完 main.js 本来就重摆一次（renderAgain）；开局这一下播完也叫 onDone 重摆。

/** 参数（毫秒、比例）。 */
export const CINE = Object.freeze({
  /** 决胜那一手落定以后停多久再起大字（只「正常」）。 */
  hold: 280,
  /** 黑边各占窗口高的几成。 */
  bars: 0.085,
  /** 推近多少（1 + push）。 */
  push: 0.025,
  /** 四周的界面淡到多少（1 - fade）。 */
  fade: 0.88,
  /** 终局：从大字起来算，进、停、收。 */
  end: Object.freeze({ in: 320, stay: 600, out: 420 }),
  /** 开局：压着停一下，再退开。 */
  open: Object.freeze({ stay: 250, out: 600 }),
});
/** 终局这一段多长（从大字起来算）。 */
export const CINE_END_DUR = CINE.end.in + CINE.end.stay + CINE.end.out;
/** 开局这一段多长。 */
export const CINE_OPEN_DUR = CINE.open.stay + CINE.open.out;

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const easeOut = (x) => 1 - (1 - clamp01(x)) ** 3;
const easeInOut = (x) => {
  x = clamp01(x);
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
};

/**
 * 这一刻压到几成（0 = 平常，1 = 压到最紧）。kind：「end」（t 从大字起来算，t < 0 是还没到）「open」（t 从开局算）。
 * @param {"end" | "open"} kind @param {number} t
 */
export function cineK(kind, t) {
  if (kind === "end") {
    const E = CINE.end;
    if (t < 0 || t >= CINE_END_DUR) return 0;
    if (t < E.in) return easeOut(t / E.in);
    if (t < E.in + E.stay) return 1;
    return 1 - easeInOut((t - E.in - E.stay) / E.out);
  }
  const O = CINE.open;
  if (t < 0) return 1;
  if (t >= CINE_OPEN_DUR) return 0;
  if (t < O.stay) return 1;
  return 1 - easeInOut((t - O.stay) / O.out);
}

/**
 * 这一刻的样子：bars 黑边各占窗口高的几成、push 推近的倍数、fade 四周界面的不透明度。
 * @param {"end" | "open"} kind @param {number} t @param {string} motion「normal」「less」「off」
 */
export function cineAt(kind, t, motion) {
  if (motion === "off") return { bars: 0, push: 1, fade: 1 };
  const k = cineK(kind, t);
  const full = motion === "normal";
  return { bars: full ? CINE.bars * k : 0, push: full ? 1 + CINE.push * k : 1, fade: 1 - CINE.fade * k };
}

/** 终局要不要先停一下（只「正常」，只胜、负：由最后一手定的）。 */
export const holdOf = (scene, motion) => (motion === "normal" && (scene === "win" || scene === "lose") ? CINE.hold : 0);

/**
 * @typedef {{ at: (kind: "end" | "open", t: number, motion: string) => void, reset: () => void, open: (motion: string, onDone?: () => void) => void, live: () => boolean, finish: () => void }} Cine
 */

/**
 * 接到页面上：card 是整窗（#card，黑边放在这里），wrap 是棋盘那一栏（#wrap，推近它），board 是棋盘画布（推近的中心）。
 * now、raf 可以换（测试）；默认 performance.now、requestAnimationFrame（Playwright 的假时钟管得到）。
 * @param {{ card: HTMLElement, wrap: HTMLElement, board: HTMLElement, now?: () => number, raf?: (f: FrameRequestCallback) => number, caf?: (id: number) => void, doc?: Document }} o
 * @returns {Cine}
 */
export function createCine(o) {
  const { card, wrap, board } = o;
  const now = o.now ?? (() => performance.now());
  const raf = o.raf ?? ((f) => requestAnimationFrame(f));
  const caf = o.caf ?? ((id) => cancelAnimationFrame(id));
  const doc = o.doc ?? (typeof document !== "undefined" ? document : null);
  const bars = ["top", "bottom"].map((at) => {
    const b = (doc ?? card.ownerDocument).createElement("div");
    b.className = "cine-bar";
    b.dataset.at = at;
    b.setAttribute("aria-hidden", "true");
    card.append(b);
    return b;
  });
  let on = false;
  let centerWrap = false;

  /** @param {{ bars: number, push: number, fade: number }} v */
  function apply(v) {
    const idle = v.bars <= 0 && v.push <= 1 && v.fade >= 1;
    if (idle) {
      if (!on) return;
      on = false;
      for (const b of bars) b.style.height = "";
      wrap.style.scale = "";
      wrap.style.transformOrigin = "";
      card.style.removeProperty("--cine-fade");
      delete card.dataset.cine;
      return;
    }
    if (!on) {
      // 推近的中心：终局是棋盘正中（#wrap 里的坐标）；开局棋盘可能正从新局页的位置滑回正中，用这一栏的正中（它要停到的地方）。
      // 只在开始那一下量一次（推近以后再量就被放大了）
      const w = wrap.getBoundingClientRect();
      const r = centerWrap ? w : board.getBoundingClientRect();
      wrap.style.transformOrigin = `${(r.left - w.left + r.width / 2).toFixed(1)}px ${(r.top - w.top + r.height / 2).toFixed(1)}px`;
      card.dataset.cine = "";
      on = true;
    }
    const H = card.clientHeight;
    // 固定画面（web/stage.js）：黑边从窗口边压进来，多出来那一条（--stage-y）也要盖上
    const out = parseFloat(card.ownerDocument?.documentElement?.style?.getPropertyValue?.("--stage-y") ?? "") || 0;
    for (const b of bars) b.style.height = v.bars > 0 ? `${(H * v.bars + out).toFixed(2)}px` : "";
    wrap.style.scale = v.push > 1 ? v.push.toFixed(5) : "";
    card.style.setProperty("--cine-fade", v.fade.toFixed(4));
  }

  // 开局那一下自己转 rAF（终局跟着大字的帧走，见 at）
  let id = 0;
  let t0 = 0;
  let mo = "normal";
  /** @type {(() => void) | undefined} */
  let after;
  function tick() {
    const t = now() - t0;
    apply(cineAt("open", t, mo));
    if (t < CINE_OPEN_DUR) id = raf(tick);
    else stop();
  }
  function stop() {
    if (id) caf(id);
    id = 0;
    apply({ bars: 0, push: 1, fade: 1 });
    const f = after;
    after = undefined;
    f?.();
  }
  const onVis = () => {
    if (doc?.hidden && id) stop();
  };
  doc?.addEventListener?.("visibilitychange", onVis);

  return {
    at(kind, t, motion) {
      if (id) stop();
      centerWrap = false;
      apply(cineAt(kind, t, motion));
    },
    reset() {
      if (id) return stop();
      apply({ bars: 0, push: 1, fade: 1 });
    },
    open(motion, onDone) {
      if (id) stop();
      if (motion === "off" || doc?.hidden) return void onDone?.();
      mo = motion;
      after = onDone;
      centerWrap = true;
      t0 = now();
      apply(cineAt("open", 0, mo));
      id = raf(tick);
    },
    live: () => on,
    finish() {
      if (id) stop();
      else apply({ bars: 0, push: 1, fade: 1 });
    },
  };
}
