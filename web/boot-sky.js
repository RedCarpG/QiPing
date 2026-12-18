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
