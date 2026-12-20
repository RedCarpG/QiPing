// 入场那面墙的天色，先猜一个（偏好还没到）：系统是深色就是夜里，不然照几点（和 cine-look 的分段一样：7–16 白天、16–18 傍晚、别的夜里）。
// 挂在 <html> 的 data-boot-sky，css/base.css「入场」在 #boot 还没有 data-sky 时用它；偏好到了 main.js 再照光影、主题定（entrance.sky）。
// 普通脚本，放在 <head> 里，和 stage.js 一样最先跑，免得墙先是白天、加载完又跳成夜里。
(function () {
  let band = "night";
  try {
    const h = new Date().getHours();
    if (!matchMedia("(prefers-color-scheme: dark)").matches) band = h >= 7 && h < 16 ? "day" : h >= 16 && h < 18 ? "dusk" : "night";
  } catch {
    // 拿不到就按夜里
  }
  document.documentElement.dataset.bootSky = band;
})();

// 加载中别跳：窗里那张糊着的棋桌等两张木纹图到了再淡出来（不然先是一块平的颜色、图到了再换上纹理），
// 右边墙上的字等书法字体到了再淡出来（不然先用别的字排一遍、字体到了再换，「棋枰」两个字会变形、挪位）。
// 到了挂 <html> 的 data-boot-wood、data-boot-font（css/base.css「入场」）；等不到的 1.5 秒后照样挂上。
(function () {
  const root = document.documentElement;
  const mark = (/** @type {string} */ k) => {
    root.dataset[k] = "1";
  };
  setTimeout(() => {
    mark("bootWood");
    mark("bootFont");
  }, 1500);
  const wood = ["img/wood/elm-c.webp", "img/wood/kaya-c.webp"].map(
    (u) =>
      new Promise((ok) => {
        const im = new Image();
        im.onload = im.onerror = ok;
        im.src = u;
      }),
  );
  Promise.all(wood).then(() => mark("bootWood"));
  // 样式表排在这个脚本后面：@font-face 读进来以前 fonts.load 什么都找不到，读完（DOMContentLoaded 时还可能没读完，load 时一定读完了）再要
  const font = () =>
    document.fonts
      .load('400 1em "BG Brush"', "棋枰五子围象")
      .then((got) => {
        if (got.length) mark("bootFont");
        return got.length;
      })
      .catch(() => 0);
  const tryFont = () => {
    if (root.dataset.bootFont) return;
    font().then((n) => {
      if (!n) addEventListener("load", () => font().then(() => mark("bootFont")), { once: true });
    });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", tryFont, { once: true });
  else tryFont();
})();
