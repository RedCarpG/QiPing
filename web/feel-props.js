// @ts-check
// 桌上的摆件。
//   五子棋、围棋：一黑一白两只枣木棋罐，罐里满满的子；象棋：一只扁木棋盒，吃掉的子落进去（两方的都在里面）。
//   她那只在棋盘左边那一条的上头，你那只在窗口右下角；桌面窄了就从画面边上半露进来。
//   另有几样小摆件（web/table-props.js）：棋盘右边那一条靠下一卷竹简，桌子右上角她的紫砂壶和杯，棋盘左下角你的杯（extrasFor）。
//   罐 / 盒的位置只看棋盘和窗口，不给字让路：字压到罐上时字贴着笔画描一圈晕（main.js 的 markOnProps）。
//   竹简、壶、杯不进右栏的字（禁放区 keep：新局页右栏、题签、菜单里点开的那一页，main.js 的 keepOut 量好给进来），放不下就不摆。
// 怎么画：
//   - 光照层开着（gl）：web/feel-lighting.js 合成底色、高度、材质三张图时用 litPainter 画，和桌子、棋盘、子一起算光和影子。
//   - 光照层没开（2d / 关）：main.js 在 #props（#wrap 底下一张画布）上叫 paintProps2d，自己画一道软影子。
// 坐标：摆件的位置是 #wrap 里的 CSS 像素（propsFor 算），光照画布、#props 比 #wrap 四边多出一截（feel-lighting.js 的 edgesOf），画的时候各自挪。

import { paintStoneAlbedo, reliefStone, reliefPiece } from "./feel-lighting.js";
import { rand } from "./feel-material.js";
import { woodBowlAlbedo, woodBowlRelief, woodBoxAlbedo, woodBoxRelief } from "./feel-wood.js";
import { incenseAlbedo, incenseRelief, incenseShade2d, incenseSpot } from "./incense.js";
import { SLIP_N, slipsSize, tablePropAlbedo, tablePropBox, tablePropKey, tablePropRelief } from "./table-props.js";

/** 枣木的颜色（罐身、盒子）：外沿深、中间亮一点。 */
const WOOD = { hi: "#b07a4a", mid: "#8a5530", lo: "#4d2c14", grain: "rgba(40,20,6,0.2)", mouth: "#24160c" };
/** 子的颜色（光照层的底色只要平的颜色）。 */
const STONE = { black: "#1a1715", white: "#e9e4d8" };
/** 象棋子：木色的面、红黑两色的字。 */
const PIECE = { face: "#e8d2a6", rim: "#b48a52", red: "#a8321c", black: "#2a221a" };
const FONT = `"Noto Serif SC", "Source Han Serif SC", "Songti SC", "SimSun", serif`;

/**
 * 摆件放哪（#wrap 里的 CSS 像素）。kind：gomoku / go / xiangqi；board：棋盘（连木框）在 #wrap 里的位置；
 * slips：纸签那一块（现在不看它）；caps：象棋被吃的子（[{ face, red, dark }]）。没地方放（桌子太窄、棋盘藏着）回空。
 * incense：限时的局在下（棋盘右边加一只香盒，web/incense.js；放不下就不加）。
 * avoid、reach、keep 照给 extrasFor。
 * 罐 / 盒、香盒只按棋盘和窗口算，不看字：字压上来由字那边描晕。竹简、壶、杯不进禁放区（keep）。
 */
