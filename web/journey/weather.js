// @ts-check
// 游历的天气（docs/board-games/gufeng-refs.md §5 第一步「只管氛围」）：一趟从白天走到夜里，每层一个天气，
// 都从这一趟的种子算（不另存，重进同一趟是同一套）。和实际的时间、天气没关系，不要天气权限。不碰 DOM，插件那一半也用。
//
// 天气的叫法用 Cirra 的那一套（clear · cloudy · fog · drizzle · rain · storm · snow），光照层的 weatherOf 认得
// （fog 当阴、drizzle 当雨）；这里多分两种是给舆图上的记号和她说话用。只改光和记号，不改棋的规矩。

import { rng, salt } from "./cards.js";

/** 每层的时辰（光照层的 phase：0 白天 … 1 夜里）：白天 · 白天 · 黄昏 1 · 黄昏 2 · 黄昏 3 · 夜里。关主那层总在夜里。 */
export const LAYER_PHASE = Object.freeze([0, 0, 0.25, 0.5, 0.75, 1]);

/**
 * 三种棋各一个母题（天气随机一点、和难度挂钩，前几层默认晴天）。ladder：这个母题会有的天气，从轻到重；
 * lean：往重里走得多快（雪这个母题档少、要多下一点雪）；mid：关主层以前最重到第几档（险途 4 档起再重一档）；boss：关主层至少从第几档起（雷雨夜、雪夜这种母题的「收尾」）。
 */
export const MOTIFS = Object.freeze({
  // 山路：晴、阴、雾，后面偶尔下雨
  gomoku: { name: "山路", ladder: ["clear", "cloudy", "fog", "drizzle", "rain"], mid: 3, boss: 2 },
  // 雪：晴、阴，后面下雪
  go: { name: "雪", ladder: ["clear", "cloudy", "fog", "snow"], mid: 3, boss: 3, lean: 1.3 },
  // 冷雨的战场：晴、阴，后面下雨、雷雨
  xiangqi: { name: "冷雨的战场", ladder: ["clear", "cloudy", "drizzle", "rain", "storm"], mid: 3, boss: 3 },
});

/**
 * 大风：叠在那一层的天气上（晴、阴、雨、雪都行），只管氛围——树影摇得大、有风声、她说话时知道。
 * 和天气分开抽（另一个种子），加了大风不挪动原来每层的天气；开头那几层晴天不刮（clearLayers）。
 */
export const GALE_CHANCE = Object.freeze({ gomoku: 0.3, go: 0.25, xiangqi: 0.35 });

/** 险途几档时开头几层一定是晴天：没有险途 2 层、1–2 档 1 层、3 档起不保。 */
export const clearLayers = (serious = 0) => (serious <= 0 ? 2 : serious <= 2 ? 1 : 0);

/**
 * 这一趟每层的天：回 [{ phase, kind }]（第 0 层开局 … 最后一层关主），长度是 layers。纯函数：同一个种子、同一种棋、同一档险途回的一样。
 * 开头 clearLayers(serious) 层晴天；往后按层数往重里走，险途越高走得越快、越重；每层再抖一下（±1 档，偶尔 ±2），
 * 所以不一定一路变重，但不会比上一层轻两档以上；关主层不轻于 MOTIFS[game].boss 那一档，险途高时更常到最重的那一档。
 * @param {number} seed 这一趟的种子（run.seed）
 * @param {string} game gomoku · go · xiangqi（不认得的当五子棋）
 * @param {number} [layers] 几层（默认 6）
 * @param {number} [serious] 险途几档（0–5，默认 0）
 */
