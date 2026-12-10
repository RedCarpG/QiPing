// @ts-check
// 游历地图的「舆图」画法：算每一格摆在纸上哪儿、画远山和路。不碰 DOM，只回数和 SVG 字符串；
// 格子（印）、小人、键盘、读屏在 web/journey/ui.js 的 renderMap。地图的结构（几层、哪格连哪格）还是 map.js 生成的，这里只管怎么画。
//
// 纸上从下往上：开局在最下面，关主在顶上那座最高的山尖上（一枚大朱框印）。同一层的格子不排成一行：左右、上下错开一点，
// 每层整体往左或往右偏一点，连起来像一条绕着走的山路。错开多少由地图本身定（同一张地图每次画得一样，换一趟换个样子）。
// 远山三层淡墨，山形是 web/ink.js 的那一套（中点位移 + 墨边滤镜）；走过的路是一笔粗细有变化的墨（填出来的形，不是等宽的线），
// 能去的路一道淡墨细线，别的路淡墨点线。颜色都是 currentColor，外面 .jr-sheet 照主题给（style.css）。

import { f1, path as hillPath, ridge, rng, strokes } from "../ink.js";

/** 路边小印上的一个字（关主那格写关主的名字）。 */
export const SEAL = { start: "始", puzzle: "题", game: "局", defend: "守", elite: "精", tea: "茶", stall: "摊", odd: "遇" };

