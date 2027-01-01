// 打开时放大（设置「打开时放大」，偏好 openMax，没设过就是开）：开窗头一刻就放大，别等偏好从插件那边到。
// Cirra 先按记下的大小把窗口摆好、显示出来，页面再叫 cirra.maximize()。原来等偏好到了（入场、光照层都排好了）才叫：
// 窗口先挪位置、再变大，整页跟着重排、光照层重算一遍，看着窗口变了好几下、还卡一下。
// 偏好到之前只能看本机记的那份（localStorage 的 qiping-openmax，main.js 每次拿到、改了偏好都写）：
// 没记过照默认（开）；记的和偏好对不上，偏好到了 main.js 再改回来（openMaxOnce）。
// 普通脚本，放在 <head> 里紧跟 window.js（cirra 在这时已经有了），比 stage.js 还早。
(function () {
  const cirra = /** @type {any} */ (window).cirra;
  if (typeof cirra?.maximize !== "function" || typeof cirra.maximized !== "function") return;
  let on = true;
  try {
    on = localStorage.getItem("qiping-openmax") !== "0";
  } catch {
    // 拿不到 localStorage 就照默认
  }
  if (!on || cirra.maximized()) return;
  cirra.maximize();
  /** @type {any} */ (window).__qipingOpenMax = true;
  // 窗口真的变大以前先什么都不画（base.css 的 data-open-max）：不然先照旧尺寸画一遍入场，变大以后再画一遍，看着像窗口又变了一下。
  // 变大的那一帧就放出来；没等到（已经是那么大、放大没成）400 毫秒后照样放出来。
  const root = document.documentElement;
  const show = () => {
    removeEventListener("resize", show, true);
    delete root.dataset.openMax;
  };
  root.dataset.openMax = "wait";
  addEventListener("resize", show, true);
  setTimeout(show, 400);
})();
