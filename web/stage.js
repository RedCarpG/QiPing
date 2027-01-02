// 固定画面（原型）：棋盘、摆件、字都排在中间一块 1600 × 900 的安全区里，窗口多大就整体等比缩放，像别的游戏那样；
// 窗口比例和 16:9 不一样时，桌面、光影、远山往多出来的边铺过去（不留空条），安全区里的东西不挪。
//
// 做法：<html> 上设 CSS zoom = min(窗口宽 / 1600, 窗口高 / 900)，#card 固定 1600 × 900 放在正中。
// zoom 以后 getBoundingClientRect、鼠标事件的 clientX/Y、innerWidth/Height 给的是窗口像素，
// 而 clientWidth、offsetWidth、样式里的 px 是缩放前的——页面里的排版两种量混着用，所以这里把前一种
// 统一换算回缩放前的 CSS 像素（效果等于浏览器自己的页面缩放），devicePixelRatio 乘上缩放，画布按实际像素画、不发糊。
//
// 关掉：地址带 ?stage=0，或 localStorage 里 qiping-stage = "0"。
// 只是普通脚本（不是模块），放在 <head> 里最先跑：后面的模块一加载就拿到换算过的量。
(function () {
  const W0 = 1600;
  const H0 = 900;
  let off = false;
  try {
    off = new URLSearchParams(location.search).get("stage") === "0" || localStorage.getItem("qiping-stage") === "0";
  } catch {
    // 拿不到 localStorage（沙盒）就照开
  }
  if (off) return;

  const root = document.documentElement;
  const real = {
    w: Object.getOwnPropertyDescriptor(window, "innerWidth") || Object.getOwnPropertyDescriptor(Window.prototype, "innerWidth"),
    h: Object.getOwnPropertyDescriptor(window, "innerHeight") || Object.getOwnPropertyDescriptor(Window.prototype, "innerHeight"),
    dpr: Object.getOwnPropertyDescriptor(window, "devicePixelRatio") || Object.getOwnPropertyDescriptor(Window.prototype, "devicePixelRatio"),
  };
  const vw = () => real.w.get.call(window);
  const vh = () => real.h.get.call(window);
  let k = 1;
  const textFit = (/** @type {number} */ z) => (z > 1 ? Math.max(0.8, z ** -0.4) : 1);
  /** 窗口大小每次变成多大（开局耗时记录的「开窗」那一行用；只留开头 12 次）。 */
  const sizes = [];
  let lastSize = "";
  const fit = () => {
    const dpr = real.dpr.get.call(window) || 1;
    const key = `${vw()}x${vh()}@${dpr}`;
    if (key !== lastSize && sizes.length < 12) sizes.push({ t: performance.now(), w: vw(), h: vh(), dpr });
    lastSize = key;
    k = Math.min(vw() / W0, vh() / H0) || 1;
    root.style.zoom = String(k);
    root.style.setProperty("--stage-x", `${Math.max(0, (vw() / k - W0) / 2)}px`);
    root.style.setProperty("--stage-y", `${Math.max(0, (vh() / k - H0) / 2)}px`);
    // 不跟着缩放的东西（网页版请人横过来的那张纸）用它倒算回原大
    root.style.setProperty("--stage-k", String(k));
    // 窗口比设计大时，棋盘照样放大，字少放大一点（base.css 的根字号乘它）：一起放大的话，2560 × 1440 全屏时正文快 30 像素，
    // 一屏放不下几行，字距也跟着散开
    root.style.setProperty("--text-fit", textFit(k).toFixed(4));
  };
  root.dataset.stage = "fixed";
  fit();
  // 先于页面里别的 resize 监听：它们读到的已经是新的缩放
  window.addEventListener("resize", fit, { capture: true });

  Object.defineProperty(window, "innerWidth", { get: () => vw() / k, configurable: true });
  Object.defineProperty(window, "innerHeight", { get: () => vh() / k, configurable: true });
  Object.defineProperty(window, "devicePixelRatio", { get: () => (real.dpr.get.call(window) || 1) * k, configurable: true });

  const unzoom = (/** @type {DOMRect} */ r) => new DOMRect(r.x / k, r.y / k, r.width / k, r.height / k);
  for (const P of [Element.prototype, Range.prototype]) {
    const box = P.getBoundingClientRect;
    P.getBoundingClientRect = function () {
      return k === 1 ? box.call(this) : unzoom(box.call(this));
    };
    const rects = P.getClientRects;
    P.getClientRects = function () {
      const l = rects.call(this);
      if (k === 1) return l;
      const out = Array.from(l, unzoom);
      return Object.assign(out, { item: (/** @type {number} */ i) => out[i] ?? null });
    };
  }
  for (const n of ["clientX", "clientY", "x", "y", "pageX", "pageY"]) {
    const d = Object.getOwnPropertyDescriptor(MouseEvent.prototype, n);
    if (!d?.get) continue;
    const get = d.get;
    Object.defineProperty(MouseEvent.prototype, n, { get() { return get.call(this) / k; }, configurable: true });
  }
  for (const n of ["elementFromPoint", "elementsFromPoint"]) {
    const f = Document.prototype[n];
    Document.prototype[n] = function (/** @type {number} */ x, /** @type {number} */ y) {
      return f.call(this, x * k, y * k);
    };
  }
  window.__qipingStage = { k: () => k, design: [W0, H0], sizes: () => sizes.slice(), textFit: () => textFit(k) };
})();
