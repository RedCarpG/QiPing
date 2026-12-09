// @ts-check
// 桌上的摆件。
//   五子棋、围棋：一黑一白两只枣木棋罐，罐里满满的子；象棋：一只扁木棋盒，吃掉的子落进去（两方的都在里面）。
//   放在棋盘旁边的桌面上：宽窗口在棋盘左边那一条（窄了就从画面边上半露进来；侧边栏收起时整只都在），
//   窄窗口在棋盘下面两角（中间是纸签）。
// 怎么画：
//   - 光照层开着（gl）：web/feel-lighting.js 合成底色、高度、材质三张图时用 litPainter 画，和桌子、棋盘、子一起算光和影子。
//   - 光照层没开（2d / 关）：main.js 在 #props（#wrap 底下一张画布）上叫 paintProps2d，自己画一道软影子。
// 坐标：摆件的位置是 #wrap 里的 CSS 像素（propsFor 算），光照画布、#props 比 #wrap 四边多出一截（feel-lighting.js 的 edgesOf），画的时候各自挪。

import { paintStoneAlbedo, reliefStone, reliefPiece } from "./feel-lighting.js";
import { rand } from "./feel-material.js";
import { woodBowlAlbedo, woodBowlRelief, woodBoxAlbedo, woodBoxRelief } from "./feel-wood.js";
import { incenseAlbedo, incenseRelief, incenseShade2d, incenseSpot } from "./incense.js";

/** 枣木的颜色（罐身、盒子）：外沿深、中间亮一点。 */
const WOOD = { hi: "#b07a4a", mid: "#8a5530", lo: "#4d2c14", grain: "rgba(40,20,6,0.2)", mouth: "#24160c" };
/** 子的颜色（光照层的底色只要平的颜色）。 */
const STONE = { black: "#1a1715", white: "#e9e4d8" };
/** 象棋子：木色的面、红黑两色的字。 */
const PIECE = { face: "#e8d2a6", rim: "#b48a52", red: "#a8321c", black: "#2a221a" };
const FONT = `"Noto Serif SC", "Source Han Serif SC", "Songti SC", "SimSun", serif`;

/**
 * 摆件放哪（#wrap 里的 CSS 像素）。kind：gomoku / go / xiangqi；board：棋盘（连木框）在 #wrap 里的位置；
 * slips：纸签那一块（现在不看它：窄窗口的盒子、罐子都固定从窗口边露进来一截）；caps：象棋被吃的子（[{ face, red, dark }]）。没地方放（桌子太窄、棋盘藏着）回空。
 * incense：限时的局在下（宽、中窗口棋盘右边加一只香盒，web/incense.js；放不下就不加）。
 */