const INCENSE_SEED = /** @type {Record<string, number>} */ ({ gomoku: 3, go: 7, xiangqi: 11 });
export function propsFor(o) {
  const list = basicProps(o);
  if (!list.length) return list;
  const q = o.incense ? incenseSpot({ W: o.W, H: o.H, board: o.board, bottom: rightPropTop(o.kind, o.board.s, o.H) }) : null;
  // 每种棋一炷样子略不同的香（seed）：同一局里不变
  const inc = q ? { ...q, seed: INCENSE_SEED[o.kind] ?? 1 } : null;
  const extra = extrasFor({ kind: o.kind, W: o.W, H: o.H, board: o.board, incense: inc, avoid: o.avoid ?? [], reach: o.reach ?? null, keep: o.keep ?? [], rail: o.rail ?? null });
  return [...list, ...(inc ? [inc] : []), ...extra];
}
function basicProps({ kind, W, H, board, caps = [], you = 1, rail = null }) {
  if (!board || !(board.s > 0) || !(W > 0) || !(H > 0)) return [];
  const { x: bx, y: by, s } = board;
  const left = bx;
  const right = W - (bx + s);
  // 你的那只在窗口右下角，她的在左上角（上沿和棋盘上沿齐，最高到左上「枰」下面 TOP_CLEAR；不给最左那一列的字让路）。
  // 左边放得下整只就挨着棋盘放，放不下从画面边上露进来一截；右边同理（最少露出 0.45 只）
  const leftX = (half) => leftCenter(left, half);
  const rightX = (half) => (right >= 2 * half + 24 ? Math.min(W - right / 2, bx + s + half + 30) : Math.min(W + half * 0.45, Math.max(W - (right - half - 6), W - half * 0.55)));
  const topY = leftTop(kind, s, bx, by, rail);
  const her = you === 1 ? 2 : 1;
  if (kind === "gomoku" || kind === "go") {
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
    const { w, h } = cornerSize(kind, s);
    return [
      { type: "box", who: "her", x: leftX(w / 2), y: topY + h / 2, w, h, pieces: hers },
      { type: "box", who: "you", x: rightX(w / 2), y: H - h / 2 - CORNER_PAD, w, h, pieces: mine },
    ];
  }
  return [];
}

/** 左上「枰」占多高：她那只最高放到这下面。窗口右下角那只离底多远。 */
export const TOP_CLEAR = 56;
const CORNER_PAD = 12;
/** 一只罐的半径 / 一只盒的宽高（按棋盘边长）。 */
function cornerSize(kind, s) {
  if (kind === "xiangqi") {
    const w = Math.round(Math.min(150, Math.max(70, s * 0.19)));
    return { w, h: Math.round(w * 1.5), r: 0 };
  }
  return { w: 0, h: 0, r: Math.round(Math.min(72, Math.max(40, s * 0.1))) };
}

/** 左边那只摆件的正中（x）：左边放得下整只就挨着棋盘放，放不下从画面边上露进来一截。left：棋盘左沿；half：半宽。 */
const leftCenter = (/** @type {number} */ left, /** @type {number} */ half) => (left >= 2 * half + 24 ? Math.max(left / 2, left - half - 30) : Math.min(left - half - 6, half * 0.55));

/** 她那只摆件左右占到哪（#wrap 里的 x；bx 是棋盘左沿）：矮窗口 main.js 的 layout 看它压不压最左边那一列，压就把棋盘往右让一点。 */
export function leftPropSpan(kind, s, bx) {
  const c = cornerSize(kind, s);
  const half = kind === "xiangqi" ? c.w / 2 : c.r;
  if (!half) return null;
  const x = leftCenter(bx, half);
  return [x - half, x + half];
}

/** 窗口右下角那只摆件的上沿（#wrap 里的 y；）：她竖写的那一句在同一边，停在它上面。没有摆件回 H。 */
export function rightPropTop(kind, s, H) {
  if (kind === "gomoku" || kind === "go") return H - 2 * cornerSize(kind, s).r - CORNER_PAD;
  if (kind === "xiangqi") return H - cornerSize(kind, s).h - CORNER_PAD;
  return H;
}

/** 她那只摆件压着最左那一列（五 围 象、弈 启 / 残 / 游）时，从那一列底下多空出多少再起。横着叠进那一列不到 RAIL_TOUCH 的只是擦着边（圆的最左只有正中那一点），不挪。 */
const RAIL_GAP = 14;
const RAIL_TOUCH = 6;
/**
 * 左上角她那只摆件的上沿（#wrap 里的 y）：和棋盘上沿齐、最高到左上「枰」下面 TOP_CLEAR。
 * rail：最左那一列在 #wrap 里的右沿、下沿（main.js 的 railBox）。棋盘偏左（新局页、题签）她那只只能从窗口边上露进来、横着压到那一列时，挪到那一列底下。
 * @param {string} kind @param {number} s @param {number} bx @param {number} by @param {{ right: number, bottom: number } | null} [rail]
 */
function leftTop(kind, s, bx, by, rail = null) {
  const top = Math.max(by, TOP_CLEAR);
  const span = rail ? leftPropSpan(kind, s, bx) : null;
  return rail && span && span[0] < rail.right - RAIL_TOUCH && top < rail.bottom + RAIL_GAP ? rail.bottom + RAIL_GAP : top;
}

/**
 * 左上角她那只摆件的下沿（#wrap 里的 y；by 是棋盘上沿，bx、rail 照 leftTop）：她竖写的那一句在同一边，从它底下起。
 * @param {string} kind @param {number} s @param {number} by @param {number} [bx] @param {{ right: number, bottom: number } | null} [rail]
 */
