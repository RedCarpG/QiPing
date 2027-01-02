// @ts-check
// 游历页面里和棋种无关的那一半（docs/board-games/journey-design.md §4、speech-ui-code.md §6）：棋盘那一块换成的列表——没开、首页、地图、三选一、茶歇、棋摊、没过、完了；
// 侧边栏「游历」页里的「带着的卡」「刚完的那一趟」；放弃、选格、拿卡、棋摊的交易、列表里的键盘。
// 五子棋（web/journey-view.js，R2）和象棋（web/xiangqi-journey-view.js，R3）共用；一关里怎么下、棋盘怎么画在各自的文件里。
//
// env：ctx（页面那一套：send、render、listBox）、game、title（「五子棋」「象棋」）、homeRules（首页那一行规矩）、
// data()（插件推来的那一份）、boss(id)（关主）、levelName(node)、dropLevel()（放弃 / 再来一次前把这一关收起来）。

import { CHARGE_MAX, GRADES, KIND_NAME, gradeText, maxGrade, WAYS, WAY_NEED, cardById, wayCount, wayOf, waysOf, wouldMake } from "./cards.js";
import { TYPE_NAME, nodeById } from "./map.js";
import { RATIONS, activeCards, choices, gradeOf, honable, isV2, wagerFor } from "./run.js";
import { SEAL, entrySide, layoutSheet, sheetHeights, sheetSvg } from "./sheet.js";
import { journeySkies, markOf, markSvg, skyLabel } from "./weather.js";
import { placeNames } from "../poems.js";
import { motion, play } from "../motion.js";

/** 过了一格回舆图，行人沿走过的路走到新的一格多久（毫秒）；「少」只在新的一格淡出来。 */
export const WALK_MS = 600;
const WALK_FADE_MS = 200;

/** 「现在在这」的小人：斗笠、一点头、两笔腿、一根杖（currentColor）。 */
const WALKER = '<svg viewBox="0 0 26 34" width="100%" height="100%"><path d="M2 11.5Q13 1.5 24 11.5Q13 9.6 2 11.5Z" fill="currentColor"/><circle cx="13" cy="14.2" r="2.7" fill="currentColor"/><path d="M13 16.6Q10.6 23.5 7.6 32.4M13 16.6Q15 23.6 18.4 32.2M13.2 19.4L19.6 22.4M20.6 15.6L18.8 33" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" fill="none"/></svg>';

/** 茶歇进场动画多长（落墨、晕开、墨色淡去都放完）。 */
const TEA_INTRO_MS = 4200;
/** 一滴墨从上面落到纸上要多久。 */
const FALL_MS = 420;

/**
 * 茶歇的底（teaArt）：三滴墨摆成三角形，一滴比一滴大，墨里各透出茶室的一处。两张图（整幅，水墨，已经降了饱和和对比、白处提到纸白）。
 * 一滴：at 落在画面上哪（viewBox 600 × 700），r 多大，see 透出图上哪一处（图上的比例位置，0–1）；按从小到大排：
 * 小的是挂轴，中的是茶几上的茶壶茶杯，大的是圆窗。图按 TEA_W 宽铺，每滴各自把 see 那一处对到 at。
 * 宽窗口摆在右边整个放下；窄窗口只框住最大的那一滴，摆在标题右边。
 */
export const TEA_ROOMS = [
  {
    src: "img/tea-room-1.webp",
    blots: [
      { at: [140, 128], r: 92, see: [0.41, 0.36] },
      { at: [184, 515], r: 155, see: [0.66, 0.76] },
      { at: [364, 262], r: 206, see: [0.74, 0.31] },
    ],
  },
  {
    src: "img/tea-room-2.webp",
    blots: [
      { at: [140, 128], r: 92, see: [0.1, 0.42] },
      { at: [184, 515], r: 155, see: [0.5, 0.84] },
      { at: [364, 262], r: 206, see: [0.76, 0.4] },
    ],
  },
];
/** 图在 viewBox 里铺多宽（16:9）。 */
const TEA_W = 1280;
const TEA_H = Math.round((TEA_W * 782) / 1400);
/** 三滴墨先后落下，隔多久。 */
const TEA_GAP_MS = 520;

/** 茶歇的随机数：这一趟的种子 + 走到的格子算出来，同一处每次都一样。 */
function teaHash(seed, at) {
  let h = (Number(seed) || 0) >>> 0;
  for (const ch of String(at ?? "")) h = ((Math.imul(h ^ ch.charCodeAt(0), 2654435761) >>> 0) ^ (h >>> 13)) >>> 0;
  return h;
}
function teaRng(h) {
  let a = (h ^ 0x9e3779b9) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 一滴墨的形状：一个大圆，四周叠几个小一点的圆（随机），再交给噪声扰乱。 */
function blotCircles([cx, cy], r, rnd) {
  const out = [[cx, cy, r]];
  const n = 5 + Math.floor(rnd() * 3);
  const turn = rnd() * Math.PI * 2;
  for (let i = 0; i < n; i++) {
    const ang = turn + (i / n) * Math.PI * 2 + (rnd() - 0.5) * 0.8;
    const dist = r * (0.45 + rnd() * 0.3);
    out.push([Math.round(cx + Math.cos(ang) * dist), Math.round(cy + Math.sin(ang) * dist), Math.round(r * (0.32 + rnd() * 0.24))]);
  }
  return out;
}

/**
 * 三滴落在哪、多大：在定好的三角上随机挪一点、缩放一点，挪完不出画面；三滴边上可以洇在一起，但不能压进去太多。挪不开就用定好的。
 */
function placeBlots(base, rnd) {
  const fits = (bs) =>
    bs.every(({ at: [x, y], r }) => x - r * 1.04 >= 4 && x + r * 1.14 <= 600 && y - r * 1.04 >= 4 && y + r * 1.04 <= 696) &&
    bs.every((a, i) => bs.every((b, j) => j <= i || Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]) >= (a.r + b.r) * 0.82));
  for (let tries = 0; tries < 10; tries++) {
    const bs = base.map((b) => ({ ...b, at: [b.at[0] + (rnd() - 0.5) * 36, b.at[1] + (rnd() - 0.5) * 36], r: b.r * (0.92 + rnd() * 0.1) }));
    if (fits(bs)) return bs;
  }
  return base.map((b) => ({ ...b }));
}

/**
 * 泼墨：从一滴墨的边上往外漫出去两团淡墨，一串由大到小、边上洇开的圆连着这一滴，没有尖角；
 * 往离开三滴中间的方向漫（左右随机偏一点），碰到画面边就少漫一截。
 */
function spillCircles([cx, cy], r, away, rnd) {
  const out = [];
  for (let i = 0; i < 2; i++) {
    const ang = away + (i === 0 ? -1 : 1) * (0.25 + rnd() * 0.7);
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    let d = r * (0.78 + rnd() * 0.1);
    let pr = r * (0.26 + rnd() * 0.12);
    const steps = 2 + Math.floor(rnd() * 2);
    for (let j = 0; j < steps; j++) {
      const x = cx + ca * d;
      const y = cy + sa * d;
      if (x - pr < 6 || x + pr > 594 || y - pr < 6 || y + pr > 694) break;
      out.push([Math.round(x), Math.round(y), Math.round(pr)]);
      d += pr * (1.1 + rnd() * 0.4);
      pr *= 0.55 + rnd() * 0.12;
    }
  }
  return out;
}

/**
 * 一张茶室的 SVG：每滴墨一个遮罩（每个圆从中心往外渐淡，整滴用低频噪声扰得不规则、糊一点），遮罩里是对好位置的图、一层细纸纹，
 * 外圈一道更淡的墨晕。进场（只在头一次画这一处茶歇时放，CSS 的 .intro）：三滴从小到大先后落下（--d），落下就从中心晕开，
 * 晕开时是浓墨，墨色淡下去画面才透出来。
 */