const INCENSE_SEED = /** @type {Record<string, number>} */ ({ gomoku: 3, go: 7, xiangqi: 11 });
export function propsFor(o) {
  const list = basicProps(o);
  if (!o.incense || o.narrow || !list.length) return list;
  const q = incenseSpot({ W: o.W, H: o.H, board: o.board, bottom: rightPropTop(o.kind, o.board.s, o.H) });
  // 每种棋一炷样子略不同的香（seed）：同一局里不变
  return q ? [...list, { ...q, seed: INCENSE_SEED[o.kind] ?? 1 }] : list;
}
function basicProps({ kind, narrow, W, H, board, slips = null, caps = [], you = 1, topClear = TOP_CLEAR }) {
  if (!board || !(board.s > 0) || !(W > 0) || !(H > 0)) return [];
  const { x: bx, y: by, s } = board;
  const left = bx;
  const below = H - (by + s);
  const right = W - (bx + s);
  //宽、中窗口你的那只在窗口右下角，她的在左上角
  // （最左边那一列「枰、五 围 象、玩法签」下面，topClear）。左边放得下整只就挨着棋盘放，放不下从画面边上露进来一截；右边同理（最少露出 0.45 只）
  const leftX = (half) => leftCenter(left, half);
  const rightX = (half) => (right >= 2 * half + 24 ? Math.min(W - right / 2, bx + s + half + 30) : Math.min(W + half * 0.45, Math.max(W - (right - half - 6), W - half * 0.55)));
  const topY = Math.max(by, topClear);
  const her = you === 1 ? 2 : 1;
  if (kind === "gomoku" || kind === "go") {
    if (narrow) {
      // 窄窗口：棋盘下面两角，各露出大半只（中间是纸签），你的在右
      if (below < 40) return [];
      const r = Math.round(Math.min(46, Math.max(30, below * 0.42)));
      const y = by + s + below / 2 + 2;
      return [
        { type: "bowl", color: her, x: -r * 0.12, y, r },
        { type: "bowl", color: you, x: W + r * 0.12, y, r },
      ];
    }
    const r = cornerSize(kind, s).r;
    return [
      { type: "bowl", color: her, x: leftX(r), y: topY + r, r },
      { type: "bowl", color: you, x: rightX(r), y: H - r - CORNER_PAD, r },
    ];
  }
  if (kind === "xiangqi") {
    // 你那只装你吃的（她的子），她那只装她吃的（你的子）
    const mine = caps.filter((q) => (q.by ?? "you") === "you").slice(0, 16);
    const hers = caps.filter((q) => q.by === "her").slice(0, 16);
    if (narrow) {
      if (below < 44) return [];
      // 窄窗口：棋盘下面两角各一只横放的扁盒（中间是纸签），你的在右；各从窗口边露进来 BOX_SHOW。
      // 位置不看纸签（以前让着纸签，下棋时「悔棋 · 认负 · 求和」和复盘时「上一手 · 下一手 · 再来一局」宽窄不一样，一进复盘盒子就挪一下）；
      // 纸签宽了压在盒子上面，和五子棋、围棋的罐子一样
      const h = Math.round(Math.min(64, below * 0.62));
      const w = Math.round(h * 1.7);
      const y = by + s + below / 2 + 2;
      const show = w * BOX_SHOW;
      return [
        { type: "box", who: "her", x: show - w / 2, y, w, h, pieces: hers },
        { type: "box", who: "you", x: W - show + w / 2, y, w, h, pieces: mine },
      ];
    }
    const { w, h } = cornerSize(kind, s);
    return [
      { type: "box", who: "her", x: leftX(w / 2), y: topY + h / 2, w, h, pieces: hers },
      { type: "box", who: "you", x: rightX(w / 2), y: H - h / 2 - CORNER_PAD, w, h, pieces: mine },
    ];
  }
  return [];
}

/** 窄窗口象棋的扁盒从窗口边露进来多少（× 盒宽）。 */
const BOX_SHOW = 0.55;
/** 左上「枰」占多高：她那只默认从这下面放（宽、中窗口 main.js 按最左边那一列的下沿给 topClear）。窗口右下角那只离底多远。 */
export const TOP_CLEAR = 56;
const CORNER_PAD = 12;
/** 宽、中窗口一只罐的半径 / 一只盒的宽高（按棋盘边长）。 */
function cornerSize(kind, s) {
  if (kind === "xiangqi") {
    const w = Math.round(Math.min(150, Math.max(70, s * 0.19)));
    return { w, h: Math.round(w * 1.5), r: 0 };
  }
  return { w: 0, h: 0, r: Math.round(Math.min(72, Math.max(40, s * 0.1))) };
}

/** 左边那只摆件的正中（x）：左边放得下整只就挨着棋盘放，放不下从画面边上露进来一截。left：棋盘左沿；half：半宽。 */
const leftCenter = (/** @type {number} */ left, /** @type {number} */ half) => (left >= 2 * half + 24 ? Math.max(left / 2, left - half - 30) : Math.min(left - half - 6, half * 0.55));

/** 宽、中窗口她那只摆件左右占到哪（#wrap 里的 x；bx 是棋盘左沿）：main.js 看它压不压最左边那一列，压才放到那一列底下。 */
export function leftPropSpan(kind, s, bx) {
  const c = cornerSize(kind, s);
  const half = kind === "xiangqi" ? c.w / 2 : c.r;
  if (!half) return null;
  const x = leftCenter(bx, half);
  return [x - half, x + half];
}

/** 宽、中窗口窗口右下角那只摆件的上沿（#wrap 里的 y；）：她竖写的那一句在同一边，停在它上面。没有摆件回 H。 */
export function rightPropTop(kind, s, H) {
  if (kind === "gomoku" || kind === "go") return H - 2 * cornerSize(kind, s).r - CORNER_PAD;
  if (kind === "xiangqi") return H - cornerSize(kind, s).h - CORNER_PAD;
  return H;
}

/** 宽、中窗口左上角她那只摆件的下沿（#wrap 里的 y；by 是棋盘上沿）：她竖写的那一句在同一边，从它底下起。 */
export function leftPropBottom(kind, s, by, topClear = TOP_CLEAR) {
  const top = Math.max(by, topClear);
  if (kind === "gomoku" || kind === "go") return top + 2 * cornerSize(kind, s).r;
  if (kind === "xiangqi") return top + cornerSize(kind, s).h;
  return top;
}