export function leftPropBottom(kind, s, by, bx = 0, rail = null) {
  const top = leftTop(kind, s, bx, by, rail);
  if (kind === "gomoku" || kind === "go") return top + 2 * cornerSize(kind, s).r;
  if (kind === "xiangqi") return top + cornerSize(kind, s).h;
  return top;
}

/** 罐的半径（竹简、茶杯、茶壶按它定大小，和罐成比例）。 */
const unitOf = (/** @type {number} */ s) => Math.min(72, Math.max(40, s * 0.1));
/** 棋盘右边那一条：离棋盘多远、右边让出「本局」那一条、离你那只罐多远；茶壶往右最多到离窗口边多远。 */
const STRIP_GAP = 10;
const STRIP_EDGE = 34;
const STRIP_BOWL = 14;
const POT_EDGE = 10;
/** 茶杯、茶壶的大小（罐的半径的几倍）。 */
const CUP_K = 0.42;
const POT_K = 0.66;
/** 两只杯里茶剩多少（茶面占杯口的几成）：她那只喝得多一点，两只不像一个模子印的。 */
const TEA = { you: 0.66, her: 0.57 };
/** 每种棋一套略不同的样子（竹简歪的角度、纹、墨）：同一局里不变。 */
const EXTRA_SEED = /** @type {Record<string, number>} */ ({ gomoku: 5, go: 9, xiangqi: 13 });
/** @typedef {{ x0: number, y0: number, x1: number, y1: number, round?: boolean, aside?: boolean }} Rect */
/** 两块不挨着（留 pad）；b 带 round 是一个圆，按圆心到 a 的距离算。 */
const apart = (/** @type {Rect} */ a, /** @type {Rect & { round?: boolean }} */ b, pad = 6) => {
  if (b.round) {
    const cx = (b.x0 + b.x1) / 2;
    const cy = (b.y0 + b.y1) / 2;
    // 圆的外面一圈淡到看不见（光晕），按直径的 0.42 算
    return Math.hypot(Math.max(a.x0 - cx, 0, cx - a.x1), Math.max(a.y0 - cy, 0, cy - a.y1)) >= (b.x1 - b.x0) * 0.42 + pad;
  }
  return a.x1 + pad <= b.x0 || b.x1 + pad <= a.x0 || a.y1 + pad <= b.y0 || b.y1 + pad <= a.y0;
};
const inside = (/** @type {Rect} */ b, /** @type {Rect} */ area) => b.x0 >= area.x0 && b.x1 <= area.x1 && b.y0 >= area.y0 && b.y1 <= area.y1;

/**
 * 竹简、茶杯、茶壶放哪（#wrap 里的 CSS 像素）。只按棋盘、窗口和 avoid 算：
 *   - 棋盘右边那一条（棋盘右沿外 → 窗口右边让出「本局」那一条；下到你那只罐 / 盒上面）：
 *     放得下竹简（宽、高都够）就靠下放一卷竹简，挨着你那只罐；限时的局香盒占着这一条的左边，竹简放到香盒右边（bambooFor）。
 *   - 这一条的上部：她的那只杯尽量挨着棋盘右上角，她的紫砂壶在杯右上方、壶嘴往左下斜着朝杯（teaSetFor）；
 *     和竹简、香盒、avoid 碰上就换地方，放不下就不放。
 *   - 棋盘左下角（棋盘左边、下沿齐棋盘下沿）：你的那只杯；压着 avoid 就往上挪，还压着 aside 的那块（棋盘左边的印和落款）就挪到它左边，放不下（太窄、压着她那只罐）就不放。
 * avoid：不能压的地方（右上角那一排窗口按钮、左下「对话」那一行；main.js 量好给进来，round 的按圆算）。背景画上的月不让。
 * reach：右边那一条从棋盘右沿往右算多宽（不给就到窗口右边）。新局页、题签让棋盘偏左时 main.js 给下着时（棋盘居中）那么宽，
 *   右边空出来的一大块不算：竹简和下着时摆得一样（照棋盘），开局棋盘滑回正中不跳。
 * keep：禁放区（右边一栏有字的页：那一栏的字框连上下留白，main.js 的 keepOut 量好给进来）。竹简、壶、杯一样都不进去：
 *   照下着时的位置摆得开就照摆；碰上了，壶和杯先往右找一处不进禁放区、也不比照下着时摆的低的地方（壶的右边照样可以出窗口）；
 *   还不行，竹简、壶和杯换到右栏字底下那块空桌面（棋盘右边、禁放区最下沿往下留白 KEEP_GAP，到你那只罐上面），整组不缩小；
 *   那里也放不下才不摆。你的杯碰上了就不摆。
 * rail：最左那一列（照 leftTop）：她那只摆件压着它就挪到它底下，你的杯跟着让。
 * @param {{ kind: string, W: number, H: number, board: { x: number, y: number, s: number } | null, incense?: { x: number, y: number, w: number, h: number } | null, avoid?: Rect[], reach?: number | null, keep?: Rect[], rail?: { right: number, bottom: number } | null }} o
 */