/** 一张地图的「样子种子」：同一张地图画出来一样，不同的地图山和路的弯法不一样。 */
export function sheetSeed(map) {
  let h = 2166136261;
  for (const layer of map.layers)
    for (const n of layer) for (const c of `${n.id}${n.type}${n.next.join("")}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return (h % 2147483646) + 1;
}

/** 关主那枚大印有多高（rem）：名字一个字一行。 */
export const bossSealRem = (name) => Math.max(2, [...(name || "主")].length) * 1.8 + 0.7;

/**
 * 量好的尺寸：rem 是根字号（px）。回这张图至少要多高、最舒服多高（px）；放不下就按至少的高，外面在里面滚。
 */
export function sheetHeights(rem, bossName) {
  const boss = bossSealRem(bossName) * rem;
  // 顶上留白 + 关主印 + 关主到第 5 层 + 开局下面（印的一半 + 一行小字）
  const fixed = 0.6 * rem + boss + 3.1 * rem + 2.9 * rem;
  return { min: fixed + 4 * 4.5 * rem, best: fixed + 4 * 6.4 * rem, max: fixed + 4 * 8 * rem };
}

/**
 * 摆格子：回 { w, h, pos: { [id]: { x, y, rot } } }（x、y 是印的中心，px；rot 是印歪几度）。
 * w、h：纸的宽高（px）；rem：根字号；bossName：关主的名字（大印有多高）。
 */
export function layoutSheet(map, { w, h, rem, bossName }) {
  const rnd = rng(sheetSeed(map));
  const L = map.layers.length;
  const boss = bossSealRem(bossName) * rem;
  const yBoss = 0.6 * rem + boss / 2;
  const yStart = h - 2.9 * rem;
  // 第 5 层（关主下面那层）
  const yTop = yBoss + boss / 2 + 3.1 * rem;
  const gap = (yStart - yTop) / Math.max(1, L - 2);
  // 印和下面一行小字不出纸
  const edge = 2.2 * rem;
  const clampX = (x) => Math.min(w - edge, Math.max(edge, x));
  const COLS = { 1: [0.5], 2: [0.32, 0.68], 3: [0.19, 0.5, 0.81] };
  const phase = rnd() * Math.PI * 2;
  const pos = {};
  map.layers.forEach((layer, l) => {
    const cols = COLS[layer.length] ?? layer.map((_, k) => (k + 0.5) / layer.length);
    // 每一层整体往一边偏（山路绕着走），越往上偏得越少（收向山尖）
    const sway = l === L - 1 ? 0 : Math.sin(l * 1.35 + phase) * w * 0.06 * (1 - l / L);
    layer.forEach((n, k) => {
      const end = l === 0 || l === L - 1;
      const jx = end ? (rnd() - 0.5) * w * 0.06 : (rnd() - 0.5) * w * 0.08;
      // 上下错开不超过两层之间的空（一格连小字高约 4rem），所以上下两层怎么错开都不压着
      const jy = end ? 0 : (rnd() - 0.5) * 2 * Math.min(gap * 0.11, Math.max(0, (gap - 4.2 * rem) / 2));
      const y = l === L - 1 ? yBoss : l === 0 ? yStart : yStart - l * gap + jy;
      pos[n.id] = { x: f1(clampX(cols[k] * w + sway + jx)), y: f1(y), rot: f1((rnd() - 0.5) * 8) };
    });
  });
  return { w, h, pos, gap };
}

/** 从下面的 a 往上到 b 的路拐进 b 的哪一边（-1 左、1 右）：a 在哪边就从哪边进；差不多在一条竖线上时从靠纸中间那边进。 */
export function entrySide(a, b, w, rem) {
  if (Math.abs(a.x - b.x) > 0.65 * rem) return Math.sign(a.x - b.x);
  return b.x > w / 2 ? -1 : 1;
}

/**
 * 两印之间一段路的骨架（二次曲线 [p0, c, p1]）：从下面那格的印顶上出发，往上走、拐进上面那格印的侧边（像山路的之字弯），
 * 所以路不压印下面那行小字，两格叠在一条竖线上也有一段路。boxB：上面那格的半宽、进去的那个高（印的中心往下多少）。
 * 回 null：太短画不出。
 */
function bone(a, b, upA, boxB, side, pad) {
  // 同一格往上几条路，出发点按去的方向左右分开一点
  const lean = Math.max(-0.6, Math.min(0.6, (b.x - a.x) / (8 * pad)));
  const p0 = [a.x + lean * pad * 2, a.y - upA - pad];
  const p1 = [b.x + side * (boxB.w + pad), b.y + boxB.dy];
  if (p0[1] - p1[1] < pad * 2 && Math.abs(p0[0] - p1[0]) < pad * 6) return null;
  // 出发点已经在进去那一边的外面：先往上、再横着拐进去；还在印底下（两格差不多叠着）：先往外绕开那行小字和印，再拐回来
  const outside = side * (p0[0] - b.x) >= boxB.w + pad;
  const c = outside ? [p0[0], p1[1]] : [b.x + side * (boxB.w + pad * 9), p0[1] * 0.35 + p1[1] * 0.65];
  return [p0, c, p1];
}

const qAt = ([p0, c, p1], t) => {
  const u = 1 - t;
  return [u * u * p0[0] + 2 * u * t * c[0] + t * t * p1[0], u * u * p0[1] + 2 * u * t * c[1] + t * t * p1[1]];
};

/** 一笔墨：沿骨架两边各让出半个笔宽，填成一个形。起笔按下去粗、中间有起伏、收笔提起来细。 */
export function brushStroke(b, width, rnd) {
  const N = 22;
  const wob = rnd() * 6;
  const left = [];
  const right = [];
  for (let k = 0; k <= N; k++) {
    const t = k / N;
    const [x, y] = qAt(b, t);
    const [x2, y2] = qAt(b, Math.min(1, t + 0.01));
    const [x0, y0] = qAt(b, Math.max(0, t - 0.01));
    const tx = x2 - x0;
    const ty = y2 - y0;
    const tl = Math.hypot(tx, ty) || 1;
    const press = Math.min(1, t / 0.08 + 0.35) * Math.min(1, (1 - t) / 0.25 + 0.4);
    const half = (width / 2) * press * (1.12 - 0.35 * t + 0.16 * Math.sin(t * 9 + wob));
    left.push([x - (ty / tl) * half, y + (tx / tl) * half]);
    right.push([x + (ty / tl) * half, y - (tx / tl) * half]);
  }
  const pts = [...left, ...right.reverse()];
  return `M${pts.map(([x, y]) => `${f1(x)} ${f1(y)}`).join("L")}Z`;
}

/**
 * 整张纸（SVG 字符串，aria-hidden）：远山三层 + 路。walked：走过的路 [[从, 到]]；open：现在能去的路 [[从, 到]]。
 */
export function sheetSvg(map, lay, { rem, walked = [], open = [], bossName = "" }) {
  const { w, h, pos } = lay;
  const rnd = rng(sheetSeed(map) + 7);
  const top = map.layers.at(-1)[0];
  const bp = pos[top.id];
  const bx = bp.x / w;
  // 远山：最远一层的主峰在关主那格底下，山尖顶着印的下半截；近处两层低、山脚化进纸里
  const bossH = bossSealRem(bossName) * rem;
  const peakY = bp.y + bossH * 0.12;
  const farBase = h * 0.8;
  const far = ridge(rnd, { w, base: farBase, amp: Math.max(40, farBase - peakY), peaks: [[bx, 0.075, 1], [Math.max(0.05, bx - 0.3), 0.07, 0.5], [Math.min(0.95, bx + 0.28), 0.09, 0.58]], rough: 0.6 });
  const mid = ridge(rnd, { w, base: h * 0.93, amp: h * 0.32, peaks: [[0.12 + rnd() * 0.15, 0.07, 0.75], [0.5 + rnd() * 0.12, 0.06, 0.55], [0.82 + rnd() * 0.1, 0.07, 0.85]], rough: 0.8 });
  const near = ridge(rnd, { w, base: h * 1.02, amp: h * 0.2, peaks: [[0.08, 0.1, 1], [0.42, 0.08, 0.5], [0.9, 0.09, 0.8]], rough: 1 });
  const s = Math.round(rnd() * 90) + 1;
  // 路从下面那格的印顶上出发（印的一半高），拐进上面那格印的侧边；关主的印大，进它下半截的侧边
  const upA = 1.3 * rem;
  const cell = { w: 1.3 * rem, dy: 0.1 * rem };
  const bossBox = { w: 1.75 * rem, dy: bossH * 0.22 };
  const pad = 0.25 * rem;
  const key = (a, b) => `${a}>${b}`;
  const walkedSet = new Set(walked.map(([a, b]) => key(a, b)));
  const openSet = new Set(open.map(([a, b]) => key(a, b)));
  let ghost = "";
  let lit = "";
  let ink = "";
  for (const layer of map.layers)
    for (const n of layer)
      for (const to of n.next) {
        const a = pos[n.id];
        const b = pos[to];
        if (!a || !b) continue;
        const bb = bone(a, b, upA, to === top.id ? bossBox : cell, entrySide(a, b, w, rem), pad);
        if (!bb) continue;
        const d = `M${f1(bb[0][0])} ${f1(bb[0][1])}Q${f1(bb[1][0])} ${f1(bb[1][1])} ${f1(bb[2][0])} ${f1(bb[2][1])}`;
        // 走过的那一笔记着是哪一段、骨架（ui.js 的行人沿它走、那一段跟着描出来）
        if (walkedSet.has(key(n.id, to))) ink += `<path data-seg="${key(n.id, to)}" data-bone="${bb.flat().map(f1).join(" ")}" d="${brushStroke(bb, 0.34 * rem, rnd)}"/>`;
        else if (openSet.has(key(n.id, to))) lit += `<path d="${d}"/>`;
        else ghost += `<path d="${d}"/>`;
      }
  return (
    `<svg class="jr-sheet" xmlns="http://www.w3.org/2000/svg" width="${f1(w)}" height="${f1(h)}" viewBox="0 0 ${f1(w)} ${f1(h)}" aria-hidden="true" focusable="false">` +
    "<defs>" +
    `<filter id="jm-far" x="-5%" y="-10%" width="110%" height="120%"><feTurbulence type="fractalNoise" baseFrequency="0.015 0.05" numOctaves="2" seed="${s}"/><feDisplacementMap in="SourceGraphic" scale="9"/><feGaussianBlur stdDeviation="2.2"/></filter>` +
    `<filter id="jm-near" x="-5%" y="-10%" width="110%" height="120%"><feTurbulence type="fractalNoise" baseFrequency="0.035 0.09" numOctaves="3" seed="${s + 1}"/><feDisplacementMap in="SourceGraphic" scale="6"/><feGaussianBlur stdDeviation="0.8"/></filter>` +
    // 走过的那笔墨：边上推一推（干笔的毛）、再洇一点
    `<filter id="jm-bleed" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency="0.09" numOctaves="2" seed="${s + 2}"/><feDisplacementMap in="SourceGraphic" scale="2.6"/><feGaussianBlur stdDeviation="0.35"/></filter>` +
    // 印：边和字推一点点（盖出来的样子），不糊
    `<filter id="jm-seal" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency="0.5" numOctaves="2" seed="${s + 3}"/><feDisplacementMap in="SourceGraphic" scale="1.6"/></filter>` +
    '<linearGradient id="jm-fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity="1"/><stop offset=".5" stop-color="currentColor" stop-opacity=".4"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient>' +
    "</defs>" +
    '<g class="jr-hills" fill="url(#jm-fade)">' +
    `<path filter="url(#jm-far)" opacity=".9" d="${hillPath(far, h)}"/>` +
    `<path filter="url(#jm-far)" opacity=".55" d="${hillPath(mid, h)}"/>` +
    `<path filter="url(#jm-near)" opacity=".6" d="${hillPath(near, h)}"/>` +
    "</g>" +
    // 关主那座山上几笔皴
    `<path class="jr-cun" filter="url(#jm-near)" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" d="${strokes(rnd, far.filter(([x]) => Math.abs(x - bp.x) < w * 0.16), 7, 0.9 * rem)}"/>` +
    `<g class="jr-road ghost" fill="none" stroke="currentColor">${ghost}</g>` +
    `<g class="jr-road open" fill="none" stroke="currentColor">${lit}</g>` +
    `<g class="jr-road walked" fill="currentColor" filter="url(#jm-bleed)">${ink}</g>` +
    "</svg>"
  );
}
