// @ts-check
// 一套光照和高度（设计 docs/board-games-feel.md §10.2；从样片 feel/tactile.js 来）：三种棋、三份主题都用这一套。
//   光从左上来（和子上那一点高光同一个方向）。
//   高度 h 用「子的半径」做单位：0 = 放在盘上，1 = 抬起一个半径。拿起 1、选中（象棋）1.8、拿着走 1.5（弧顶 2）、从手里落下 3、关键一手 3.6。
//   抬得越高：子越大（1 + 0.12h，离眼睛近了）；影子往右下偏（0.5h, 0.75h）× 半径、变散（半径多 0.45h）；
//   刚离开盘面那一下影子先浓（h 到 1 时 × 2.4），再往上越抬越淡（÷ (1 + 0.55h)）。
//   落在盘上（h = 0）：影子收成贴着子底的一圈，再多一圈窄的接触影（比影子色浓 1.8 倍，这一下最「实」），抬起来接触影就没了。
//   这些数比设计 §10.2 原来的（0.35h、0.5h、0.55h、÷ (1 + 0.9h)）更明显。
//   深色主题：影子色本来就是纯黑、更浓（主题里的 --stone-shadow、--xq-shadow）；子抬起时左上多一圈极淡的亮边（--lift-rim，
//   盘面反上来的光；浅色主题是 transparent），靠「变大 + 亮边」也看得出高度。
// 场景的光（光照层，web/feel-lighting.js）：setSceneLight(fn) 给一个 (x, y) → [dx, dy] 的函数（画布坐标，影子往哪边落），
//   白天是窗光的方向（处处一样），夜里是从火光到这一点的方向（拿起的子影子也朝火外放）。没设时照上面的「右下」。
//   影子有多长照旧（LIGHT 的 0.5、0.75 合起来那么长），只是转个方向。
// 影子用径向渐变画（不用 shadowBlur）：shadowBlur 不跟着画布的缩放走，屏幕缩放不同时影子大小不同；渐变哪里都一样、也便宜。

// gain：抬起来以后影子先变浓一点（离开盘面的那一下影子是一整团，h ≥ 1 时乘 1 + gain）；core：抬起来实的那一圈往里收多少（× 半径）
export const LIGHT = Object.freeze({ dx: 0.5, dy: 0.75, grow: 0.12, spread: 0.45, fade: 0.55, gain: 1.4, core: 0.3 });

/** 几个说好的高度（× 子的半径）。 */
export const HEIGHT = Object.freeze({ rest: 0, lift: 1, carry: 1.5, arc: 2, select: 1.8, hover: 1.2, drop: 3, key: 3.6 });

/** 接触影比主题的影子色浓多少（落着的子也深一点）。 */
const CONTACT = 1.8;

const pos = (h) => (h > 0 ? h : 0);

/** 场景的光（web/feel-lighting.js 设）：(x, y) → 影子落的方向；null = 照老样子往右下。 */
let sceneLight = null;

/** 设场景的光（null 撤掉）。 @param {((x: number, y: number) => [number, number] | null) | null} fn */
export function setSceneLight(fn) {
  sceneLight = typeof fn === "function" ? fn : null;
}

/** (x, y) 这一点影子往哪边落（单位向量）；没有场景的光时回 null。 */
export function shadowDirAt(x, y) {
  const d = sceneLight?.(x, y);
  if (!d) return null;
  const l = Math.hypot(d[0], d[1]);
  return l > 1e-6 ? [d[0] / l, d[1] / l] : null;
}

/** 影子一共偏多长（× 半径 × 高度）：老的往右下 (0.5, 0.75) 那么长。 */
const REACH = Math.hypot(LIGHT.dx, LIGHT.dy);

/** 抬高 h 时子放大多少。 */
export const liftScale = (h) => 1 + LIGHT.grow * pos(h);

/**
 * 影子的样子（给画和测试用）：相对子中心的偏移、外半径、里面实的那一圈、整体浓淡、接触影有多少。
 * soft：落着时影子边上多软（× 半径；三种棋各自照以前的样子给），drop：落着时影子往下偏多少（× 半径）。
 * @param {number} r 子的半径（没放大的）
 * @param {number} h
 */
/** @param {number} r @param {number} h @param {{ soft?: number, drop?: number, dir?: number[] | null }} [o] */
export function shadowOf(r, h, { soft = 0.3, drop = 0.08, dir = null } = {}) {
  const k = pos(h);
  const R = r * (1 + soft + LIGHT.spread * k);
  // dir（单位向量）：场景的光定的方向，落着时那一点 drop 也顺着它
  const off = dir ? (drop + REACH * k) * r : 0;
  return {
    dx: dir ? dir[0] * off : LIGHT.dx * k * r,
    dy: dir ? dir[1] * off : (drop + LIGHT.dy * k) * r,
    R,
    // 实的那一圈：落着时到子边上里一点，抬起来以后往里收（影子越来越像一团雾）
    inner: Math.max(0.12 * R, r * (1 - soft * 0.9) - r * LIGHT.core * Math.min(1, k)),
    alpha: (1 + LIGHT.gain * Math.min(1, k)) / (1 + LIGHT.fade * k),
    contact: Math.max(0, 1 - k * 4),
  };
}