export function extrasFor({ kind, W, H, board, incense = null, avoid = [], reach = null, keep = [], rail = null }) {
  if (!board || !(board.s > 0) || !(W > 0) || !(H > 0)) return [];
  const u = unitOf(board.s);
  const seed = EXTRA_SEED[kind] ?? 1;
  const left = board.x + board.s + STRIP_GAP;
  const right = Math.min(W, reach == null ? W : board.x + board.s + reach) - STRIP_EDGE;
  const top = Math.max(board.y + STRIP_GAP, TOP_CLEAR);
  const bottom = rightPropTop(kind, board.s, H) - STRIP_BOWL;
  const out = [];
  const r = Math.round(u * CUP_K);
  const incBox = incense ? { x0: incense.x - incense.w / 2, y0: incense.y - incense.h / 2, x1: incense.x + incense.w / 2 + 30, y1: incense.y + incense.h / 2 } : null;
  /** 这一样不进禁放区。 */
  const kept = (/** @type {any} */ p) => keep.every((k) => apart(/** @type {Rect} */ (tablePropBox(p)), k, 0));
  const clean = (/** @type {any} */ p) => !!p && avoid.every((b) => apart(/** @type {Rect} */ (tablePropBox(p)), b)) && kept(p);
  // 右栏字底下那块空桌面（禁放区里横着伸到棋盘右边的那几块，最下沿往下留白）：照下着时的位置进了禁放区时的备选
  const under = Math.max(-Infinity, ...keep.filter((k) => k.x1 > left).map((k) => k.y1));
  const spare = under > -Infinity ? { left, right: W - STRIP_EDGE, top: Math.max(top, Math.round(under + u * KEEP_GAP)) } : null;
  // 右边那一条靠下：竹简。压着 avoid（「本局」那一栏开着时也算）、进了禁放区就换到备选那一块，也不行就不放
  const bam0 = bambooFor({ left, right, top, bottom, u, seed, incBox });
  const bam = clean(bam0) ? bam0 : spare && bam0 && !kept(bam0) ? bambooFor({ ...spare, bottom, u, seed, incBox }) : null;
  if (clean(bam)) out.push(bam);
  const blocked = [...out.map((p) => /** @type {Rect} */ (tablePropBox(p))), ...(incBox ? [incBox] : []), ...avoid];
  // 「本局」那一条的签在右沿、和棋盘正中齐：比它高的地方杯可以挨着窗口右边放
  const tabTop = board.y + board.s / 2 - u * 1.6;
  const tea = { left, top, bottom, u, r, seed, tabTop };
  const here = teaSetFor({ ...tea, right, blocked });
  // 进了禁放区：先往右找（整组不比照下着时摆的低），再换到右栏字底下那一块，都不行就不摆
  const clear = !here || (kept(here.cup) && (!here.pot || kept(here.pot)));
  const moved = clear ? null : teaSetFor({ ...tea, right: W - STRIP_EDGE, blocked: [...blocked, ...keep] });
  const near = clear ? here : moved && teaLow(moved) <= teaLow(/** @type {any} */ (here)) + u * 0.3 ? moved : null;
  // 往右也让不开：换到备选那一块（不压竹简），整组不缩小
  const set = near ?? (spare && here ? teaSetFor({ ...tea, ...spare, blocked: [...blocked, ...keep] }) : null);
  if (set?.pot) out.unshift(set.pot);
  if (set) out.push(set.cup);
  // 棋盘左下角：你的杯
  const area = { x0: 6, y0: leftPropBottom(kind, board.s, board.y, board.x, rail) + 10, x1: board.x - 4, y1: H - 4 };
  const base = Math.min(board.y + board.s, H - CORNER_PAD);
  const ys = [base - r - u * 0.1, ...avoid.filter((b) => !b.round).map((b) => b.y0 - 8 - r)];
  const xs = [board.x - STRIP_GAP - r - u * 0.15, ...avoid.filter((b) => b.aside).map((b) => b.x0 - 8 - r)];
  const myCup = xs
    .flatMap((x) => ys.map((y) => ({ type: "cup", who: "you", x, y, r, tea: TEA.you, seed })))
    .find((c) => {
      const cb = /** @type {Rect} */ (tablePropBox(c));
      return inside(cb, area) && avoid.every((b) => apart(cb, b));
    });
  // 你的杯进了禁放区就不放
  if (myCup && kept(myCup)) out.push(myCup);
  return out;
}