export function journeySkies(seed, game, layers = LAYER_PHASE.length, serious = 0) {
  const m = MOTIFS[game] ?? MOTIFS.gomoku;
  const top = m.ladder.length - 1;
  const sv = Math.max(0, Math.min(5, Math.floor(Number(serious) || 0)));
  const r = rng(salt(seed >>> 0, `weather:${game}`));
  const rw = rng(salt(seed >>> 0, `gale:${game}`));
  const galeP = GALE_CHANCE[game] ?? GALE_CHANCE.gomoku;
  const calm = Math.min(clearLayers(sv), layers - 1);
  const out = [];
  let prev = 0;
  for (let l = 0; l < layers; l++) {
    const last = l === layers - 1;
    // 每层都抽同样几次（哪怕这一层用不上），这样改某一层的规矩不会挪动别的层
    const a = r();
    const b = r();
    let k;
    if (l < calm) k = 0;
    else if (last) k = Math.max(m.boss, a < 0.35 + 0.12 * sv ? top : top - 1);
    else {
      // 走到哪一档（0…top）：层数越往后越重，险途越高越重
      const t = (l - calm + 1) / Math.max(1, layers - 1 - calm);
      const base = t * top * (0.55 + 0.09 * sv) * (m.lean ?? 1);
      const jitter = a < 0.15 ? -2 : a < 0.4 ? -1 : a < 0.7 ? 0 : a < 0.92 ? 1 : 2;
      k = Math.round(base + jitter * (0.6 + 0.4 * b));
      k = Math.max(prev - 1, Math.min(Math.min(top, m.mid + (sv >= 4 ? 1 : 0)), Math.max(0, k)));
    }
    prev = k;
    const sky = { phase: last ? 1 : LAYER_PHASE[Math.min(l, LAYER_PHASE.length - 2)], kind: m.ladder[k] };
    // 每层都抽一次（同上，改一层不挪别的层）；刮大风的层带 wind: true，不刮的不带这一项
    if (rw() < galeP && l >= calm) sky.wind = true;
    out.push(sky);
  }
  return out;
}

/** 这一趟现在在第几层（0 起）：正在下的那一关、不然是站着的那一格；还没出发算第 0 层。run 是 run.js 的那一份（或页面收到的）。 */
export function layerOfRun(run) {
  const id = run?.level?.node ?? run?.at ?? null;
  const l = id ? Number(String(id).split("-")[0]) : 0;
  return Number.isFinite(l) && l >= 0 ? l : 0;
}

/** 这一趟现在的天（{ phase, kind }）；没有这一趟回 null。 */
export function skyOfRun(run) {
  if (!run || !run.map) return null;
  const list = journeySkies(run.seed, run.game ?? "gomoku", run.map.layers.length, run.serious ?? 0);
  return list[Math.min(layerOfRun(run), list.length - 1)];
}

/**
 * 舆图上画哪个记号：sun 日 · cloud 云 · fog 雾 · rain 雨 · storm 雷雨 · snow 雪 · moon 月（夜里晴、阴）· moonfog 月下起雾；
 * 晴、阴刮大风时 wind 风（下雨下雪、起雾时照那种天画，大风写在小字里）。
 */
export function markOf(sky) {
  const night = sky.phase >= 1;
  if (sky.wind && (sky.kind === "clear" || sky.kind === "cloudy" || !sky.kind)) return "wind";
  switch (sky.kind) {
    case "drizzle":
    case "rain":
      return "rain";
    case "storm":
      return "storm";
    case "snow":
      return "snow";
    case "fog":
      return night ? "moonfog" : "fog";
    case "cloudy":
      return night ? "moon" : "cloud";
    default:
      return night ? "moon" : "sun";
  }
}

const KIND_NAME = { clear: "晴", cloudy: "阴", fog: "雾", drizzle: "小雨", rain: "雨", storm: "雷雨", snow: "雪" };
const timeName = (phase) => (phase <= 0 ? "白天" : phase >= 1 ? "夜里" : "黄昏");

/** 记号旁边的小字、读屏念的：「白天 · 晴」「夜里 · 雷雨」「黄昏 · 雨 · 大风」。 */
export const skyLabel = (sky) => `${timeName(sky.phase)} · ${KIND_NAME[sky.kind] ?? "晴"}${sky.wind ? " · 大风" : ""}`;

const KIND_SAY = { clear: "天晴着", cloudy: "天阴着", fog: "起了雾", drizzle: "下着小雨", rain: "下着雨", storm: "下着雷雨", snow: "下着雪" };
const TIME_SAY = [
  [0, "还是白天"],
  [0.25, "太阳偏西了"],
  [0.5, "到了黄昏"],
  [0.75, "天快黑了"],
  [1, "已经入夜"],
];

/** 给模型的事实里那一句：「这一程下着雨，天快黑了」。是游历里的天，不是窗外实际的。 */
export function skyFact(sky) {
  const t = TIME_SAY.findLast(([p]) => sky.phase >= p)?.[1] ?? TIME_SAY[0][1];
  return `这一程${KIND_SAY[sky.kind] ?? KIND_SAY.clear}${sky.wind ? "，刮着大风" : ""}，${t}`;
}

