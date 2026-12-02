// @ts-check
// 页面几块共用的东西：main.js 和从它拆出去的复盘（web/review/）、菜单和新局笺（web/menu/）、测试钩子（web/test-hooks.js）。
// S：几块都读写的状态（现在这种棋 kind、偏好 prefs、复盘 review、换一手 branch、菜单开着哪页……）。
//   各项在原来声明的位置赋初值（S.x = 初值），初始化顺序和以前一样。
// H：main.js 交给拆出去的几块叫的函数和对象（重画 render、发消息 send、现在那一盘 alt()……），main.js 一开头用 host() 登记；
//   拆出去的几块只在函数里叫它们（模块先于 main.js 执行，顶层叫不到）。拆出去的几块之间直接 import。

/** 几块共用的状态。 */
export const S = {};
/** main.js 交出来的函数和对象。 */
export const H = {};
/** 登记 main.js 交出来的东西（getter 照原样留着：拿的时候才读，main.js 里那个常量还没建好也不碍事）。 */
export function host(o) {
  Object.defineProperties(H, Object.getOwnPropertyDescriptors(o));
}