/** 备选那一块离右栏字的最下沿再空出多少（按罐的半径的几倍）。 */
const KEEP_GAP = 0.3;
/** 茶具那一组的下沿。 */
const teaLow = (/** @type {{ cup: any, pot: any }} */ g) => Math.max(...[g.cup, g.pot].filter(Boolean).map((p) => /** @type {Rect} */ (tablePropBox(p)).y1));

/** 竹简最少几根（再少就不像一卷了，不放）。 */
const SLIP_MIN = 4;
/** 香盒旁边窄：竹简整卷小一号再试（按罐的半径的几倍）。 */
const SLIP_SCALE = [1, 0.88, 0.78];
/**
 * 竹简：右边那一条靠下、挨着你那只罐。限时的局香盒占着这一条的左边：放在香盒（连秒数那一截）右边，
 * 宽不够就少摊开几根（最少 SLIP_MIN 根）、再小一号（SLIP_SCALE），再不够才不放。
 * @param {{ left: number, right: number, top: number, bottom: number, u: number, seed: number, incBox: Rect | null }} o
 */
function bambooFor({ left, right, top, bottom, u, seed, incBox }) {
  const x0 = incBox ? Math.max(left, incBox.x1 + 6) : left;
  const cw = right - x0;
  const ch = bottom - top;
  // 竹简略歪一点（每种棋不一样）
  const rot = -0.04 - ((seed * 7) % 5) * 0.012;
  for (const k of incBox ? SLIP_SCALE : [1]) {
    const v = u * k;
    for (let n = SLIP_N; n >= (incBox ? SLIP_MIN : SLIP_N); n--) {
      const sz = slipsSize(v, n);
      if (cw < sz.w + v * 0.3 || ch < sz.h + v * 0.6) continue;
      const y = Math.max(top + sz.h / 2 + v * 0.12, bottom - v * 0.35 - sz.h / 2);
      /** @type {any} */
      const p = { type: "bamboo", x: x0 + cw / 2 + v * 0.08, y, u: v, n, rot, seed };
      // 香盒旁边：外框（连左边的绳头）在空出来的那一段里居中
      if (incBox) {
        const e = /** @type {Rect} */ (tablePropBox({ ...p, x: 0 }));
        p.x = x0 + (cw - (e.x1 - e.x0)) / 2 - e.x0;
      }
      const b = /** @type {Rect} */ (tablePropBox(p));
      if (b.x0 >= x0 && b.x1 <= right && (!incBox || apart(b, incBox))) {
        if (n === SLIP_N) delete p.n;
        return p;
      }
    }
  }
  return null;
}

/**
 * 她的杯离棋盘右沿再空出多少（按罐的半径的几成，加在 STRIP_GAP 外面）：杯挨得太紧显得挤，茶具整组往右让一点。
 * 从大到小试，每一档先在窗口里摆；右边放不下整组（壶会被挤到杯底下、整组往下挪、或者放不下）就让壶的右边出窗口（最多出去让的那么多），
 * 茶具不缩小，杯整只留在窗口里。都不行再少让一点，最后才不让。
 */
const TEA_CLEAR = [0.35, 0.25, 0.15, 0];
/** 杯摆在哪划算：离棋盘右沿（横）、桌面上沿（竖）各多远，竖着的打这个折（宁可往下一点挨着棋盘，不往窗口右上角跑）。 */
const CUP_DOWN = 0.5;
/** 找杯的位置时一步挪几像素。 */
const CUP_STEP = 4;
/** 窄的地方壶挪到杯的更上方（从杯心看往上转，一档几度，最多转到几度）；壶嘴斜度不变，从杯旁边擦过去（茶已经倒过了）。 */
const POT_UP_STEP = 1;
const POT_UP_MAX = 85;
/**
 * 她的杯和壶：杯尽量挨着棋盘右上角（离棋盘右沿 + 离上沿 × CUP_DOWN 最小，离棋盘右沿至少空出 TEA_CLEAR）；壶在杯右上方、壶嘴往下斜着朝杯（像正要倒茶，把在上），
 * 壶比杯高，杯往下让出壶的地方；放不下壶只放杯。都不压竹简、香盒、avoid（窗口按钮、「对话」）。
 * tabTop：「本局」签的上沿往上（#wrap 里的 y）：整只在这上面时，右边可以挨到窗口边（和壶一样留 POT_EDGE）。
 * 回 { cup, pot }（pot 可能是 null），杯也放不下回 null。
 * @param {{ left: number, right: number, top: number, bottom: number, u: number, r: number, seed: number, blocked: Rect[], tabTop: number }} o
 */