function teaArtSvg(room, hash) {
  const rnd = teaRng(hash);
  const all = placeBlots(room.blots, rnd).map((b, k) => ({ ...b, k, circles: blotCircles(b.at, b.r, rnd) }));
  const blots = all;
  // 噪声也每处不一样（墨边和遮罩要同一片噪声，才对得上）
  const [nA, nB, nH, nS] = [1, 2, 3, 4].map(() => 1 + Math.floor(rnd() * 997));
  // 三滴的中间：泼出去的淡墨都往离开这里的方向漫
  const mid = [all.reduce((a, b) => a + b.at[0], 0) / all.length, all.reduce((a, b) => a + b.at[1], 0) / all.length];
  const box = "0 0 600 700";
  const defs =
    '<radialGradient id="jr-fade"><stop offset="0" stop-color="#fff"/><stop offset="0.4" stop-color="#fff"/>' +
    '<stop offset="0.62" stop-color="#fff" stop-opacity="0.7"/><stop offset="0.78" stop-color="#fff" stop-opacity="0.22"/><stop offset="0.92" stop-color="#fff" stop-opacity="0"/></radialGradient>' +
    `<filter id="jr-bleed" x="-35%" y="-35%" width="170%" height="170%"><feTurbulence type="fractalNoise" baseFrequency="0.009" numOctaves="4" seed="${nA}" result="n"/>` +
    '<feDisplacementMap in="SourceGraphic" in2="n" scale="96" xChannelSelector="R" yChannelSelector="G" result="d"/>' +
    `<feTurbulence type="fractalNoise" baseFrequency="0.05" numOctaves="2" seed="${nB}" result="m"/>` +
    '<feDisplacementMap in="d" in2="m" scale="20" xChannelSelector="G" yChannelSelector="R" result="e"/><feGaussianBlur in="e" stdDeviation="4"/></filter>' +
    // 墨边：和遮罩同一片噪声扰出同样的形状，往里收一圈留下一道环，再用细噪声扰出毛边（墨往纸纤维里渗）
    `<filter id="jr-rim" x="-35%" y="-35%" width="170%" height="170%"><feTurbulence type="fractalNoise" baseFrequency="0.009" numOctaves="4" seed="${nA}" result="n"/>` +
    '<feDisplacementMap in="SourceGraphic" in2="n" scale="96" xChannelSelector="R" yChannelSelector="G" result="d"/>' +
    `<feTurbulence type="fractalNoise" baseFrequency="0.05" numOctaves="2" seed="${nB}" result="m"/>` +
    '<feDisplacementMap in="d" in2="m" scale="20" xChannelSelector="G" yChannelSelector="R" result="e"/>' +
    '<feMorphology in="e" operator="erode" radius="9" result="in"/><feComposite in="e" in2="in" operator="out" result="ring"/>' +
    '<feTurbulence type="fractalNoise" baseFrequency="0.16" numOctaves="2" seed="17" result="f"/>' +
    '<feDisplacementMap in="ring" in2="f" scale="12" xChannelSelector="R" yChannelSelector="G" result="g"/><feGaussianBlur in="g" stdDeviation="2.2"/></filter>' +
    // 泼出去的淡墨：低频噪声扰得不规则，糊开，像淡墨在纸上漫
    `<filter id="jr-spill" x="-40%" y="-40%" width="180%" height="180%"><feTurbulence type="fractalNoise" baseFrequency="0.02" numOctaves="3" seed="${nS}" result="s"/>` +
    '<feDisplacementMap in="SourceGraphic" in2="s" scale="46" xChannelSelector="R" yChannelSelector="G" result="t"/><feGaussianBlur in="t" stdDeviation="5"/></filter>' +
    // 淡墨团：中间实、往外淡，边上不起硬边
    '<radialGradient id="jr-wet"><stop offset="0" stop-color="currentColor"/><stop offset="0.55" stop-color="currentColor" stop-opacity="0.75"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></radialGradient>' +
    // 墨积在边上：中间浅、靠边深、到边上淡出
    '<radialGradient id="jr-pool"><stop offset="0" stop-color="currentColor" stop-opacity="0"/><stop offset="0.45" stop-color="currentColor" stop-opacity="0"/>' +
    '<stop offset="0.68" stop-color="currentColor" stop-opacity="0.3"/><stop offset="0.86" stop-color="currentColor" stop-opacity="0.42"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></radialGradient>' +
    `<filter id="jr-halo" x="-30%" y="-30%" width="160%" height="160%"><feTurbulence type="fractalNoise" baseFrequency="0.014" numOctaves="3" seed="${nH}" result="n"/>` +
    '<feDisplacementMap in="SourceGraphic" in2="n" scale="70" xChannelSelector="R" yChannelSelector="G" result="d"/><feGaussianBlur in="d" stdDeviation="7"/></filter>' +
    '<filter id="jr-grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.85 0.6" numOctaves="2" seed="2"/>' +
    '<feColorMatrix values="0 0 0 0 0.24  0 0 0 0 0.19  0 0 0 0 0.13  0.5 0 0 0 -0.18"/></filter>' +
    blots
      .map(
        (b) =>
          `<mask id="jr-drop-${b.k}" maskUnits="userSpaceOnUse" x="-100" y="-100" width="800" height="900"><g filter="url(#jr-bleed)"><g class="jr-drop" style="--d:${b.k * TEA_GAP_MS + FALL_MS}ms">` +
          b.circles.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="url(#jr-fade)"/>`).join("") +
          "</g></g></mask>",
      )
      .join("");
  const halo = blots
    .map((b) => `<g class="jr-drop" style="--d:${b.k * TEA_GAP_MS + FALL_MS}ms">${b.circles.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${Math.round(r * 1.06)}"/>`).join("")}</g>`)
    .join("");
  const drops = blots
    .map((b) => {
      const d = b.k * TEA_GAP_MS + FALL_MS;
      // 图要盖满这一滴（连扰出去的边）：see 对不上时往里收，宁可偏一点也不露出图的边
      const reach = b.r * 1.4;
      const fit = (v, c, size) => Math.round(Math.min(c - reach, Math.max(c + reach - size, v)));
      const x = fit(b.at[0] - b.see[0] * TEA_W, b.at[0], TEA_W);
      const y = fit(b.at[1] - b.see[1] * TEA_H, b.at[1], TEA_H);
      // 墨边：实心的圆（比遮罩的渐淡圆小一圈，落在看得见的边上）
      const rimG =
        `<g class="jr-tea-rim" filter="url(#jr-rim)"><g class="jr-drop" style="--d:${d}ms">${b.circles.map(([cx, cy, r]) => `<circle cx="${cx}" cy="${cy}" r="${Math.round(r * 0.74)}"/>`).join("")}</g></g>`;
      const rim =
        `<g class="jr-tea-spill" filter="url(#jr-spill)"><g class="jr-drop" style="--d:${d}ms">${spillCircles(b.at, b.r, Math.atan2(b.at[1] - mid[1], b.at[0] - mid[0]), rnd)
          .map(([cx, cy, r]) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#jr-wet)"/>`)
          .join("")}</g></g>` + rimG;
      return (
        rim +
        `<g mask="url(#jr-drop-${b.k})">` +
        `<rect class="jr-tea-wash" x="-100" y="-100" width="800" height="900"/>` +
        `<image href="${room.src}" x="${x}" y="${y}" width="${TEA_W}" height="${TEA_H}"/>` +
        '<rect class="jr-tea-grain" x="-100" y="-100" width="800" height="900" filter="url(#jr-grain)"/>' +
        `<circle cx="${b.at[0]}" cy="${b.at[1]}" r="${Math.round(b.r * 1.2)}" fill="url(#jr-pool)"/>` +
        `<rect class="jr-tea-ink" style="--d:${d}ms" x="-100" y="-100" width="800" height="900"/></g>`
      );
    })
    .join("");
  const falls = blots.map((b) => `<ellipse class="jr-fall" style="--d:${b.k * TEA_GAP_MS}ms" cx="${b.at[0]}" cy="${b.at[1]}" rx="${Math.round(6 + b.r / 30)}" ry="${Math.round(8 + b.r / 22)}"/>`).join("");
  return (
    `<svg viewBox="${box}" preserveAspectRatio="xMidYMid meet" width="100%" height="100%">` +
    `<defs>${defs}</defs><g class="jr-tea-halo" filter="url(#jr-halo)">${halo}</g>${drops}${falls}</svg>`
  );
}

/** 这一次茶歇用哪张：按这一趟的种子和走到的格子挑，同一处重画不换、换一处茶歇可能换。 */
export function teaRoomFor(seed, at) {
  return TEA_ROOMS[teaHash(seed, at) % TEA_ROOMS.length];
}

/** 干粮：几个小点（吃掉的空着）+「2 份」。旧一趟（v1）没有。 */
export function foodEl(n) {
  const box = el("span", "jr-food");
  box.setAttribute("role", "img");
  box.setAttribute("aria-label", `干粮 ${n} 份`);
  for (let k = 0; k < RATIONS; k++) box.append(el("i", k < n ? "on" : ""));
  return box;
}

/** 侧边栏「这一趟」那一行：过了几关、几分钟；旧一趟再写还有几次再来（新的一趟干粮画在「带着的卡」上面，不重复写）。 */
export const runLineText = (r, ms) => `过了 ${r.passed.filter((p) => PLAY_TYPES.has(p.type)).length} 关 · ${Math.round(ms / 60_000)} 分钟${isV2(r) ? "" : ` · ${livesText(r)}`}`;

/** 这一趟还能输几次的那一句：新的一趟写干粮，旧一趟写「再来一次」。 */
export const livesText = (r) => (isV2(r) ? `干粮 ${r.rations ?? 0} 份` : `还能再来 ${r.retries} 次`);

export const END_NAME = { clear: "通关", fail: "本趟结束", quit: "已放弃" };
export const PLAY_TYPES = new Set(["start", "puzzle", "game", "defend", "elite", "odd", "boss"]);

export const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/** 按钮（k：列表里方向键能挑到）。 */
export const btn = (text, cls, on, k = true) => {
  const b = el("button", cls, text);
  b.type = "button";
  if (k) b.dataset.k = "1";
  b.addEventListener("click", (e) => {
    e.stopPropagation();
    on();
  });
  return b;
};

export function createJourneyUi(env) {
  const ctx = env.ctx;
  const send = (m) => ctx.send({ ...m, game: env.game });
  let sel = 0;
  let dropFor = null; // 三选一、棋摊：满了要先扔一张（{ kind, id }）
  let betFor = null; // 赌注：点了一格、这一格有诅咒可背，先问一页（格子 id）
  let pickRulesOpen = null; // 三选一底下折起来的规矩：点过开 / 关以后照点的来
  let serious = 0;
  let showLast = false;
  let handOpen = false; // 一关里题签上收成一行的卡展开着没有（整页常重画，记在这里）
  let teaShown = { key: "", at: 0 }; // 茶歇的进场动画哪一处、什么时候开始放的
  let teaSub = null;
  let failShown = ""; // 没过那一页：刚吃掉那份干粮的动画放过了没有（这一处、第几次）
  let endShown = 0; // 收尾手卷：哪一趟的大印已经盖过了（走完那一刻的时间） // 茶歇里点开了哪一样要挑卡的（"hone" 磨 / "drop" 去）
  let quitArmed = 0;
  let error = null;
  let errorAt = 0;
  // 地图那张纸（远山、路）：方向键挑格时不用重画
  let sheetCache = { key: "", svg: "" };
  /** 舆图上行人上一次站在哪（这一趟的种子 + 那一格）；walk：正在走的那一段（重画时接着走，不从头）。 */
  let walkerSeen = /** @type {{ seed: unknown, at: string | null } | null} */ (null);
  let walk = /** @type {{ key: string, t0: number, how: "walk" | "fade" } | null} */ (null);

  const data = () => env.data();
  const run = () => data()?.active ?? null;

  // ── 一趟里的选择 ─────────────────────────────

  /** 走到一格。这一格有赌注可下（底子）：先问一页（bet 是 true / false 时就是问过了）。 */
  /** @param {string} id @param {boolean | null} [bet] */
  function chooseNode(id, bet = null) {
    const r = run();
    if (!r || !choices(r).includes(id)) return;
    if (bet === null && wagerFor(r, id)) {
      betFor = id;
      sel = 0;
      ctx.render();
      return;
    }
    betFor = null;
    send({ type: "journey-choose", node: id, wager: bet === true });
  }

  function leaveBet() {
    betFor = null;
    sel = 0;
    ctx.render();
  }

  function pickCard(id, drop = null) {
    const r = run();
    if (!r || r.phase !== "pick") return;
    const c = id ? cardById(id) : null;
    if (c && !c.instant && r.cards.length >= 5 && !drop) {
      dropFor = { kind: "pick", id };
      ctx.render();
      return;
    }
    dropFor = null;
    send({ type: "journey-pick", id, drop });
  }

  function stallTake(id, drop = null) {
    const r = run();
    if (!r || r.phase !== "stall") return;
    if (id && r.cards.length + 2 > 5 && !drop) {
      dropFor = { kind: "stall", id };
      ctx.render();
      return;
    }
    dropFor = null;
    send({ type: "journey-stall", id, drop });
  }

  function quit() {
    const r = run();
    if (!r) return;
    const go = () => {
      quitArmed = 0;
      env.dropLevel();
      send({ type: "journey-quit" });
    };
    // 测试里先 armQuit 的：直接放弃
    if (Date.now() - quitArmed <= 4000) return go();
    // 放弃这一关 = 这一趟结束：页面那一层先问一句（和认输、作废新局一样的小笺）
    if (ctx.confirm) {
      ctx.confirm({ say: r.phase === "level" ? "放弃这一关？这一趟就结束了。" : "放弃这一趟？", yes: "放弃", no: "接着走", onYes: go });
      return;
    }
    // 没有页面那一层（单测）：点两次
    quitArmed = Date.now();
    ctx.render();
  }

  /** 插件推来新的一份以后：不在三选一、棋摊了就不再要扔牌；不在茶歇了就不看上一关。 */
  function sync() {
    const r = run();
    const d = data();
    if (d?.seriousMax !== undefined) serious = Math.min(serious, d.seriousMax);
    if (r && r.phase !== "pick" && r.phase !== "stall") dropFor = null;
    if (!r || r.phase !== "map" || (betFor && !choices(r).includes(betFor))) betFor = null;
    if (r?.phase !== "tea") {
      showLast = false;
      teaSub = null;
    }
  }

  function fail(why) {
    error = why;
    errorAt = Date.now();
    ctx.render();
  }

  // ── 列表 ─────────────────────────────

  /** 列表里（地图、三选一……）能按的那几个按钮，按顺序。 */
  const listButtons = () => Array.from(ctx.listBox.querySelectorAll("button:not([disabled])[data-k]"));

  /** 列表里的键：方向键挑、回车定、Esc 都不要（三选一）。回 true 吃掉了。 */
  function listKey(e) {
    const k = e.key;
    const r = run();
    const bs = listButtons();
    if (!bs.length) return false;
    if (k === "ArrowLeft" || k === "ArrowUp" || k === "ArrowRight" || k === "ArrowDown") {
      e.preventDefault();
      const d = k === "ArrowLeft" || k === "ArrowUp" ? -1 : 1;
      sel = (sel + d + bs.length) % bs.length;
      ctx.render();
      listButtons()[sel]?.focus();
      return true;
    }
    if (k === "Enter" || k === " ") {
      e.preventDefault();
      (listButtons()[sel] ?? bs[0]).click();
      return true;
    }
    if (k === "Escape" && betFor) {
      e.preventDefault();
      leaveBet();
      return true;
    }
    if (k === "Escape" && r?.phase === "pick") {
      e.preventDefault();
      pickCard(null);
      return true;
    }
    return false;
  }

  /** 棋盘的位置换成列表：没开、地图、三选一、茶歇、棋摊、没过、完了。 */
  /** 上一次画的是哪一页（阶段 + 走到哪），换页才把挑着的那一格滚进来。 */
  let lastPage = "";
  function renderList(box) {
    const keepFocus = box.contains(document.activeElement) ? listButtons().indexOf(document.activeElement) : -1;
    const keepScroll = box.scrollTop;
    box.textContent = "";
    box.classList.add("jr");
    box.classList.remove("jr-teahouse");
    //：和启蒙课表一样占棋盘那一整块、放不下就在里面滚。以前不给大小，内容比 #wrap 高时
    // 上下溢出：760 宽时关主卡压进上沿，窄窗口底下的图例、提示压着抽屉条
    const wrap = box.closest("#wrap");
    if (wrap) {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 10;
      box.style.width = `${Math.max(240, Math.min(wrap.clientWidth - 8, 56 * rem))}px`;
      box.style.height = `${Math.max(200, wrap.clientHeight - 8)}px`;
    }
    const r = run();
    const d = data();
    if (!d) {
      box.append(el("p", "pr-title", "游历"), el("p", "pr-note", "她在翻地图……"));
      return;
    }
    if (!d.open) {
      box.append(el("p", "pr-title", "游历"), el("p", "pr-note", "到「熟识」后开放游历。"));
      return;
    }
    if (!r) renderHome(box);
    else if (r.phase === "map" && betFor && choices(r).includes(betFor)) renderBet(box, r, betFor);
    else if (r.phase === "map") renderMap(box, r);
    else if (r.phase === "pick") renderPick(box, r);
    else if (r.phase === "tea") renderTea(box, r);
    else if (r.phase === "stall") renderStall(box, r);
    else if (r.phase === "failed") renderFailed(box, r);
    else if (r.phase === "end") renderEnd(box, r);
    else if (r.phase === "level") box.append(el("p", "pr-note", "她在摆题……"));
    const bs = listButtons();
    if (sel >= bs.length) sel = 0;
    bs.forEach((b, k) => b.classList.toggle("sel", k === sel));
    if (keepFocus >= 0) bs[Math.min(keepFocus, bs.length - 1)]?.focus({ preventScroll: true });
    // 放不下在里面滚：重画照旧停在原处；换了一页（进地图、走到下一层）时把挑着的那一格滚进来（窄窗口里「开局」在最底下）
    const page = r ? `${r.phase}|${r.at}|${betFor ?? ""}` : "home";
    box.scrollTop = page === lastPage ? keepScroll : 0;
    if (page !== lastPage) {
      lastPage = page;
      const b = bs[sel];
      if (b && box.scrollHeight > box.clientHeight + 1) {
        const d = b.getBoundingClientRect();
        const bb = box.getBoundingClientRect();
        if (d.bottom > bb.bottom - 8) box.scrollTop += d.bottom - bb.bottom + 24;
      }
    }
  }

  /**
   * 首页：一张小舆图代替说明段落——一排印是一趟的样子（开局 → 题、局 → 茶歇、棋摊 → 关主），底下三格行囊（规则卡、干粮、路数），
   * 再往下险途、「出发」；上一趟和最近几趟收成小签；这一种棋的规矩折起来，点开才看。
   */
  function renderHome(box) {
    const d = data();
    box.append(el("p", "pr-title", `游历 · ${env.title}`));
    // 刚走完一趟：顶上是这一趟的收尾手卷，入门的那排印和行囊不摆了（走过一趟就不用再看）
    if (d.last) return renderHomeAfter(box, d);
    // 一趟的路：六枚印一字排开，关主那枚大一号、朱底
    const route = el("div", "jr-route");
    route.setAttribute("role", "img");
    route.setAttribute("aria-label", "一趟 6 层：开局、几关题和局、茶歇、棋摊，顶上是她当关主");
    const STOPS = [
      ["start", "开局"],
      ["puzzle", "题"],
      ["game", "局"],
      ["tea", "茶歇"],
      ["stall", "棋摊"],
    ];
    for (const [type, cap] of STOPS) {
      const s = el("span", "jr-stop");
      s.dataset.type = type;
      // 印上的字已经说清是哪一层：叫法只在悬停（关主那枚下面照旧写「她」）
      s.title = cap;
      // 叫法那一行占着位置（印之间的连线按它排），看不见
      s.append(el("span", "jr-seal", SEAL[type]), el("small", "hush", cap));
      route.append(s);
    }
    const top = el("span", "jr-stop boss");
    const bs = el("span", "jr-seal");
    for (const ch of "关主") bs.append(el("span", "", ch));
    top.append(bs, el("small", "", "她"));
    route.append(top);
    box.append(route);
    const cap = el("p", "jr-route-cap", "6 层 · 约 20 分钟");
    cap.title = "一趟 15–30 分钟，能停，下回接着走";
    box.append(cap);
    // 行囊：一格一样，图在上、下面一行小字叫法（带数的写数），怎么用在悬停和旁边的「?」（读屏照旧念那一句）
    const pack = el("div", "jr-pack");
    const item = (icon, name, line, num) => {
      const s = el("div", "jr-pack-item");
      s.title = line;
      const i = el("span", "jr-pack-icon");
      i.append(icon);
      const b = el("b", "", name);
      if (num !== undefined) b.append(el("span", "num", String(num)));
      const q = el("span", "q", "?");
      q.setAttribute("aria-hidden", "true");
      b.append(q);
      s.append(i, b, el("small", "", line));
      pack.append(s);
    };
    const cardIcon = el("span", "jr-mini-cards");
    cardIcon.setAttribute("aria-hidden", "true");
    cardIcon.append(el("i"), el("i"), el("i"));
    item(cardIcon, "规则卡", "出发挑一张，过一关再拿一张");
    item(foodEl(RATIONS), "干粮", `${RATIONS} 份：输一关吃一份、重来；吃完到头`, RATIONS);
    const ways = waysOf(env.game);
    if (ways.length) {
      const seals = el("span", "jr-pack-ways");
      seals.setAttribute("aria-hidden", "true");
      for (const w of ways) seals.append(sealEl(w, true));
      item(seals, "路数", `同一路凑齐 ${WAY_NEED} 张成路，多一条规则`);
      seals.parentElement.parentElement.title = `${ways.map((w) => w.name).join("、")}：同一路凑齐 ${WAY_NEED} 张成路，多一条规则`;
    }
    box.append(pack);
    // 险途：打通一趟才开第 1 档，没开之前不摆
    seriousRow(box, d);
    box.append(btn("出发", "chip ink jr-go", () => send({ type: "journey-start", serious })));
    renderHomeTail(box, d);
  }

  /** 首页底下的险途一行（打通过才有）。 */
  function seriousRow(box, d) {
    if ((d.seriousMax ?? 0) <= 0) return;
    const row = el("div", "jr-serious");
    row.setAttribute("role", "radiogroup");
    row.setAttribute("aria-label", "险途几档");
    row.append(el("span", "lbl", "险途"));
    for (let n = 0; n <= d.seriousMax; n++) {
      const b = btn(n === 0 ? "没有" : `${n} 档`, `chip${n === serious ? " on" : ""}`, () => {
        serious = n;
        ctx.render();
      });
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", String(n === serious));
      row.append(b);
    }
    box.append(row);
    if (serious > 0) box.append(el("p", "pr-note jr-serious-note", `${serious} 档：${d.serious?.slice(1, serious + 1).join("")}`));
  }

  /**
   * 刚走完一趟的首页：一幅收尾手卷——一方大印（打通「通」朱底、到此为止「止」、放弃「歇」，头一次看时盖下去），
   * 一排印是这一趟走过的格（停在哪一格；没走到的几层是淡印），底下几枚小签：过了几关、用了多久、带过的卡、卡池多了哪几张（朱）。
   * 再往下险途、「再走一趟」，和平时一样的最近几趟、规矩。
   */
  function renderHomeAfter(box, d) {
    const last = d.last;
    const scroll = el("div", `jr-scroll ${last.why}`);
    scroll.setAttribute("role", "group");
    scroll.setAttribute("aria-label", `刚走完的这一趟：${END_NAME[last.why]}，到第 ${last.layer + 1} 层，过了 ${last.levels} 关，用了 ${last.minutes} 分钟`);
    const big = el("span", "jr-endseal", { clear: "通", fail: "止", quit: "歇" }[last.why] ?? "止");
    big.setAttribute("aria-hidden", "true");
    if (endShown !== last.at) {
      big.classList.add("press");
      endShown = last.at;
    }
    const head = el("div", "jr-scroll-head");
    head.append(big, el("b", "", END_NAME[last.why]));
    scroll.append(head);
    // 走过的格：path 是种类（start、puzzle……），最后一格是停下的那格；后面没走到的层画淡印，顶上关主
    const route = el("div", "jr-route jr-walked");
    route.setAttribute("aria-hidden", "true");
    const path = last.path ?? [];
    const LAYERS = 6;
    for (let l = 0; l < LAYERS; l++) {
      const type = path[l];
      const isTop = l === LAYERS - 1;
      const s = el("span", `jr-stop${isTop ? " boss" : ""}`);
      if (!type) s.classList.add("ghost");
      else if (l === path.length - 1 && last.why !== "clear") s.classList.add("stop");
      if (type) s.dataset.type = type;
      const seal = el("span", "jr-seal");
      if (isTop) for (const ch of "关主") seal.append(el("span", "", ch));
      else seal.textContent = SEAL[type] ?? "·";
      s.append(seal, el("small", "", isTop ? "关主" : type ? TYPE_NAME[type] ?? "" : ""));
      route.append(s);
    }
    scroll.append(route);
    const facts = el("div", "jr-scroll-facts");
    facts.append(el("span", "jr-tag", `过了 ${last.levels} 关`), el("span", "jr-tag", `${last.minutes} 分钟`));
    if (last.serious > 0) facts.append(el("span", "jr-tag", `险途 ${last.serious} 档`));
    scroll.append(facts);
    if (last.cards?.length) {
      const cards = el("div", "jr-scroll-cards");
      cards.append(el("small", "", "带着"));
      for (const id of last.cards) cards.append(el("span", "jr-tag", cardById(id)?.name ?? ""));
      scroll.append(cards);
    }
    if (last.unlocked?.length) {
      const got = el("div", "jr-scroll-cards got");
      got.append(el("small", "", "新卡入池"));
      for (const id of last.unlocked) got.append(el("span", "jr-tag hot", cardById(id)?.name ?? ""));
      scroll.append(got);
    }
    box.append(scroll);
    seriousRow(box, d);
    box.append(btn("再走一趟", "chip ink jr-go", () => send({ type: "journey-start", serious })));
    renderHomeTail(box, d, true);
  }

  /** 首页最底下：最近几趟一排小签、折起来的规矩、卡池几张。after：刚走完一趟（手卷里已经写了这一趟，最近几趟从第二趟起）。 */
  function renderHomeTail(box, d, after = false) {
    const h = (d.history ?? []).slice(after ? 1 : 0);
    if (h.length) {
      const log = el("div", "jr-log");
      const ul = el("ul", "jr-hist");
      ul.setAttribute("aria-label", after ? "之前几趟" : "最近几趟");
      for (const e of h) {
        const li = el("li", e.why === "clear" ? "clear" : "");
        li.title = `${END_NAME[e.why]} · 到第 ${e.layer + 1} 层 · 过了 ${e.levels} 关 · ${e.minutes} 分钟 · 关主「${env.boss(e.boss)?.name ?? ""}」`;
        li.append(el("b", "", `${e.layer + 1}`), el("small", "", `${e.minutes} 分`));
        li.setAttribute("aria-label", li.title);
        ul.append(li);
      }
      const row = el("div", "jr-hist-row");
      row.append(el("span", "lbl", after ? "之前几趟" : "最近几趟"), ul);
      log.append(row);
      box.append(log);
    }
    // 规矩：折起来
    const fold = el("details", "jr-fold");
    fold.append(el("summary", "", `${env.title}在游历里的规矩`), el("p", "pr-note jr-rule", env.homeRules));
    box.append(fold);
    box.append(el("p", "note jr-stats", `卡池 ${d.pool?.length ?? 0} 张 · 走完 ${d.stats?.walked ?? 0} 趟 · 打通 ${d.stats?.cleared ?? 0} 趟`));
  }

  /**
   * 地图：一张舆图。纸上几层淡墨远山，关主在最高那座山尖上（一枚大朱框印写名字）；
   * 每一格是路边一枚小印（一个字）、下面一行小字：走过的朱底、现在在的那格旁边一个戴斗笠的小人、能去的朱框（按钮）、没到的淡墨。
   * 走过的路一笔墨、能去的路淡墨、别的路淡墨点线。摆在哪、山和路怎么画在 sheet.js；这里管印、小人、键盘和读屏。
   * 放不下（窄窗口、矮窗口）就按最矮能看清的高度画，在棋盘那一块里滚（那一套）。
   */
  function renderMap(box, r) {
    const boss = env.boss(r.boss.id);
    const bossName = boss?.name ?? "";
    // 看了静帧定的：顶上以前三行（关主一句、这一趟背着什么、她带的路数）收成一排小签，
    // 细说明鼠标移上去（title）、或点一下签在下面露一行；底下的图例、「挑一格往上走」那两行不要了（键盘的说法挪进读屏的 aria-label）
    const top = el("div", "jr-boss jr-chips");
    const more = el("p", "jr-chip-more");
    more.hidden = true;
    const chips = el("div", "jr-chip-row");
    const full = [];
    const chip = (k, v, tip, hot = false) => {
      const c = el("button", hot ? "jr-chip hot" : "jr-chip");
      c.type = "button";
      c.title = tip;
      c.append(el("small", "", k), el("b", "", v));
      c.addEventListener("click", (e) => {
        e.stopPropagation();
        const same = !more.hidden && more.dataset.k === k;
        for (const x of chips.children) x.classList.toggle("on", !same && x === c);
        more.hidden = same;
        more.dataset.k = k;
        more.textContent = tip;
      });
      chips.append(c);
      full.push(`${k}${v}：${tip}`);
    };
    chip("关主", `「${bossName}」`, boss?.plain ?? "");
    // 关主定的规矩：这一趟你都背着（以前写「带着：」，读不出是关主带着还是你带着）
    for (const id of r.boss.rules) {
      const c = cardById(id);
      chip("背着", `「${c?.name ?? ""}」`, `${c?.kind === "curse" ? "诅咒：" : ""}${c?.text ?? ""}`, true);
    }
    // 关主带的路数（新规矩的一趟）：地图一开就亮出来，好挑克它的路数
    if (isV2(r) && boss?.way && WAYS[boss.way]) chip("她带", WAYS[boss.way].name, (boss.hand ?? []).map((h) => `「${h.name}」${h.note}`).join("；"), true);
    top.setAttribute("aria-label", full.join("。"));
    top.append(chips, more);
    box.append(top);
    const can = choices(r);
    const map = el("div", "jr-map skies");
    map.setAttribute("role", "group");
    map.setAttribute("aria-label", `游历地图：${r.map.layers.length} 层，顶上是关主「${bossName}」${can.length ? "。挑一格往上走：方向键挑、回车定" : ""}`);
    box.append(map);
    // 纸多大：宽是这一块的宽；高尽量让整张图在这一块里放得下（底下的图例、提示也算上），放不下按最矮的、在里面滚
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 10;
    const w = map.clientWidth || 480;
    const H = sheetHeights(rem, bossName);
    const bb = box.getBoundingClientRect();
    const mapTop = map.getBoundingClientRect().top - bb.top + box.scrollTop;
    const tail = 1.6 * rem;
    const room = (box.clientHeight || H.best) - mapTop - tail;
    let h = Math.max(H.min, Math.min(H.max, room));
    map.style.height = `${h}px`;
    // 段落的外边距之类算不准：量一下还溢出多少，再让掉（不低于最矮能看清的高）
    const over = box.scrollHeight - box.clientHeight;
    if (over > 0 && h > H.min) {
      h = Math.max(H.min, h - over);
      map.style.height = `${h}px`;
    }
    const lay = layoutSheet(r.map, { w, h, rem, bossName });
    /** @type {[string, string][]} */
    const walked = [];
    for (let k = 1; k < r.path.length; k++) walked.push([r.path[k - 1], r.path[k]]);
    const open = r.at ? can.map((id) => /** @type {[string, string]} */ ([r.at, id])) : [];
    const svgKey = `${w}|${h}|${rem}|${r.path.join(",")}|${r.at}|${can.join(",")}|${bossName}`;
    if (svgKey !== sheetCache.key) sheetCache = { key: svgKey, svg: sheetSvg(r.map, lay, { rem, walked, open, bossName }) };
    map.innerHTML = sheetCache.svg;
    const L = r.map.layers.length;
    // 每层的天（docs/board-games/gufeng-refs.md §5）：左边一列墨线小记号，提前看得到前面什么天；光影关着也画
    const skies = journeySkies(r.seed, r.game ?? env.game, L, r.serious ?? 0);
    const places = placeNames(r.seed, r.game ?? env.game, skies);
    // 印下面的字：和印同字的（题、局、守）不写；两个字的（开局、精英、茶歇、棋摊、奇遇、关主）只在头一趟写，走过一趟以后只留印（悬停有全名）
    const firstTrip = !data()?.history?.length;
    for (let l = 0; l < L; l++) {
      const ys = r.map.layers[l].map((n) => lay.pos[n.id]?.y).filter(Number.isFinite);
      if (!ys.length) continue;
      const mk = el("span", "jr-sky");
      mk.dataset.layer = String(l);
      mk.dataset.mark = markOf(skies[l]);
      mk.title = `第 ${l + 1} 层 · ${skyLabel(skies[l])}`;
      mk.setAttribute("aria-hidden", "true");
      mk.innerHTML = markSvg(mk.dataset.mark);
      mk.style.top = `${ys.reduce((a, y) => a + y, 0) / ys.length}px`;
      map.append(mk);
      // 这一层的地名（gufeng-refs.md §9.3）：从诗句里摘的两三个字，写在记号底下
      const name = places[l]?.place;
      if (name) {
        const pl = el("span", "jr-place", name);
        pl.dataset.layer = String(l);
        pl.setAttribute("aria-hidden", "true");
        pl.style.top = mk.style.top;
        mk.title = `第 ${l + 1} 层「${name}」 · ${skyLabel(skies[l])}`;
        map.append(pl);
      }
    }
    for (let l = 0; l < L; l++) {
      for (const n of r.map.layers[l]) {
        const p = lay.pos[n.id];
        const visited = r.path.includes(n.id);
        const here = r.at === n.id;
        const isOpen = can.includes(n.id);
        const isBoss = n.type === "boss";
        const label = TYPE_NAME[n.type];
        const state = here ? "（现在在这）" : visited ? "（走过）" : isOpen ? "（能走）" : "";
        const b = isOpen ? btn("", "jr-node open", () => chooseNode(n.id)) : el("span", "jr-node");
        b.dataset.id = n.id;
        b.dataset.type = n.type;
        if (visited) b.classList.add("done");
        if (here) b.classList.add("here");
        if (isBoss) b.classList.add("boss");
        if (n.type === "elite") b.classList.add("elite");
        const seal = el("span", "jr-seal");
        seal.setAttribute("aria-hidden", "true");
        for (const ch of isBoss ? [...(bossName || "主")] : [SEAL[n.type] ?? label[0]]) seal.append(el("span", "", ch));
        seal.style.rotate = `${p.rot}deg`;
        const capText = isBoss ? "关主" : label;
        const sealCh = isBoss ? "" : (SEAL[n.type] ?? label[0]);
        b.append(seal);
        if (capText !== sealCh && firstTrip) {
          const cap = el("span", "jr-cap", capText);
          cap.setAttribute("aria-hidden", "true");
          b.append(cap);
        }
        b.style.left = `${p.x}px`;
        b.style.top = `${p.y}px`;
        // 往上能到哪（以前窄窗口每格下面写一行「↑ 局 / 题」；现在路都画着，读屏照样念）
        const up = n.next.length && !isBoss ? `，往上到 ${n.next.map((id) => TYPE_NAME[/** @type {import("./map.js").MapNode} 连线只连图上有的格 */ (nodeById(r.map, id)).type]).join("、")}` : "";
        b.setAttribute("aria-label", `${l + 1} 层${places[l]?.place ? `「${places[l].place}」` : ""} ${isBoss ? `关主「${bossName}」` : label}${state}，${skyLabel(skies[l])}${up}`);
        b.title = `第 ${l + 1} 层 · ${isBoss ? `关主「${bossName}」` : label} · ${skyLabel(skies[l])}${here ? " · 现在在这" : visited ? " · 走过" : isOpen ? " · 能去（回车定）" : ""}`;
        if (!isOpen) {
          b.setAttribute("role", "img");
          // 点了还去不了的格：能去的那几格跳一下，告诉你从哪走
          b.addEventListener("click", () => {
            if (document.documentElement.dataset.motion === "off") return;
            for (const x of /** @type {NodeListOf<HTMLElement>} */ (map.querySelectorAll(".jr-node.open .jr-seal"))) x.animate([{ scale: "1" }, { scale: "1.22", offset: 0.4 }, { scale: "1" }], { duration: 420, easing: "ease-out" });
          });
        }
        map.append(b);
        // 还没出发时小人站在山脚（开局那格旁边）
        if (here || (!r.at && l === 0)) {
          // 现在在这：路边一个戴斗笠的小人（一笔墨），站在印的右边；贴着右边沿就站左边
          const fig = el("span", "jr-walker");
          fig.setAttribute("aria-hidden", "true");
          fig.innerHTML = WALKER;
          const spot = walkerSpot(lay, r.path.length - 1, r.path, p, w, rem);
          fig.style.left = `${spot.x}px`;
          fig.style.top = `${spot.y}px`;
          if (!spot.right) fig.classList.add("left");
          map.append(fig);
          if (here) walkTo(map, fig, r, lay, spot, w, rem);
        }
      }
    }
  }

  /**
   * 行人站在哪：路边、印的右边（站在走过来的那条路的另一边：路拐进印的侧边，能去的路从印顶上走）；贴着边就只能站里面。
   * k：path 里第几格（p 是它的位置）。
   */
  function walkerSpot(lay, k, path, p, w, rem) {
    const prev = k > 0 ? lay.pos[path[k - 1]] : null;
    const free = prev ? -entrySide(prev, p, w, rem) : 1;
    const right = p.x + 3.9 * rem > w ? false : p.x - 3.9 * rem < 0 ? true : free > 0;
    return { x: p.x + (right ? 1.75 : -1.75) * rem, y: p.y, right };
  }

  /**
   * 过了一格回到舆图：行人从上一格沿走过的那段路走到这一格（WALK_MS），那一段墨跟着从下往上描出来；
   * 「少」：行人在这一格淡出来；「关」：直接站着。只在舆图（phase map）上、刚好往前走了一格时播；
   * 同一格再画（重画）不重播，走到一半重画接着走。
   */
  function walkTo(map, fig, r, lay, spot, w, rem) {
    if (r.phase !== "map" || !r.at) return;
    const key = `${r.seed}|${r.at}`;
    const from = r.path.at(-2);
    const seen = walkerSeen;
    walkerSeen = { seed: r.seed, at: r.at };
    const m = motion();
    if (walk?.key !== key) {
      walk = null;
      if (m === "off" || !from || !seen || seen.seed !== r.seed || seen.at !== from) return;
      walk = { key, t0: performance.now(), how: m === "normal" ? "walk" : "fade" };
    }
    const dur = walk.how === "walk" ? WALK_MS : WALK_FADE_MS;
    const t = performance.now() - walk.t0;
    if (t >= dur || m === "off") return;
    // 播完了（或被跳到最后）：这一格算走到了，再画不重播
    const arrived = () => {
      if (walk?.key === key) walk.t0 = -Infinity;
    };
    if (walk.how === "fade") {
      const a = play(fig, [{ opacity: 0 }, { opacity: 0.88 }], { duration: dur, easing: "ease-out" });
      if (a) (a.id = "jr-walk", (a.currentTime = t), a.addEventListener("finish", arrived));
      return;
    }
    const seg = map.querySelector(`.jr-road.walked path[data-seg="${from}>${r.at}"]`);
    const bone = seg?.dataset.bone?.split(" ").map(Number);
    const fp = lay.pos[from];
    if (!seg || !bone || bone.length !== 6 || !fp) return;
    const start = walkerSpot(lay, r.path.length - 2, r.path, fp, w, rem);
    const q = (u) => {
      const v = 1 - u;
      return [v * v * bone[0] + 2 * v * u * bone[2] + u * u * bone[4], v * v * bone[1] + 2 * v * u * bone[3] + u * u * bone[5]];
    };
    // 从上一格旁边走上路、沿着路、走到这一格旁边：关键帧按走过的长短分，速度匀
    // 行人的定位点在它一侧（右边站的是左沿、左边站的是右沿）：走在路上时让它的身子居中压着路
    // 上一格站的那一边不一样时，起点换算成同一个身子的位置（行人宽 2.2rem，css/journey.css 的 .jr-walker）
    const mid = (spot.right ? -1.1 : 1.1) * rem;
    const sx = start.x + (start.right === spot.right ? 0 : (start.right ? 2.2 : -2.2) * rem);
    const pts = [[sx, start.y], ...[0, 0.25, 0.5, 0.75, 1].map((u) => [q(u)[0] + mid, q(u)[1]]), [spot.x, spot.y]];
    const lens = [0];
    for (let i = 1; i < pts.length; i++) lens.push(lens[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const total = lens.at(-1) || 1;
    // 站在印左边的行人是翻过来画的（scale: -1 1，transform 在它之后算）：横着挪的方向也要翻
    const flip = spot.right ? 1 : -1;
    const frames = pts.map(([x, y], i) => ({ transform: `translate(${((x - spot.x) * flip).toFixed(1)}px, ${(y - spot.y).toFixed(1)}px)`, offset: lens[i] / total }));
    const a = play(fig, frames, { duration: dur, easing: "cubic-bezier(0.45, 0, 0.4, 1)" });
    if (a) (a.id = "jr-walk", (a.currentTime = t), a.addEventListener("finish", arrived));
    // 那一段墨：一条沿骨架的笔画当遮罩，从下往上描（行人落在后面一点，像墨跟着脚印洇开）
    const svg = seg.ownerSVGElement;
    const NS = "http://www.w3.org/2000/svg";
    const mask = document.createElementNS(NS, "mask");
    mask.id = "jm-walk";
    mask.setAttribute("maskUnits", "userSpaceOnUse");
    const line = document.createElementNS(NS, "path");
    line.setAttribute("d", `M${bone[0]} ${bone[1]}Q${bone[2]} ${bone[3]} ${bone[4]} ${bone[5]}`);
    line.setAttribute("fill", "none");
    line.setAttribute("stroke", "#fff");
    line.setAttribute("stroke-width", String(1.2 * rem));
    line.setAttribute("pathLength", "1");
    line.setAttribute("stroke-dasharray", "1 1");
    mask.append(line);
    svg?.querySelector("defs")?.append(mask);
    seg.setAttribute("mask", "url(#jm-walk)");
    // 路上那一段占整趟走的中间那一截：上路前、下路后墨不动
    const on = lens[1] / total;
    const off = lens[pts.length - 2] / total;
    const ink = play(
      line,
      [
        { strokeDashoffset: 1, offset: 0 },
        { strokeDashoffset: 1, offset: on },
        { strokeDashoffset: 0, offset: off },
        { strokeDashoffset: 0, offset: 1 },
      ],
      { duration: dur, easing: "cubic-bezier(0.45, 0, 0.4, 1)", fill: "both" },
    );
    if (!ink) return (seg.removeAttribute("mask"), mask.remove());
    ink.id = "jr-walk-ink";
    ink.currentTime = t;
    const done = () => {
      seg.removeAttribute("mask");
      mask.remove();
    };
    ink.addEventListener("finish", done);
    ink.addEventListener("cancel", done);
  }

  /**
   * 一张卡。o.on：点了做什么（没有就是只给看的）；o.grade：磨到第几级（0 初 · 1 精 · 2 化）；o.up：卡底写「磨过以后：……」（底子；写的是下一级）。
   * 能磨的卡名字右边一枚小签「初 / 精 / 化」（精是朱底，化再套一圈白边）；磨不了的没有签。
   * 路数（新的一趟）：卡面右上一枚路数的印（一个字）；手上已经有这一路的卡是朱底，还没有的是墨框。
   */
  function cardBox(id, o = {}) {
    // 摆出来的卡都是卡表里有的 id
    const c = /** @type {import("./cards.js").Card} */ (cardById(id));
    const curse = c.kind === "curse";
    const r0 = run();
    const way = isV2(r0) && c.way ? WAYS[c.way] : null;
    // 旧一趟（v1）没有「初 / 精」：不画签
    const graded = !!c.fine && isV2(run());
    const grade = graded ? Math.min(maxGrade(id), o.grade ?? 0) : 0;
    const fine = grade > 0;
    const top = grade >= maxGrade(id);
    const saidNow = fine ? `${GRADES[grade]}：${gradeText(id, grade)}` : "";
    const b = btn("", `jr-card${curse ? " curse" : ""}${c.rare ? " rare" : ""}`, o.on ?? (() => {}), !!o.on);
    if (!o.on) b.disabled = true;
    // 卡上只留一句（text）；长说明（how）常和它是同一个意思，挪到悬停和侧边栏「带着的卡」展开以后
    const name = el("b", "jr-name", c.name);
    if (graded) {
      const g = el("span", `jr-grade${fine ? " fine" : ""}${grade >= 2 ? " top" : ""}`, GRADES[grade]);
      g.setAttribute("aria-hidden", "true");
      name.append(g);
    }
    b.append(el("span", "jr-kind", `${KIND_NAME[c.kind]}${c.rare ? " · 少见" : ""}${way ? ` · ${way.name}` : ""}${way && c.grows ? " · 会长" : ""}`), name, el("span", "jr-text", fine ? `${c.text} ${saidNow}` : c.text));
    if (c.also) b.append(el("span", "jr-text jr-also", c.also));
    if (way) {
      b.classList.add("way");
      b.append(sealEl(way, (wayCount(r0?.cards ?? [])[way.id] ?? 0) > 0));
    }
    if (o.up && graded && !top) {
      const up = el("span", "jr-up", `磨过以后（${GRADES[grade + 1]}）：`);
      up.append(el("i", "", gradeText(id, grade + 1)));
      // 能磨两次的（解局）：再写一句第三级
      if (grade + 2 <= maxGrade(id)) up.append(`　再磨（${GRADES[grade + 2]}）：`, el("i", "", gradeText(id, grade + 2)));
      b.append(up);
    }
    if (c.how) b.title = c.how;
    b.setAttribute("aria-label", `${curse ? "诅咒 " : ""}${c.name}${graded ? `（${GRADES[grade]}）` : ""}${way ? `，${way.name}这一路` : ""}：${c.text}${c.also ? ` ${c.also}` : ""}${fine ? ` ${saidNow}` : ""}${o.up && graded && !top ? ` 磨过以后（${GRADES[grade + 1]}）：${gradeText(id, grade + 1)}` : ""}`);
    return b;
  }

  const isFine = (r, id) => !!r.fine?.includes(id);
  /** 手上这张磨到第几级（run.js 的 gradeOf）。 */
  const gradeIn = (r, id) => gradeOf(r, id);

  /** 路数的印：一个字。on：朱底（手上有这一路的卡 / 侧边栏里成了路）；不然墨框。 */
  function sealEl(way, on) {
    const s = el("span", `jr-way${on ? " on" : ""}`, way.seal);
    s.setAttribute("aria-hidden", "true");
    return s;
  }

  /** 拿了这一张会成路的那一行：「拿「投石」：石阵 2 → 3，成路「石墙」——每盘开局……」。不会成路回 null。 */
  function comboLine(r, id) {
    const w = isV2(r) ? wouldMake(r.cards, id) : null;
    if (!w) return null;
    const way = WAYS[w];
    const p = el("p", "jr-combo", `拿「${/** @type {import("./cards.js").Card} */ (cardById(id)).name}」：`);
    p.append(el("b", "", `${way.name} ${WAY_NEED - 1} → ${WAY_NEED}，成路「${way.made.name}」`), `——${way.made.text}`);
    return p;
  }

  /**
   * 三选一（出发先挑一张 / 过关拿一张）：卡在棋盘那一块里居中摆大；底下「都不要」和一行按键。
   * 这几张已经定了、「初」能磨、路数怎么成路这些规矩折起来（头一趟的头一次打开着），不每次都摆。
   */
  function renderPick(box, r) {
    const node = r.passed.at(-1);
    const n = r.offer.cards.length;
    // 卡池小（头几趟的象棋、围棋）时能拿的早拿完了：照实写一句，一个按钮接着走，不摆一页空的让人挑
    if (!n) {
      box.append(el("p", "pr-title", node ? `过了${TYPE_NAME[node.type]}` : "拿一张"));
      const none = el("div", "jr-stage jr-pick");
      none.append(el("p", "jr-pick-none", "卡池里没有还能拿的卡了，接着往上走。走完几趟，卡池会添新的卡。"));
      const go = el("div", "jr-pick-foot");
      go.append(btn("接着走", "chip ink", () => pickCard(null)));
      none.append(go);
      return void box.append(none);
    }
    const these = `这${["", "一", "两", "三", "四"][n] ?? n}张`;
    // 出发那一次（底子）：还没上地图，先挑一张带上
    if (r.offer.start) box.append(el("p", "pr-title", "出发 · 先挑一张带上"));
    else box.append(el("p", "pr-title", node ? `过了${TYPE_NAME[node.type]} · 拿一张` : "拿一张"));
    if (dropFor) return renderDrop(box, r, (drop) => pickCard(dropFor.id, drop));
    const stage = el("div", "jr-stage jr-pick");
    if (r.offer.wager) {
      // 照真给的写：象棋、围棋卡池剩得少时给不足
      const rare = r.offer.cards.some((/** @type {string} */ id) => cardById(id)?.rare);
      stage.append(el("p", "jr-pick-won", n > 3 ? `赌注赢了：多一张可挑${rare ? "，里面有一张少见的" : ""}。` : `赌注赢了：卡池里能拿的都在这${rare ? "，里面有一张少见的" : ""}。`));
    }
    const row = el("div", "jr-cards");
    row.dataset.n = String(n);
    for (const id of r.offer.cards) row.append(cardBox(id, { on: () => pickCard(id), up: isV2(r) }));
    stage.append(row);
    // 哪一张拿了会成路：底下一行朱字
    for (const id of r.offer.cards) {
      const line = comboLine(r, id);
      if (line) stage.append(line);
    }
    const foot = el("div", "jr-pick-foot");
    foot.append(btn("都不要", "chip", () => pickCard(null)), el("span", "jr-keys", `带着 ${r.cards.length} / 5 张 · ←→ 挑 · 回车 拿 · Esc 都不要`));
    stage.append(foot);
    const ways = waysOf(env.game).length > 0 && isV2(r);
    // 棋袋的一趟：棋子换进袋里，不占卡位
    const most = `最多带 5 张${Array.isArray(r.bag) ? "（棋子进袋里，不占）" : ""}。`;
    const rules = r.offer.start
      ? `这一趟从这张卡起头，往后每过一关再拿一张，${most}${these}这一趟已经定了。名字旁边写「初」的卡，茶歇时能磨成「精」。${ways ? `右上的印是路数，同一路凑齐 ${WAY_NEED} 张成路。` : ""}`
      : `${these}这一趟已经定了，重来也是${these}；${most}${ways ? `同一路凑齐 ${WAY_NEED} 张成路。` : ""}`;
    const fold = el("details", "jr-fold");
    // 头一趟的头一次拿卡打开着；点过以后照点的来
    fold.open = pickRulesOpen ?? ((data()?.stats?.walked ?? 0) === 0 && (r.offer.start || r.passed.length <= 1));
    fold.addEventListener("toggle", () => {
      pickRulesOpen = fold.open;
    });
    fold.append(el("summary", "", "挑卡的规矩"), el("p", "pr-note jr-rule", rules));
    stage.append(fold);
    box.append(stage);
  }

  /**
   * 赌注（底子）：点了一格、这一格有诅咒可背，进关前问一页。默认停在「不赌，直接进」；Esc 回地图。
   * 中间那张诅咒，左右两枚签：过了三选一变四选一、必有少见的；输了照常吃一份干粮；底下一行小字：只管这一关。
   */
  function renderBet(box, r, id) {
    const node = nodeById(r.map, id);
    const curse = wagerFor(r, id);
    box.append(el("p", "pr-title", `${env.levelName(node)} · 下不下赌注`));
    const stage = el("div", "jr-stage jr-bet-stage");
    stage.append(el("p", "jr-bet-ask", "多背这一张诅咒，和她赌一把？"));
    const row = el("div", "jr-wager");
    const slip = (cls, head, icon, big, small) => {
      const s = el("div", `jr-slip ${cls}`);
      const i = el("span", "jr-slip-icon");
      i.append(icon);
      s.append(el("span", "jr-slip-head", head), i, el("b", "", big), el("small", "", small));
      return s;
    };
    const four = el("span", "jr-mini-cards four");
    four.setAttribute("aria-hidden", "true");
    four.append(el("i"), el("i"), el("i"), el("i"));
    const rations = r.rations ?? 0;
    row.append(
      slip("win", "过关", four, "四选一", "必有一张少见的"),
      cardBox(curse),
      slip("lose", "未过", foodEl(rations), "照常吃一份干粮", `现在 ${rations} 份`),
    );
    stage.append(row);
    stage.append(el("p", "jr-bet-only", "只管这一关，过了就放下"));
    const acts = el("div", "jr-row jr-bet-acts");
    acts.append(btn("不赌，直接进", "chip ink", () => chooseNode(id, false)), btn("下赌注", "chip jr-bet", () => chooseNode(id, true)), btn("回地图", "chip", leaveBet));
    stage.append(acts);
    stage.append(el("p", "jr-keys", "哪一张诅咒这一趟已经定了 · ←→ 挑 · 回车 定 · Esc 回地图"));
    box.append(stage);
  }

  function renderDrop(box, r, done) {
    box.append(el("p", "pr-note", "已带满 5 张：先弃一张。"));
    const row = el("div", "jr-cards small");
    for (const id of r.cards) row.append(cardBox(id, { on: () => done(id), grade: gradeIn(r, id) }));
    box.append(row);
    box.append(
      btn("取消", "chip", () => {
        dropFor = null;
        ctx.render();
      }),
    );
  }

  /**
   * 茶歇（底子）：纸上几滴墨，墨里是茶室（teaArt）；前面一张小茶桌摆四样，一样一枚签——补干粮、讨悔棋、磨一张卡、去一张卡。
   * 磨、去要挑卡：点了签才把卡摆出来（teaSub），「回茶桌」收起。也可以什么都不要。
   */
  function renderTea2(box, r) {
    box.classList.add("jr-teahouse");
    box.append(teaArt(teaRoomFor(r.seed, r.at)));
    const head = el("div", "jr-tea-head");
    head.append(el("p", "pr-title", "茶歇"), el("p", "jr-tea-sub", "不下棋，坐下歇歇脚。挑一样带走。"));
    box.append(head);
    const n = r.rations ?? 0;
    const can = honable(r);
    if (teaSub === "hone" && can.length) return renderTeaCards(box, r, "hone", can);
    if (teaSub === "drop" && r.cards.length) return renderTeaCards(box, r, "drop", r.cards);
    teaSub = null;
    const grid = el("div", "jr-tea");
    /** 一枚签：左边一个大字，右边名字和一行小字；off 时只给看（写为什么不行）。 */
    const slip = (glyph, title, line, on, off) => {
      const s = el("section");
      s.setAttribute("aria-label", title);
      const g = el("span", "jr-tea-glyph", glyph);
      g.setAttribute("aria-hidden", "true");
      const body = el("div", "jr-tea-body");
      body.append(el("h4", "", title), line);
      if (off) {
        s.classList.add("off");
        body.append(el("p", "jr-tea-off", off));
        s.append(g, body);
      } else {
        const b = btn("", "jr-tea-slip", on);
        b.setAttribute("aria-label", `${title}：${line.textContent.trim()}`);
        b.append(g, body);
        s.append(b);
      }
      grid.append(s);
    };
    const food = el("p", "");
    food.append(foodEl(n), ` 现在 ${n} 份，最多 ${RATIONS} 份`);
    slip("粮", "补一份干粮", food, () => send({ type: "journey-tea", ration: true }), n >= RATIONS ? "干粮是满的，不用补。" : null);
    slip("悔", "讨一次悔棋", el("p", "", "这一趟多一次悔棋，哪一关用都行"), () => send({ type: "journey-tea", undo: true }), (r.undos ?? 0) > 0 ? "已经讨过一次，还没用。" : null);
    const cant = r.cards.filter((id) => !can.includes(id) && !isFine(r, id));
    slip(
      "磨",
      "磨一张卡",
      el("p", "", can.length ? `能磨 ${can.length} 张 · 初 → 精` : "初 → 精，这一趟里一直算"),
      () => {
        teaSub = "hone";
        sel = 0;
        ctx.render();
      },
      can.length ? null : r.cards.some((id) => isFine(r, id)) && !cant.length ? "手上的卡都已磨过。" : "手上没有能磨的卡。",
    );
    slip(
      "去",
      "去一张卡",
      el("p", "", r.cards.length ? `手上 ${r.cards.length} 张 · 腾位置、甩诅咒` : "腾个位置，或者甩掉诅咒"),
      () => {
        teaSub = "drop";
        sel = 0;
        ctx.render();
      },
      r.cards.length ? null : "手上没有卡。",
    );
    box.append(grid);
    const acts = el("div", "jr-row");
    if (r.lastBoard)
      acts.append(
        btn("看上一关", "chip", () => {
          showLast = true;
          ctx.render();
        }),
      );
    acts.append(btn("什么都不要", "chip", () => send({ type: "journey-tea", pass: true })));
    box.append(acts);
    box.append(el("p", "note jr-tea-keys", "←→ 挑 · 回车 定"));
  }

  /** 茶歇里点开「磨一张卡」「去一张卡」：把能挑的卡摆出来，挑一张；「回茶桌」收起。 */
  function renderTeaCards(box, r, kind, ids) {
    const hone = kind === "hone";
    const panel = el("section", "jr-tea-pick");
    panel.setAttribute("aria-label", hone ? "磨一张卡" : "去一张卡");
    panel.append(el("h4", "", hone ? "磨一张卡" : "去一张卡"), el("p", "", hone ? "初 → 精，这一趟里一直算。有的卡还能再磨一次到「化」。" : "腾个位置，或者甩掉诅咒。"));
    const row = el("div", `jr-cards${hone ? "" : " small"}`);
    for (const id of ids)
      row.append(cardBox(id, hone ? { on: () => send({ type: "journey-tea", hone: id }), up: true, grade: gradeIn(r, id) } : { on: () => send({ type: "journey-tea", drop: id }), grade: gradeIn(r, id) }));
    panel.append(row);
    if (hone) {
      const cant = r.cards.filter((id) => !ids.includes(id) && !isFine(r, id));
      if (cant.length) panel.append(el("p", "", `${cant.map((id) => `「${cardById(id)?.name}」`).join("")}不能磨。`));
    }
    box.append(panel);
    const acts = el("div", "jr-row");
    acts.append(
      btn("回茶桌", "chip", () => {
        teaSub = null;
        sel = 0;
        ctx.render();
      }),
    );
    box.append(acts);
    box.append(el("p", "note jr-tea-keys", hone ? "←→ 挑 · 回车 定。磨过的卡名字旁边那枚签从「初」变成朱底的「精」。" : "←→ 挑 · 回车 定"));
  }

  /**
   * 茶歇的底：纸上溅开几滴墨，墨里透出茶室（TEA_ROOMS 里挑一张）。墨的边是噪声扰过的圆再糊一点，像墨在纸上洇开；
   * 外圈一道更淡的墨晕。图用正片叠底贴在纸上，纸纹照样透出来；图没加载出来时墨里是一层淡墨。
   */
  function teaArt(room) {
    const art = el("div", "jr-tea-art");
    art.setAttribute("aria-hidden", "true");
    art.dataset.room = room.src;
    const r0 = run();
    art.innerHTML = teaArtSvg(room, teaHash(r0?.seed, `${r0?.at ?? ""}~ink`));
    // 进场动画只放一次：这一页（这一处茶歇）头一次画时起算；放的中途重画（挑签、插件推来新的一份）接着放，不从头来
    const r = run();
    const key = `${r?.seed}|${r?.at}`;
    const now = performance.now();
    if (teaShown.key !== key) teaShown = { key, at: now };
    const passed = now - teaShown.at;
    if (passed < TEA_INTRO_MS) {
      art.classList.add("intro");
      art.style.setProperty("--el", `${Math.round(passed)}ms`);
    }
    return art;
  }

  function renderTea(box, r) {
    if (isV2(r)) return renderTea2(box, r);
    box.append(el("p", "pr-title", "茶歇"));
    box.append(el("p", "pr-note", "不下棋。二选一："));
    box.append(btn("多一次「再来一次」", "chip ink", () => send({ type: "journey-tea", retry: true })));
    if (r.cards.length) {
      box.append(el("div", "lbl", "或者去掉一张"));
      const row = el("div", "jr-cards small");
      for (const id of r.cards) row.append(cardBox(id, { on: () => send({ type: "journey-tea", drop: id }) }));
      box.append(row);
    }
    if (r.lastBoard)
      box.append(
        btn("看上一关", "chip", () => {
          showLast = true;
          ctx.render();
        }),
      );
  }

  function renderStall(box, r) {
    box.append(el("p", "pr-title", "棋摊"));
    if (dropFor) return renderDrop(box, r, (drop) => stallTake(dropFor.id, drop));
    if (!r.offer.curse) {
      box.append(el("p", "pr-note", "摊子空着。"));
      box.append(btn("离开", "chip ink", () => stallTake(null)));
      return;
    }
    box.append(el("p", "pr-note", "拿这张诅咒，换你挑的一张："));
    const row = el("div", "jr-cards");
    row.append(cardBox(r.offer.curse));
    box.append(row);
    const row2 = el("div", "jr-cards");
    for (const id of r.offer.choices) row2.append(cardBox(id, { on: () => stallTake(id) }));
    box.append(row2);
    box.append(btn("不换", "chip", () => stallTake(null)));
  }

  function renderFailed(box, r) {
    box.append(el("p", "pr-title", "这一关没过"));
    if (isV2(r)) {
      // 干粮在输的那一下已经吃了：大大地画出来，刚吃掉的那一份淡下去（只在头一次画这一页时）
      const n = r.rations ?? 0;
      const lose = el("div", "jr-lose");
      const food = foodEl(n);
      food.classList.add("big");
      const eaten = food.children[n];
      const key = `${r.seed}|${r.at}|${r.level?.attempt ?? 0}`;
      if (eaten && failShown !== key) eaten.classList.add("eaten");
      failShown = key;
      lose.append(food, el("p", "jr-lose-line", `吃了一份干粮 · 还剩 ${n} 份`));
      box.append(lose);
      const chips = el("div", "jr-lose-chips");
      if (r.level) chips.append(el("span", "jr-tag", env.levelName(nodeById(r.map, r.level.node))));
      chips.append(el("span", "jr-tag", r.level?.spec.type === "puzzle" ? "从头来 · 题不换" : "从头来 · 她还是那样下"));
      if (r.level?.wager) chips.append(el("span", "jr-tag hot", `赌注「${cardById(r.level.wager)?.name}」还背着`));
      box.append(chips);
      if (n === 1) box.append(el("p", "jr-lose-warn", "再输一关，本趟结束。"));
      const acts = el("div", "jr-row jr-lose-acts");
      acts.append(
        btn("重来这一关", `chip ink${n === 1 ? " last" : ""}`, () => {
          env.dropLevel();
          send({ type: "journey-retry" });
        }),
        btn("到此为止", "chip", () => send({ type: "journey-quit" })),
      );
      box.append(acts);
      return;
    }
    box.append(el("p", "pr-note", `${r.level ? env.levelName(nodeById(r.map, r.level.node)) : ""}没过。还有 ${r.retries} 次「再来一次」：这一关从头来，${r.level?.spec.type === "puzzle" ? "题不换" : "她还是那样下"}。`));
    box.append(
      btn(`再来一次（还剩 ${r.retries} 次）`, "chip ink", () => {
        env.dropLevel();
        send({ type: "journey-retry" });
      }),
    );
    box.append(btn("到此为止", "chip", () => send({ type: "journey-quit" })));
  }

  function renderEnd(box, r) {
    box.append(el("p", "pr-title", END_NAME[r.end?.why] ?? "结束"));
  }

  // ── 侧边栏「游历」页的共用块 ─────────────────────────────

  /** 没有在走的一趟：刚完的那一趟、或者一句说明。回 true 画了（调用的不用再画）。 */
  function renderIdle(box, sayBox) {
    const r = run();
    const last = data()?.last ?? null;
    if (r) return false;
    if (last) {
      box.append(el("div", "e", `这一趟 · ${END_NAME[last.why]}`));
      box.append(el("p", "pr-ask", `到第 ${last.layer + 1} 层，过了 ${last.levels} 关，用了 ${last.minutes} 分钟。`));
      if (last.cards?.length) box.append(el("p", "pr-rule", `带着：${last.cards.map((id) => `「${cardById(id)?.name}」`).join("")}`));
      if (last.unlocked?.length) box.append(el("p", "pr-rule", `卡池多了：${last.unlocked.map((id) => `「${cardById(id)?.name}」`).join("")}`));
    } else {
      box.append(el("div", "e", "游历"));
      box.append(el("p", "pr-rule", env.bossNote));
    }
    sayBox(box);
    return true;
  }

  /** 这一关（或者这一趟）起作用的卡；新的一趟上面先写一行干粮。 */
  /**
   * 带着的卡。folded（一关里）：干粮已经写在笺头下面那一行，这里不写；卡收成一行「这一关的卡　落石 初、投石 初……」，
   * 点「展开」才是按路数排的整张单子（展开没有记在 handOpen，整页重画以后照样开着）；一张卡都没有就不写这一块。
   */
  function renderHand(box, r, { folded = false } = {}) {
    const cards = activeCards(r);
    if (isV2(r) && r.phase !== "end" && !folded) {
      const p = el("p", "jr-foodline", "干粮 ");
      p.append(foodEl(r.rations ?? 0), ` ${r.rations ?? 0} 份`);
      p.title = "输一关吃一份、这一关从头再来；吃完了这一趟到头。茶歇能补一份。";
      box.append(p);
    }
    if (folded) {
      if (!cards.length) return;
      const line = el("div", `jr-cardsline${handOpen ? " open" : ""}`);
      const names = cards.map((id) => {
        const c = cardById(id);
        if (!c) return "";
        const gr = r.cards.includes(id) && c.fine ? gradeIn(r, id) : 0;
        return `${c.name}${c.fine && r.cards.includes(id) && isV2(r) ? ` ${GRADES[gr]}` : ""}`;
      });
      const sum = el("span", "jr-cardsline-text");
      sum.append(el("span", "lbl", "这一关的卡"), names.filter(Boolean).join("、"));
      const tog = el("button", "jr-cardsline-btn", handOpen ? "收起" : "展开");
      tog.type = "button";
      tog.setAttribute("aria-expanded", String(handOpen));
      tog.addEventListener("click", (e) => {
        e.stopPropagation();
        handOpen = !handOpen;
        ctx.render();
      });
      line.append(sum, tog);
      box.append(line);
      if (!handOpen) return;
    } else box.append(el("div", "lbl", r.phase === "level" ? "这一关的卡" : "带着的卡"));
    if (!cards.length) box.append(el("p", "note", "没有。"));
    else {
      // 路数（新的一趟、这种棋分了路数）：手上的卡按路数排，每一路写凑到几张、成了路写那条规则；不归路数的、关主带的、赌注排在最后
      const count = isV2(r) ? wayCount(r.cards) : {};
      const ways = waysOf(env.game).filter((w) => count[w.id]);
      const groups = [...ways.map((w) => ({ way: w, ids: cards.filter((id) => r.cards.includes(id) && wayOf(id) === w.id) })), { way: null, ids: cards.filter((id) => !r.cards.includes(id) || !ways.some((w) => w.id === wayOf(id))) }];
      for (const g of groups) {
        if (!g.ids.length) continue;
        if (g.way) {
          const n = count[g.way.id];
          const made = n >= WAY_NEED;
          const h = el("div", `jr-wayhead${made ? " made" : ""}`);
          h.append(sealEl(g.way, made), el("b", "", g.way.name), el("small", "", made ? `成路「${g.way.made.name}」` : `${n} / ${WAY_NEED}${n === WAY_NEED - 1 ? `　再一张成路「${g.way.made.name}」` : ""}`));
          box.append(h);
          if (made) box.append(el("p", "jr-made", `${g.way.made.name}：${g.way.made.text}`));
        } else if (ways.length) box.append(el("div", "jr-wayhead", "不归路数的"));
        // 一张卡一枚小签（名字 + 初 / 精），点一下底下露出这一张的说明，再点收起；诅咒是朱色虚框
        const ul = el("ul", "jr-hand-chips");
        const more = el("p", "jr-hand-more");
        more.hidden = true;
        for (const id of g.ids) {
          const c = cardById(id);
          if (!c) continue;
          const li = el("li", c.kind === "curse" ? "curse" : "");
          const gr = r.cards.includes(id) && c.fine ? gradeIn(r, id) : 0;
          const grade = c.fine && r.cards.includes(id) && isV2(r) ? ` ${GRADES[gr]}` : "";
          const say = `${c.kind === "curse" ? "诅咒 · " : ""}${gr ? `${gradeText(id, gr)} ` : ""}${c.text}${c.also ? ` ${c.also}` : ""}${c.how ? ` ${c.how}` : ""}`;
          const tag = el("button", "jr-hand-tag");
          tag.type = "button";
          tag.append(el("b", "", `${c.name}${grade}`));
          let note = "";
          if (!r.cards.includes(id)) note = id === r.level?.wager ? "这一关的赌注" : id === "undo" && (r.undos ?? 0) > 0 ? "茶歇讨的，用一次就没了" : "关主带的";
          // 蓄势：攒着几颗
          else if (id === "charge" && isV2(r)) note = `攒着 ${r.level?.charge ?? r.charge ?? 0} 颗，最多 ${CHARGE_MAX} 颗`;
          if (note) tag.append(el("small", "", `（${note}）`));
          tag.title = say;
          tag.setAttribute("aria-label", `${c.name}${grade}${note ? `，${note}` : ""}：${say}`);
          tag.addEventListener("click", (e) => {
            e.stopPropagation();
            const same = !more.hidden && more.dataset.id === id;
            for (const x of ul.querySelectorAll(".jr-hand-tag")) x.classList.toggle("on", !same && x === tag);
            more.hidden = same;
            more.dataset.id = id;
            more.textContent = `${c.name}：${say}`;
          });
          li.append(tag);
          ul.append(li);
        }
        box.append(ul, more);
      }
    }
  }

  /** 页底：放弃、复盘券、出错的那一句。 */
  function renderFoot(box, r) {
    if (r.phase === "level" || r.phase === "map") {
      const q = btn(!ctx.confirm && Date.now() - quitArmed < 4000 ? "放弃？这一趟就结束了" : r.phase === "level" ? "放弃这一关" : "放弃这一趟", "chip jr-quit", quit, false);
      box.append(q);
    }
    if (r.phase === "pick" && r.cards.includes("review") && r.lastBoard) box.append(btn("请她讲这一关", "chip", () => send({ type: "journey-review" }), false));
    if (error && Date.now() - errorAt < 8000) box.append(el("p", "note warn", error));
  }

  return {
    send,
    sync,
    fail,
    listKey,
    listButtons,
    renderList,
    renderIdle,
    renderHand,
    renderFoot,
    chooseNode,
    pickCard,
    stallTake,
    quit,
    get showLast() {
      return showLast;
    },
    set showLast(v) {
      showLast = v;
    },
    get serious() {
      return serious;
    },
    set serious(v) {
      serious = v;
    },
    armQuit() {
      quitArmed = Date.now();
    },
  };
}