const CLOUD_UP = "M6.5 13h11a3.4 3.4 0 0 0 .3-6.8 5 5 0 0 0-9.5-1.3A3.8 3.8 0 0 0 6.5 13Z";
/** 舆图上的记号（墨线，24 × 24，currentColor）：markOf 回的那几种。 */
const MARK_PATH = {
  sun: '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.6v2.6M12 18.8v2.6M2.6 12h2.6M18.8 12h2.6M5.4 5.4l1.8 1.8M16.8 16.8l1.8 1.8M5.4 18.6l1.8-1.8M16.8 7.2l1.8-1.8"/>',
  cloud: '<path d="M6.5 17.5h11a3.4 3.4 0 0 0 .3-6.8 5 5 0 0 0-9.5-1.3A3.8 3.8 0 0 0 6.5 17.5Z"/>',
  fog: '<path d="M3 8.5q3-2 6 0t6 0 6 0M3 13q3-2 6 0t6 0 6 0M5.5 17.5q3-2 6 0t6 0"/>',
  rain: `<path d="${CLOUD_UP}"/><path d="M8.4 16l-1.3 3.4M12.4 16l-1.3 3.4M16.4 16l-1.3 3.4"/>`,
  storm: `<path d="${CLOUD_UP}"/><path d="M13.2 14.6l-2.7 3.8h3.2l-2.4 4"/>`,
  snow: `<path d="${CLOUD_UP}"/><path d="M8 16.4v3.2M6.4 18h3.2M16 16.4v3.2M14.4 18h3.2M12 18.8v3.2M10.4 20.4h3.2"/>`,
  wind: '<path d="M3 8.5h10.5a2.6 2.6 0 1 0-2.6-2.6M3 12.5h15.5a2.8 2.8 0 1 1-2.8 2.8M3 16.5h8"/>',
  moon: '<path d="M14.8 3.6a8.4 8.4 0 1 0 5.6 13.6 6.6 6.6 0 0 1-5.6-13.6Z"/>',
  moonfog: '<path d="M14.6 2.6a6.6 6.6 0 1 0 4.4 10.7 5.2 5.2 0 0 1-4.4-10.7Z"/><path d="M3 16.5q3-2 6 0t6 0 6 0M5 20.8q3-2 6 0t6 0"/>',
};

/** 记号的 SVG 字符串（aria-hidden；读屏念 skyLabel）。 */
export function markSvg(mark) {
  const p = MARK_PATH[mark] ?? MARK_PATH.sun;
  return `<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${p}</svg>`;
}

// ── 天气管奇遇（gufeng-refs.md §5 第二步）─────────────────
// 学《燕云十六声》：有的奇遇只在某种天里遇得上。条件藏着，哪里都不写舆图上只看得到奇遇格和那一层的天气记号，玩家自己琢磨。
// 只改奇遇出不出、出哪一种，不改棋的规矩；地图上合条件的层奇遇的权重调高，每趟碰到奇遇的机会和以前差不多（bench/odd-sky-sim.mjs 量的）。
// 夜里只有关主那一层，奇遇格在第 2–5 层（白天、黄昏），所以只挂天气、不挂时辰。

const RAINY = new Set(["drizzle", "rain", "storm"]);
/** 每种奇遇要什么天：met 是关的 spec 里记的那一样（fog 起雾 · rain 下雨；界面上不写，留着以后旧事用）。 */
export const ODD_SKIES = Object.freeze({
  // 五子棋 · 盲下：雾里看不清子
  blind: { game: "gomoku", met: "fog", fits: (kind) => kind === "fog" },
  // 五子棋 · 连珠禁手局：避雨的亭子里，有人按连珠的老规矩下
  renju: { game: "gomoku", met: "rain", fits: (kind) => RAINY.has(kind) },
  // 象棋 · 揭棋：冷雨里躲进破庙，庙里的子都扣着（小雨、雨、雷雨一样）
  jieqi: { game: "xiangqi", met: "rain", fits: (kind) => RAINY.has(kind) },
});

/** 这种棋、这样的天能遇上哪几种奇遇（ODD_SKIES 的 id，按表里的先后）；遇不上回 []。纯函数。 */
export function oddsOfSky(game, sky) {
  const kind = sky?.kind;
  return Object.keys(ODD_SKIES).filter((id) => ODD_SKIES[id].game === game && ODD_SKIES[id].fits(kind));
}

/** 这一趟每层遇不遇得上奇遇（长度 = 层数）：只看天气；开局、关主那两层地图本来就不放奇遇格。 */
export const oddLayers = (skies, game) => skies.map((sky) => oddsOfSky(game, sky).length > 0);