function teaSetFor({ left, right, top, bottom, u, r, seed, blocked, tabTop }) {
  const R = Math.round(u * POT_K);
  const edge = right + STRIP_EDGE - POT_EDGE;
  const strip = { x0: left, y0: top, x1: edge, y1: bottom };
  const area = { x0: left, y0: top, x1: right, y1: bottom };
  const high = { ...area, x1: strip.x1, y1: Math.min(bottom, tabTop) };
  const fits = (/** @type {Rect} */ b, /** @type {Rect} */ inArea) => inside(b, inArea) && blocked.every((x) => apart(b, x));
  /** 这一遍杯离棋盘右沿再空出多少（像素，TEA_CLEAR 折算的）。 */
  let clear = 0;
  // 先按这一局的斜度；整条都放不下壶，再试斜得浅一点（最浅 POT_TILT[0]）
  const t0 = Math.round((potTilt(seed) * 180) / Math.PI * 10) / 10;
  const flat = [];
  for (let d = t0 - 1; d >= POT_TILT[0]; d -= 1) flat.push(d);
  const pass = (/** @type {number[]} */ degs, /** @type {boolean} */ low) => {
    /** @type {any} */
    let best = null;
    let bestCost = Infinity;
    for (let y = top + r; y + r <= bottom; y += CUP_STEP) {
      const dy = (y - r - top) * CUP_DOWN;
      if (dy >= bestCost) break;
      for (let x = left + clear + r; x + r <= strip.x1; x += CUP_STEP) {
        const cup = { type: "cup", who: "her", x, y, r, tea: TEA.her, seed: seed + 50 };
        const cb = /** @type {Rect} */ (tablePropBox(cup));
        if (!fits(cb, area) && !fits(cb, high)) continue;
        const pot = potBeside(cup, R, seed, degs, low, (pb) => fits(pb, strip));
        // 头一个放得下杯的地方：放得下壶最好；放不下壶也记着（只放杯），往下找有没有放得下壶、又不远多少的
        const cost = cb.x0 - left + dy + (pot ? 0 : u * 1.5);
        if (cost < bestCost) {
          bestCost = cost;
          best = { cup, pot };
        }
        break;
      }
    }
    return best;
  };
  // 壶在杯右上方（杯往下让）→ 放不下再放杯右下（杯不用让）→ 再斜得浅一点，两种各试一遍。回摆法（第几种，放不下壶是 4）和摆好的。
  const ways = /** @type {[number[], boolean][]} */ ([[[t0], false], [[t0], true], [flat, false], [flat, true]]);
  // over：壶的右边可以出窗口多少（杯不出去：杯只看 area、high）
  const tryAt = (/** @type {number} */ c, over = 0) => {
    clear = c;
    strip.x1 = edge + over;
    let best = null;
    for (let i = 0; i < ways.length; i++) {
      const [degs, low] = ways[i];
      if (!degs.length) continue;
      const got = pass(degs, low);
      if (!got) break;
      if (got.pot) return { way: i, got };
      best ??= got;
    }
    return best ? { way: ways.length, got: best } : null;
  };
  // 不让时怎么摆是底；让得多的先试，摆法不变差（壶照旧在、不换到杯底下）、整组的下沿也不比不让时低才用：
  // 往下挪会压到下面那几行字（新局页、题签开着时茶具照下着时摆）
  const base = tryAt(0);
  if (!base) return null;
  const low = teaLow;
  for (const k of TEA_CLEAR) {
    if (!k) break;
    const c = Math.round(u * k);
    for (const over of [0, c]) {
      const at = tryAt(c, over);
      if (at && at.way <= base.way && low(at.got) <= low(base.got) + 1) return at.got;
    }
  }
  return base.got;
}
/** 壶嘴尖离杯沿留多少（杯半径的几成，最少几像素）。 */
const SPOUT_GAP = 0.45;
const SPOUT_GAP_MIN = 8;
/** 壶嘴往下斜几度到几度（像拿着把正要倒茶；按 seed，每种棋不一样、同一局不变）。 */
const POT_TILT = [10, 18];
/** 壶嘴往下斜多少（弧度，正数；屏幕上往下）。 */
export function potTilt(/** @type {number} */ seed) {
  const R = rand(Math.imul(seed + 1, 2654435761) >>> 0);
  R();
  const deg = POT_TILT[0] + R() * (POT_TILT[1] - POT_TILT[0]);
  return (deg * Math.PI) / 180;
}
/** 点 (px, py) 到线段 (ax, ay)–(bx, by) 多远。 */
function segDist(/** @type {number} */ px, /** @type {number} */ py, /** @type {number} */ ax, /** @type {number} */ ay, /** @type {number} */ bx, /** @type {number} */ by) {
  const vx = bx - ax;
  const vy = by - ay;
  const k = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy)));
  return Math.hypot(px - ax - vx * k, py - ay - vy * k);
}
/**
 * 杯旁边的壶：壶嘴往左下斜（按 degs 里的度数一个个试），把在另一头、朝右上。壶先摆在正对着杯的地方（壶嘴朝杯心、
 * 嘴尖落在杯的右上沿外面）；放不下（窄）就绕着杯挪（POT_UP_STEP 一档，到 POT_UP_MAX）：low 为 false 往上挪，true 往下挪
 * （壶在杯右下）。壶嘴斜度不变，从杯旁边擦过去（茶已经倒过了）。哪一处都让整根壶嘴离杯沿留 SPOUT_GAP，
 * 也不伸到杯的正上方（热气从那里冒）。ok 看壶（转过以后的）外框放不放得下。
 */
