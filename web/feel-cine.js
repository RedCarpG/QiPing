// @ts-check
import { animStep } from "./anim-clock.js";
// 关键时刻的镜头（设计 docs/board-games-feel.md §16）：只在开局、终局那一下发生一次，播完就停，平常什么都没有。
//   终局（胜、负，由最后一手定的）：决胜那一手落定以后先停 HOLD 毫秒（大字还不起，桌上静着），
//     大字起来时上下压黑边（各占窗口高的 BARS）、棋盘那一栏推近 PUSH、四周的界面淡下去，停一会儿，收回。
//     停的那一段算在大字的时长里（web/feel-end.js 把大字压短 HOLD），终局整段还是 ≤ 1.8 秒。
//   开局（对弈、指点开出来、播开局墨雾的那一次）：一开始黑边压着、棋盘推近、界面淡着，停一下，退开。
// 三档（web/motion.js）：正常全有；少 = 不压黑边、不推近、不停，只把四周的界面淡下去再淡回来；关（含系统减少动态效果）= 什么都没有。
// 怎么动：压起来那一下给每样东西挂一段暂停着的动画（WAAPI）——黑边两条 div 的 scaleY（高度一开始定好）、#wrap 的 scale
//   （个别变换属性，和棋盘一颤的 transform 叠得上）、四周界面各自的 filter: opacity()（和它们自己的 opacity 相乘，不顶掉）；
//   每帧只把动画的 currentTime 拨到这一刻压到几成，合成器按新的数把画好的几层叠一遍，不改样式、不重排、不重画。
//   全是 t 的解析式（同一个 t 同一个样子）：假时钟逐帧录、真时钟播、跳到最后都一样。开局那一段的 t 一帧最多走 ANIM_STEP（web/anim-clock.js）。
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
/** 预演（rehearse）：至少放多久（毫秒）、画上几帧、推近多少（一千像素挪 0.04 像素）、界面淡多少、黑边多高（像素）。都看不出来，又不能正好是 0：合成器会当没有。 */
export const CINE_REHEARSE = Object.freeze({ ms: 120, frames: 4, push: 0.00004, fade: 0.02, bar: 0.02 });
/** 镜头挂在各样东西上的动画的 id（别处取消自己的动画时认它、别取消掉）。 */
export const CINE_ANIM = "cine";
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
 * @typedef {{ at: (kind: "end" | "open", t: number, motion: string) => void, reset: () => void, open: (motion: string, onDone?: () => void) => void, rehearse: (motion: string, onDone?: () => void) => boolean, warm: () => boolean, live: () => boolean, finish: () => void }} Cine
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
  /** 正在放的预演：收掉它。 */
  // 放过镜头、或预演画够了：要编的都编好了，不用再预演
  let warm = false;
  let endRehearse = /** @type {(() => void) | null} */ (null);
  let centerWrap = false;
  /**
   * 压着的那一阵：每样东西一段暂停着的动画（WAAPI，0 → 1 秒对应 平常 → 压到最紧，线性），每帧只把 currentTime 拨到这一刻压到几成。
   * 推近（#wrap 的 scale）、黑边（scaleY，高度一开始定好）、四周界面的 filter: opacity() 都是合成器自己动的属性：
   * 不改样式、不重排、不重画，显卡只把已经画好的几层按新的数叠一遍。没有 animate（测试的假元素）退回直接改样式。
   * @type {{ push: Animation | null, bars: Animation[], fade: Animation[], seen: Set<Element> } | null}
   */
  let anims = null;
  const canAnimate = typeof (/** @type {any} */ (wrap).animate) === "function";
  const KF = 1000;
  /** 黑边动画里「刚压起来」那一刻（多出来那一条已经盖上）：0 是不压（「少」、收回），之后按压到几成线性长到 1。 */
  const BAR_ON = 1e-4;
  /**
   * 四周跟着淡的那些界面。没有 animate 的环境（单元测试的假节点）只记一个 --cine-fade 给测试看，界面上不淡。
   * 上沿那一条淡的是它里面的每一样（#bar > *），不是 #bar 本身：#bar 挂上 filter 就成了里面 position: fixed 的窗口按钮（.acts）的定位框，
   * 按钮从窗口右上角跳到 #bar 的右上角（往左七十多像素、往下十像素），镜头收了又跳回去；桌上的茶具躲着按钮摆，也跟着挪。
   */
  const FADE_SEL = "#bar > *, #herline, #slips, #chat, #ledger, #keyrow, #capmarks, #whomarks, #prop-hazes, #side, #text-backing > .backing";
  /** @param {Element} el @param {Keyframe[]} kf */
  const paused = (el, kf) => {
    const a = el.animate(kf, { duration: KF, fill: "both", easing: "linear", id: CINE_ANIM });
    a.pause();
    a.currentTime = 0;
    return a;
  };
  /** @param {Animation | null | undefined} a @param {number} k */
  const seek = (a, k) => {
    if (a) a.currentTime = Math.min(1, Math.max(0, k)) * KF;
  };
  function dropAnims() {
    if (!anims) return;
    anims.push?.cancel();
    for (const a of [...anims.bars, ...anims.fade]) a.cancel();
    anims = null;
  }

  /** @param {{ bars: number, push: number, fade: number }} v */
  function apply(v) {
    const idle = v.bars <= 0 && v.push <= 1 && v.fade >= 1;
    if (idle) {
      if (!on) return;
      on = false;
      warm = true;
      dropAnims();
      for (const b of bars) b.style.height = "";
      wrap.style.scale = "";
      wrap.style.transformOrigin = "";
      wrap.style.willChange = "";
      card.style.removeProperty("--cine-fade");
      delete card.dataset.cine;
      return;
    }
    if (!on) {
      endRehearse?.();
      // 推近的中心：终局是棋盘正中（#wrap 里的坐标）；开局棋盘可能正从新局页的位置滑回正中，用这一栏的正中（它要停到的地方）。
      // 只在开始那一下量一次（推近以后再量就被放大了）
      const w = wrap.getBoundingClientRect();
      const r = centerWrap ? w : board.getBoundingClientRect();
      wrap.style.transformOrigin = `${(r.left - w.left + r.width / 2).toFixed(1)}px ${(r.top - w.top + r.height / 2).toFixed(1)}px`;
      card.dataset.cine = "";
      on = true;
      if (canAnimate) {
        // 黑边高度一开始定好（窗口高 × BARS），压多少靠 scaleY；四周界面一样一样各一段淡
        // 固定画面（web/stage.js）多出来的那一条（--stage-y）一直盖着：scaleY 从 out / 全高 起，和改高度时一样按 k 线性长
        const H = card.clientHeight;
        const out = parseFloat(card.ownerDocument?.documentElement?.style?.getPropertyValue?.("--stage-y") ?? "") || 0;
        const full = H * CINE.bars + out;
        const s0 = full > 0 ? out / full : 0;
        for (const b of bars) b.style.height = `${full.toFixed(2)}px`;
        // 开局这一阵 #wrap 按开始那一下（推得最近）的像素叠、跟着退开缩回去，不每帧按新的倍数把里面的字和桌面重画一遍
        // （开局显卡正忙）。终局从平常推近，照旧每帧按新的倍数画（先画好再放大会糊一点）
        if (centerWrap) wrap.style.willChange = "scale";
        anims = {
          push: paused(wrap, [{ scale: "1" }, { scale: String(1 + CINE.push) }]),
          bars: bars.map((b) => paused(b, [{ transform: "scaleY(0)", offset: 0 }, { transform: `scaleY(${s0.toFixed(5)})`, offset: BAR_ON }, { transform: "scaleY(1)", offset: 1 }])),
          fade: [],
          seen: new Set(),
        };
        for (const el of card.querySelectorAll(FADE_SEL)) {
          anims.seen.add(el);
          anims.fade.push(paused(el, [{ filter: "opacity(1)" }, { filter: `opacity(${1 - CINE.fade})` }]));
        }
      }
    }
    if (anims) {
      // 字后面那一层是跟着字摆的，压着时也可能新冒出来：补上一段
      for (const el of card.querySelectorAll("#text-backing > .backing"))
        if (!anims.seen.has(el)) {
          anims.seen.add(el);
          anims.fade.push(paused(el, [{ filter: "opacity(1)" }, { filter: `opacity(${1 - CINE.fade})` }]));
        }
      seek(anims.push, (v.push - 1) / CINE.push);
      for (const a of anims.bars) seek(a, v.bars > 0 ? BAR_ON + (1 - BAR_ON) * (v.bars / CINE.bars) : 0);
      for (const a of anims.fade) seek(a, (1 - v.fade) / CINE.fade);
      return;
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
  /** 开局这一段走到哪儿了（毫秒，按 animStep 走）。 */
  let tOpen = 0;
  let mo = "normal";
  /** @type {(() => void) | undefined} */
  let after;
  function tick() {
    // 一帧最多走一小步（web/anim-clock.js）：开局主线程卡过一下，镜头接着退，不一下跳过一截
    const w = now();
    tOpen += animStep(w - t0);
    t0 = w;
    const t = tOpen;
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
      tOpen = 0;
      apply(cineAt("open", 0, mo));
      id = raf(tick);
    },
    /**
     * 预演：推近、淡下去、黑边各放一小段看不出来的。显卡第一次把「放大着的一层」「带 filter 的一层」叠上去要现编几条管线，一条几十毫秒，
     * 开局那一下棋盘正在滑，会停住；闲着时先编好（main.js 的 warmCine）。
     * 编的时候要放大半秒：这时候人点下去、按个键，先收干净再轮到那一下（按下就收，比点击早），不和开局混在一起。
     * 回 true 是放了；onDone 收掉时叫，中途断了的看 warm() 再补。
     */
    rehearse(motion, onDone) {
      if (on || endRehearse || !canAnimate || motion === "off" || doc?.hidden) return false;
      const R = CINE_REHEARSE;
      const t = { duration: 10_000, easing: "linear" };
      /** @type {Animation[]} */
      const all = [];
      let n = 0;
      let rid = 0;
      if (motion === "normal") {
        wrap.style.willChange = "scale";
        all.push(wrap.animate([{ scale: String(1 + R.push) }, { scale: String(1 + R.push * 2) }], t));
        for (const b of bars) {
          b.style.height = "1px";
          all.push(b.animate([{ transform: `scaleY(${R.bar})` }, { transform: `scaleY(${R.bar * 2})` }], t));
        }
      }
      for (const el of card.querySelectorAll(FADE_SEL))
        if (el.getClientRects().length) all.push(el.animate([{ filter: `opacity(${1 - R.fade})` }, { filter: `opacity(${1 - R.fade / 2})` }], t));
      const end = () => {
        if (endRehearse !== end) return;
        endRehearse = null;
        caf(rid);
        for (const k of ["pointerdown", "keydown"]) doc?.removeEventListener?.(k, end, true);
        for (const a of all) a.cancel();
        for (const b of bars) b.style.height = "";
        wrap.style.willChange = "";
        if (n > R.frames) warm = true;
        onDone?.();
      };
      endRehearse = end;
      for (const k of ["pointerdown", "keydown"]) doc?.addEventListener?.(k, end, true);
      // 按画上了几帧收，不只按时间：显卡忙的时候一帧就超过 120 毫秒，没画上就等于没编
      const from = now();
      const step = () => {
        if (++n > R.frames && now() - from >= R.ms) end();
        else rid = raf(step);
      };
      rid = raf(step);
      return true;
    },
    warm: () => warm || !canAnimate,
    live: () => on,
    finish() {
      if (id) stop();
      else apply({ bars: 0, push: 1, fade: 1 });
    },
  };
}