/** 把一个颜色的不透明度改成 0（渐变的另一头用；rgb(… / a)、rgba()、#rrggbb 都认，认不出就 transparent）。 */
export function clearOf(color) {
  const c = String(color).trim();
  let m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(c);
  if (m) return `rgb(${m[1]} ${m[2]} ${m[3]} / 0)`;
  m = /^#([0-9a-f]{6})$/i.exec(c);
  if (m) return `rgb(${parseInt(m[1].slice(0, 2), 16)} ${parseInt(m[1].slice(2, 4), 16)} ${parseInt(m[1].slice(4, 6), 16)} / 0)`;
  return "transparent";
}

/**
 * 画一颗子（半径 r，没放大的）在高度 h 的影子。color 是主题的影子色（带不透明度）。
 * alpha：整颗子的不透明度（虚影、悬停）；contact：接触影的浓度倍数（0 不画）。
 * @param {CanvasRenderingContext2D} g
 */
export function drawShadow(g, x, y, r, h, color, { alpha = 1, soft = 0.3, drop = 0.08, contact = 1 } = {}) {
  if (!color || color === "transparent" || alpha <= 0) return;
  const dir = shadowDirAt(x, y);
  const s = shadowOf(r, h, { soft, drop, dir });
  const sx = x + s.dx;
  const sy = y + s.dy;
  const clear = clearOf(color);
  // 比主题色还浓（gain）时改颜色的不透明度（globalAlpha 不能大于 1）
  const ink = s.alpha > 1 ? mid(color, s.alpha) : color;
  g.save();
  g.globalAlpha = alpha * Math.min(1, s.alpha);
  const gr = g.createRadialGradient(sx, sy, 0, sx, sy, s.R);
  const k = s.inner / s.R;
  gr.addColorStop(0, ink);
  gr.addColorStop(k, ink);
  // 中间那一段按高斯的样子放一个半浓的点：边上更软、不像一圈硬边
  gr.addColorStop(k + (1 - k) * 0.45, mid(ink, 0.42));
  gr.addColorStop(1, clear);
  g.fillStyle = gr;
  g.beginPath();
  g.arc(sx, sy, s.R, 0, Math.PI * 2);
  g.fill();
  // 接触影：子底下贴着盘面很窄的一圈，偏右下一点（光从左上来；有场景的光时顺着它）
  if (contact > 0 && s.contact > 0) {
    const cx = x + (dir ? dir[0] * 0.117 : 0.06) * r;
    const cy = y + (dir ? dir[1] * 0.117 : 0.1) * r;
    const cg = g.createRadialGradient(cx, cy, r * 0.84, cx, cy, r * 1.16);
    cg.addColorStop(0, mid(color, CONTACT));
    cg.addColorStop(1, clear);
    g.globalAlpha = alpha * s.contact * Math.min(1, contact);
    g.fillStyle = cg;
    g.beginPath();
    g.arc(cx, cy, r * 1.16, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
}

/** 深色主题子抬起时左上那一圈极淡的亮边（盘面反上来的光）；color 是 --lift-rim（浅色主题 transparent，不画）。r 是放大后的半径。 */
export function drawRim(g, x, y, r, h, color, alpha = 1) {
  if (!color || color === "transparent" || h <= 0.05) return;
  g.save();
  g.globalAlpha = alpha * Math.min(1, h);
  g.strokeStyle = color;
  g.lineWidth = Math.max(1, r * 0.06);
  g.beginPath();
  g.arc(x, y, r * 1.02, Math.PI * 0.95, Math.PI * 1.75);
  g.stroke();
  g.restore();
}

/** 颜色的不透明度乘 k（渐变中段用）；认不出就原样。 */
function mid(color, k) {
  const c = String(color).trim();
  const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i.exec(c);
  if (m) {
    const a = m[4] === undefined ? 1 : m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return `rgb(${m[1]} ${m[2]} ${m[3]} / ${(a * k).toFixed(3)})`;
  }
  const hx = /^#([0-9a-f]{6})$/i.exec(c);
  if (hx) return `rgb(${parseInt(hx[1].slice(0, 2), 16)} ${parseInt(hx[1].slice(2, 4), 16)} ${parseInt(hx[1].slice(4, 6), 16)} / ${k})`;
  return color;
}

/**
 * 斜着：圆面沿 tilt 的方向压扁一点（像两指夹着、或落定前左右摇），绕 (x, y) 变换 g；调用的人自己 save / restore。
 * |tilt| 到 0.5 为止，压扁 32% × |tilt|。
 */
export function tiltAt(g, x, y, tilt) {
  if (!tilt || (!tilt[0] && !tilt[1])) return;
  const a = Math.atan2(tilt[1], tilt[0]);
  const m = Math.min(0.5, Math.hypot(tilt[0], tilt[1]));
  g.translate(x, y);
  g.rotate(a);
  g.scale(1 - 0.32 * m, 1);
  g.rotate(-a);
  g.translate(-x, -y);
}

/** 拍到盘面那一下接触影一下变深：子底下再垫一层落着的影子，浓度 press（0 … 1）。r 是没放大的半径。 */
export function drawPress(g, x, y, r, color, press, rest = {}) {
  if (!(press > 0)) return;
  drawShadow(g, x, y, r * 1.02, 0, color, { ...rest, alpha: Math.min(1, press) });
}