function potBeside(/** @type {any} */ cup, /** @type {number} */ R, /** @type {number} */ seed, /** @type {number[]} */ degs, /** @type {boolean} */ low, /** @type {(b: Rect) => boolean} */ ok) {
  for (const deg of degs) {
    const ang = Math.PI - (deg * Math.PI) / 180;
    for (const c of potSpots(cup.r, R, deg, low)) {
      const x = cup.x + c.dx;
      const y = cup.y - c.dy;
      if (ok({ x0: x + c.x0, y0: y + c.y0, x1: x + c.x1, y1: y + c.y1 })) return { type: "teapot", who: "her", x, y, R, ang, seed };
    }
  }
  return null;
}
/**
 * 壶能摆的那几处（按 potBeside 试的先后），相对杯心：壶心 (cup.x + dx, cup.y - dy)、外框各边相对壶心。
 * 只跟杯、壶的大小和斜度有关（离杯沿、热气都按杯心量），和杯摆在哪无关：找杯的位置时一行行试几百处杯，壶的几何只算一次。
 * @type {Map<string, { dx: number, dy: number, x0: number, y0: number, x1: number, y1: number }[]>}
 */
const POT_SPOTS = new Map();
function potSpots(/** @type {number} */ r, /** @type {number} */ R, /** @type {number} */ deg, /** @type {boolean} */ low) {
  const key = `${r}|${R}|${deg}|${low ? 1 : 0}`;
  let got = POT_SPOTS.get(key);
  if (got) return got;
  got = [];
  const gap = Math.max(SPOUT_GAP_MIN, r * SPOUT_GAP);
  const ang = Math.PI - (deg * Math.PI) / 180;
  const sx = Math.cos(ang);
  const sy = Math.sin(ang);
  const cup = { x: 0, y: 0, r };
  for (let up = low ? deg - POT_UP_STEP : deg; low ? up >= -POT_UP_MAX : up <= POT_UP_MAX; up += low ? -POT_UP_STEP : POT_UP_STEP) {
    const a = (up * Math.PI) / 180;
    // 往外挪到壶嘴（从壶身边到嘴尖那一段）离杯沿刚好留出 gap
    for (let d = r + gap + R; d < r + gap + R * 3; d += 1) {
      const dx = Math.cos(a) * d;
      const dy = Math.sin(a) * d;
      const x = dx;
      const y = -dy;
      if (segDist(0, 0, x + sx * R, y + sy * R, x + sx * R * 1.8, y + sy * R * 1.8) < r + gap - 1e-9) continue;
      if (overSteam(cup, x + sx * R, y + sy * R, x + sx * R * 1.8, y + sy * R * 1.8, R * 0.12)) break;
      const b = /** @type {Rect} */ (tablePropBox({ type: "teapot", x: 0, y: 0, R, ang }));
      got.push({ dx, dy, x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 });
      break;
    }
  }
  if (POT_SPOTS.size > 64) POT_SPOTS.clear();
  POT_SPOTS.set(key, got);
  return got;
}
/** 壶嘴那一段（半宽 hw）伸没伸到杯的正上方（杯心以上、左右在杯沿以内）：热气从那里往上冒。 */
function overSteam(/** @type {any} */ cup, /** @type {number} */ ax, /** @type {number} */ ay, /** @type {number} */ bx, /** @type {number} */ by, /** @type {number} */ hw) {
  for (let k = 0; k <= 8; k++) {
    const x = ax + ((bx - ax) * k) / 8;
    const y = ay + ((by - ay) * k) / 8;
    if (y - hw < cup.y && Math.abs(x - cup.x) < cup.r + hw) return true;
  }
  return false;
}