/** 摆件的 key：变了光照层才重新合成。 */
export function propsKey(list) {
  return list.map((p) => (p.type === "incense" ? `i:${Math.round(p.x)},${Math.round(p.y)},${p.w}x${p.h}:${p.seed ?? 1}` : p.type === "bowl" ? `b${p.color}:${Math.round(p.x)},${Math.round(p.y)},${p.r}` : `x:${Math.round(p.x)},${Math.round(p.y)},${p.w}x${p.h}:${p.pieces.map((q) => `${q.face}${q.red ? "r" : "b"}${q.dark ? "d" : ""}`).join("")}`)).join("|");
}

/** 罐里、盒里子摆在哪（同一只每次一样）。 */
function bowlStones(p) {
  const R = rand(p.color === 1 ? 31 : 57);
  const ri = p.r * 0.74;
  const sr = p.r * 0.17;
  const pts = [];
  for (let k = 0; k < 700 && pts.length < 44; k++) {
    const a = R() * Math.PI * 2;
    const d = Math.sqrt(R()) * (ri - sr * 0.15);
    const x = p.x + Math.cos(a) * d;
    const y = p.y + Math.sin(a) * d;
    if (pts.every(([px, py]) => Math.hypot(px - x, py - y) > sr * 1.5)) pts.push([x, y]);
  }
  return { ri, sr, pts: pts.sort((u, v) => u[1] - v[1]) };
}
/** 盒子里每颗子在哪（#wrap 里的 CSS 像素，吃子那一下桌上那一颗从淡到实落进这里）。 */
export function boxSlots(p) {
  return p?.type === "box" ? boxPieces(p).at : [];
}
function boxPieces(p) {
  const pad = Math.max(6, p.w * 0.1);
  const iw = p.w - 2 * pad;
  const ih = p.h - 2 * pad;
  const n = p.pieces.length;
  if (!n) return { pad, pr: 0, at: [] };
  // 子的半径：盒子里横竖排得下（落进去是散的：每颗挪一点、可以叠一点）
  let pr = Math.min(iw, ih) * 0.24;
  const fits = (r) => Math.floor(iw / (1.75 * r)) * Math.floor(ih / (1.75 * r)) >= n;
  while (pr > 5 && !fits(pr)) pr *= 0.92;
  const cols = Math.max(1, Math.floor(iw / (1.75 * pr)));
  const R = rand(97);
  const at = p.pieces.map((q, i) => {
    const c = i % cols;
    const r = Math.floor(i / cols);
    const cx = p.x - p.w / 2 + pad + pr * 0.95 + c * ((iw - 1.9 * pr) / Math.max(1, cols - 1 || 1)) + (R() - 0.5) * pr * 0.35;
    const cy = p.y - p.h / 2 + pad + pr * 0.95 + r * pr * 1.75 + (R() - 0.5) * pr * 0.3;
    return { ...q, x: cols === 1 ? p.x : cx, y: cy, r: pr };
  });
  return { pad, pr, at };
}