/** 摆件的外框（#wrap 里的 CSS 像素）：罐、盒、香盒、竹简、茶杯、茶壶都行。main.js 看字压不压它。 */
export function propBox(/** @type {any} */ p) {
  if (p.type === "bowl") return { x0: p.x - p.r, y0: p.y - p.r, x1: p.x + p.r, y1: p.y + p.r };
  if (p.type === "box" || p.type === "incense") return { x0: p.x - p.w / 2, y0: p.y - p.h / 2, x1: p.x + p.w / 2, y1: p.y + p.h / 2 };
  return tablePropBox(p);
}

const EXTRA = new Set(["bamboo", "cup", "teapot"]);

/** 摆件的 key：变了光照层才重新合成。 */
export function propsKey(list) {
  return list.map((p) => (EXTRA.has(p.type) ? tablePropKey(p) : p.type === "incense" ? `i:${Math.round(p.x)},${Math.round(p.y)},${p.w}x${p.h}:${p.seed ?? 1}` : p.type === "bowl" ? `b${p.color}:${Math.round(p.x)},${Math.round(p.y)},${p.r}` : `x:${Math.round(p.x)},${Math.round(p.y)},${p.w}x${p.h}:${p.pieces.map((q) => `${q.face}${q.red ? "r" : "b"}${q.dark ? "d" : ""}`).join("")}`)).join("|");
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
        else if (EXTRA.has(p.type)) tablePropAlbedo(a, p, "lit");
      }
    },
    relief(hg, mg, e, list) {
      for (const p of list) {
        if (p.type === "bowl") bowlRelief(hg, mg, e, p);
        else if (p.type === "box") boxRelief(hg, mg, e, p);
        else if (p.type === "incense") incenseRelief(hg, mg, e, p);
        else if (EXTRA.has(p.type)) tablePropRelief(hg, mg, e, p);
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
/**
 * 竹简、茶杯、茶壶单独打光（web/prop-glide.js 开局滑的时候它们离开光照层，画在小图上）：以外框正中为中心画，
 * r 是外框对角线的一半；要给 litSprite 的 at（棋盘坐标）由叫的人补上。别的摆件回 null。
 */
export function propSprite(/** @type {any} */ p) {
  if (!EXTRA.has(p.type)) return null;
  const b = /** @type {{ x0: number, y0: number, x1: number, y1: number }} */ (tablePropBox(p));
  const cx = (b.x0 + b.x1) / 2;
  const cy = (b.y0 + b.y1) / 2;
  const r = Math.ceil(Math.hypot(b.x1 - b.x0, b.y1 - b.y0) / 2) + 1;
  const at = (/** @type {number} */ x, /** @type {number} */ y) => ({ ...p, x: p.x - cx + x, y: p.y - cy + y });
  return {
    key: `prop|${tablePropKey({ ...p, x: 0, y: 0 })}`,
    r,
    cx,
    cy,
    albedo: (/** @type {CanvasRenderingContext2D} */ g, /** @type {number} */ x, /** @type {number} */ y) => tablePropAlbedo(g, at(x, y), "lit"),
    relief: (/** @type {any} */ hg, /** @type {any} */ mg, /** @type {any} */ e, /** @type {number} */ _top, /** @type {number} */ x, /** @type {number} */ y) => tablePropRelief(hg, mg, e, at(x, y)),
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
    // 竹简、茶杯、茶壶自己带影子（web/table-props.js）
    if (EXTRA.has(p.type)) {
      tablePropAlbedo(g, p, dark ? "dark" : "light");
      continue;
    }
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