/** 一只罐的底色（罐身木纹、罐口、罐里的子）。 */
function bowlAlbedo(g, p, c) {
  const { x, y, r } = p;
  // 木纹贴图读好了用枣木的纹（web/feel-wood.js），没读好照下面的渐变 + 几圈线
  if (woodBowlAlbedo(g, x, y, r, p.color)) {
    bowlInside(g, p, c);
    return;
  }
  const wood = g.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.1, x, y, r);
  wood.addColorStop(0, WOOD.hi);
  wood.addColorStop(0.6, WOOD.mid);
  wood.addColorStop(1, WOOD.lo);
  g.fillStyle = wood;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
  const R = rand(p.color * 13 + 5);
  g.strokeStyle = WOOD.grain;
  for (let k = 0; k < 6; k++) {
    g.lineWidth = 0.7 + R();
    g.beginPath();
    g.ellipse(x + (R() - 0.5) * 3, y + (R() - 0.5) * 3, r * (0.8 + k * 0.035), r * (0.78 + k * 0.035), R(), 0, Math.PI * 2);
    g.stroke();
  }
  bowlInside(g, p, c);
}
/** 罐口和罐里的子。 */
function bowlInside(g, p, c) {
  const { x, y } = p;
  const { ri, sr, pts } = bowlStones(p);
  g.fillStyle = WOOD.mouth;
  g.beginPath();
  g.arc(x, y, ri, 0, Math.PI * 2);
  g.fill();
  g.save();
  g.beginPath();
  g.arc(x, y, ri, 0, Math.PI * 2);
  g.clip();
  pts.forEach(([sx, sy], i) => paintStoneAlbedo(g, sx, sy, sr, p.color, c, 400 + i));
  g.restore();
}
function boxAlbedo(g, p) {
  const { x, y, w, h } = p;
  const x0 = x - w / 2;
  const y0 = y - h / 2;
  const { pad, at } = boxPieces(p);
  if (woodBoxAlbedo(g, x0, y0, w, h, pad * 0.6, Math.min(w, h) * 0.08)) {
    for (const q of at) pieceAlbedo(g, q);
    return;
  }
  const wood = g.createLinearGradient(x0, y0, x0 + w, y0 + h);
  wood.addColorStop(0, WOOD.hi);
  wood.addColorStop(1, WOOD.mid);
  g.fillStyle = wood;
  roundRect(g, x0, y0, w, h, Math.min(w, h) * 0.08);
  g.fill();
  g.fillStyle = "#6e4426";
  roundRect(g, x0 + pad * 0.6, y0 + pad * 0.6, w - pad * 1.2, h - pad * 1.2, Math.min(w, h) * 0.05);
  g.fill();
  const R = rand(71);
  g.strokeStyle = WOOD.grain;
  g.lineWidth = 0.8;
  for (let k = 0; k < 9; k++) {
    const yy = y0 + pad * 0.6 + R() * (h - pad * 1.2);
    g.beginPath();
    g.moveTo(x0 + pad * 0.6, yy);
    g.bezierCurveTo(x0 + w * 0.3, yy + (R() - 0.5) * 6, x0 + w * 0.7, yy + (R() - 0.5) * 6, x0 + w - pad * 0.6, yy);
    g.stroke();
  }
  for (const q of at) pieceAlbedo(g, q);
}
function pieceAlbedo(g, q) {
  g.fillStyle = PIECE.face;
  g.beginPath();
  g.arc(q.x, q.y, q.r, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = PIECE.rim;
  g.lineWidth = Math.max(0.8, q.r * 0.07);
  g.beginPath();
  g.arc(q.x, q.y, q.r * 0.8, 0, Math.PI * 2);
  g.stroke();
  if (q.dark) return;
  g.fillStyle = q.red ? PIECE.red : PIECE.black;
  g.font = `700 ${Math.max(7, Math.round(q.r * 1.12))}px ${FONT}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(q.face, q.x, q.y + q.r * 0.05);
}
function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/**
 * 光照层合成时用（web/feel-lighting.js compose，lighting.setProps 交进去）：albedo 画底色，relief 画高度和材质；
 * 坐标都已经挪到 #wrap 的原点（CSS 像素）。c 是子的颜色（{ black, white }）。
 */
export function litPainter(c = STONE) {
  return {
    albedo(a, list) {
      for (const p of list) {
        if (p.type === "bowl") bowlAlbedo(a, p, c);
        else if (p.type === "box") boxAlbedo(a, p);
        else if (p.type === "incense") incenseAlbedo(a, p);
      }
    },
    relief(hg, mg, e, list) {
      for (const p of list) {
        if (p.type === "bowl") bowlRelief(hg, mg, e, p);
        else if (p.type === "box") boxRelief(hg, mg, e, p);
        else if (p.type === "incense") incenseRelief(hg, mg, e, p);
      }
    },
  };
}
/**
 * 一只罐单独打光（光照层的 litSprite 用；web/bowl-swap.js 换位时罐离开桌面那一下画它）：同一只罐、同样的子，画在 (x, y) 半径 r。
 * 要给 litSprite 的 at（棋盘坐标）由叫的人补上。
 */
export function bowlSprite(/** @type {{ color: number, r: number }} */ p) {
  return {
    key: `bowl|${p.color}|${Math.round(p.r)}`,
    r: p.r,
    albedo: (/** @type {CanvasRenderingContext2D} */ g, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ r) => bowlAlbedo(g, { ...p, type: "bowl", x, y, r }, STONE),
    relief: (/** @type {any} */ hg, /** @type {any} */ mg, /** @type {any} */ e, /** @type {number} */ _top, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ r) => bowlRelief(hg, mg, e, { ...p, type: "bowl", x, y, r }),
  };
}
/** 罐的高度：罐身是个圆鼓（口沿最高），罐口往下凹，子堆在里面。 */
function bowlRelief(hg, mg, e, p) {
  const { x, y, r } = p;
  const rim = r * 0.42;
  const gr = hg.createRadialGradient(x, y, 0, x, y, r);
  gr.addColorStop(0, e.hv(rim * 0.62));
  gr.addColorStop(0.7, e.hv(rim * 0.7));
  gr.addColorStop(0.76, e.hv(rim));
  gr.addColorStop(0.86, e.hv(rim * 0.92));
  gr.addColorStop(1, e.hv(rim * 0.25));
  hg.fillStyle = gr;
  hg.beginPath();
  hg.arc(x, y, r, 0, Math.PI * 2);
  hg.fill();
  mg.fillStyle = e.mv(0.4, 0);
  mg.beginPath();
  mg.arc(x, y, r, 0, Math.PI * 2);
  mg.fill();
  woodBowlRelief(hg, mg, e, x, y, r, p.color);
  const { ri, sr, pts } = bowlStones(p);
  for (const g of [hg, mg]) {
    g.save();
    g.beginPath();
    g.arc(x, y, ri, 0, Math.PI * 2);
    g.clip();
  }
  for (const [sx, sy] of pts) reliefStone(hg, mg, e, rim * 0.48, sx, sy, sr, p.color);
  hg.restore();
  mg.restore();
}
/** 盒子的高度：四边一圈木框，里面是浅浅的底，子平躺在里面。 */
function boxRelief(hg, mg, e, p) {
  const x0 = p.x - p.w / 2;
  const y0 = p.y - p.h / 2;
  const wall = Math.max(5, p.w * 0.07);
  const { pad, at } = boxPieces(p);
  hg.fillStyle = e.hv(wall);
  roundRect(hg, x0, y0, p.w, p.h, Math.min(p.w, p.h) * 0.08);
  hg.fill();
  hg.fillStyle = e.hv(1.5);
  roundRect(hg, x0 + pad * 0.6, y0 + pad * 0.6, p.w - pad * 1.2, p.h - pad * 1.2, Math.min(p.w, p.h) * 0.05);
  hg.fill();
  mg.fillStyle = e.mv(0.3, 0);
  roundRect(mg, x0, y0, p.w, p.h, 4);
  mg.fill();
  woodBoxRelief(hg, mg, e, x0, y0, p.w, p.h, pad * 0.6, Math.min(p.w, p.h) * 0.08);
  for (const q of at) reliefPiece(hg, mg, e, 1.5, q.x, q.y, q.r, q.dark ? null : q.face, `700 ${Math.max(7, Math.round(q.r * 1.12))}px ${FONT}`);
}

/** 光照层没开时：在 #props 上画（只有底色 + 一道软影子 + 一点上沿的亮），dark 是深色主题。 */
export function paintProps2d(g, list, { dark = false, light = [-0.5, -0.7] } = {}) {
  for (const p of list) {
    const sx = -light[0] * 6;
    const sy = -light[1] * 6;
    g.save();
    g.filter = "blur(7px)";
    g.fillStyle = dark ? "rgba(0,0,0,0.55)" : "rgba(40,24,10,0.35)";
    g.beginPath();
    if (p.type === "bowl") g.arc(p.x + sx, p.y + sy, p.r, 0, Math.PI * 2);
    else roundRect(g, p.x - p.w / 2 + sx, p.y - p.h / 2 + sy, p.w, p.h, p.type === "incense" ? Math.min(p.w, p.h) * 0.16 : 6);
    g.fill();
    g.restore();
    if (p.type === "bowl") {
      bowlAlbedo(g, p, STONE);
      // 罐口内沿一圈暗影、口沿一道亮
      const { ri } = bowlStones(p);
      const lip = g.createRadialGradient(p.x, p.y, ri * 0.7, p.x, p.y, ri);
      lip.addColorStop(0, "rgba(0,0,0,0)");
      lip.addColorStop(1, "rgba(0,0,0,0.45)");
      g.fillStyle = lip;
      g.beginPath();
      g.arc(p.x, p.y, ri, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = "rgba(255,225,185,0.35)";
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(p.x, p.y, ri + 1, Math.PI * 0.9, Math.PI * 1.7);
      g.stroke();
    } else if (p.type === "incense") {
      incenseAlbedo(g, p, dark ? "dark" : "light");
      incenseShade2d(g, p, dark);
    }
    else boxAlbedo(g, p);
  }
}
