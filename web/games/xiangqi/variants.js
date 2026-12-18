// @ts-check
// 象棋的规则花样（docs/shared-layer-plan.md §5）：「在标准规则上开一个开关」，一条写一次，新局笺的细则、游历的卡、对局记录都引用它。
// 只是数据和几个换算，不 import 别的文件（jieqi.js、journey/xq-rules.js 反过来 import 它）；不碰 DOM，页面、插件、单测都能用。
//
// 一条花样：
//   id      记录里存的就是它，定了不改；
//   name    界面上的名字（docs/wording.md）；游历的卡另有卡名（cards.js 的 variant 指回这里）；
//   layer   接到哪：
//             "xr"    合法着的开关，进 Position.xr 的每方一份 c[颜色]（web/xiangqi-rules.js）；flag 是开关名；
//             "jieqi" 揭棋的规则（web/jieqi.js 的 rules）：key 是开关名；perSide 的按方给（[红, 黑]），不是的整盘一个；
//   for     新局笺上哪种玩法出它（"jieqi"、以后 "play"）；空的只给游历的卡用；layer "xr" 的写了 "jieqi" 的，揭棋里整盘双方都开
//           （进揭棋的规则时键名就是 flag，见 jieqiRulesOf、web/jieqi.js 的 jieqiXr；暗子照旧不管这些开关）；
//   sheet   新局笺上那一个开关：pref 存在设置的哪一项、id 按钮的 id、on / off 开着关着时底下那句说明；
//   engines 哪些引擎认它。Pikafish 不认自定规则：开了只认 "builtin" 的花样，「最强」退回自带引擎。

/** @typedef {{ id: string, name: string, layer: "xr" | "jieqi", flag?: string, key?: string, perSide?: boolean, for: string[], sheet?: { pref: string, id: string, on: string, off: string }, engines: string[] }} Variant */
/** @typedef {Variant & { sheet: NonNullable<Variant["sheet"]> }} SheetVariant */

/** @type {Variant[]} */
export const VARIANTS = [
  // 揭棋
  {
    id: "free-guard",
    name: "士象自由",
    layer: "jieqi",
    key: "free",
    perSide: true,
    for: ["jieqi"],
    sheet: {
      pref: "jqFree",
      id: "jq-free",
      on: "士象自由：翻开的士斜走一格、哪里都能去，翻开的象能过河（网上查到的几家多半这样）。暗着的士、象还是按位置走。",
      off: "照象棋本来的规矩：翻开的士只在九宫里斜走（翻在九宫外的走不动），翻开的象不过河。",
    },
    engines: ["builtin"],
  },
  { id: "dark-capture", name: "暗着吃", layer: "jieqi", key: "dark", perSide: false, for: [], engines: ["builtin"] },
  // 游历「你的规则」：只放开你那一方
  {
    id: "no-hobble",
    name: "马不蹩腿",
    layer: "xr",
    flag: "legless",
    for: ["jieqi"],
    sheet: {
      pref: "jqLegless",
      id: "jq-legless",
      on: "马不蹩腿：翻开的马不管蹩腿，日字两头都能去。暗着的马还是照算蹩腿。",
      off: "翻开的马照算蹩腿。",
    },
    engines: ["builtin"],
  },
  { id: "bishop-cross", name: "飞象", layer: "xr", flag: "fly", for: [], engines: ["builtin"] },
  { id: "advisor-out", name: "出宫士", layer: "xr", flag: "advisor", for: [], engines: ["builtin"] },
  {
    id: "pawn-sideways",
    name: "过河兵",
    layer: "xr",
    flag: "pawn",
    for: ["jieqi"],
    sheet: {
      pref: "jqPawn",
      id: "jq-pawn",
      on: "过河兵：翻开的兵、卒没过河也能横走一格（还是不能后退）。暗着的兵、卒还是按位置走。",
      off: "翻开的兵、卒没过河只能往前。",
    },
    engines: ["builtin"],
  },
];

const BY_ID = new Map(VARIANTS.map((v) => [v.id, v]));

/** 按 id 找（不认得的回 null）。 */
export const variantById = (id) => BY_ID.get(id) ?? null;

/** 新局笺上这种玩法出哪几个开关（表里的先后）。 */
export const sheetVariants = (mode) => VARIANTS.filter(/** @returns {v is SheetVariant} */ (v) => !!v.sheet && v.for.includes(mode));

/** 这些花样里 layer 是 "xr" 的开关，每个都写上（没开的 false）：{ legless, fly, advisor, pawn }。 */
export function xrFlags(ids) {
  const on = new Set(ids);
  return Object.fromEntries(VARIANTS.filter((v) => v.layer === "xr").map((v) => [v.flag, on.has(v.id)]));
}

/** layer 是 "xr"、揭棋里也能开的那几条：揭棋规则里的键名就是 flag（整盘双方一个 boolean）。 */
const JQ_XR = VARIANTS.filter((v) => v.layer === "xr" && v.for.includes("jieqi"));

/** 揭棋规则里的键（free、dark、pawn……）：记录、协议、PGN 都按这张单子走。 */
export const JIEQI_KEYS = VARIANTS.filter((v) => v.layer === "jieqi" || JQ_XR.includes(v)).map((v) => /** @type {string} */ (v.layer === "jieqi" ? v.key : v.flag));

/** 揭棋里整盘开的合法着开关（Position.xr 的 flag，比如 pawn）。 */
export const JIEQI_XR_FLAGS = JQ_XR.map((v) => /** @type {string} */ (v.flag));

/**
 * 花样 → 揭棋的规则（web/jieqi.js 的 JQ_DEFAULT 那几项，不含 sides）。
 * who：按方的花样给哪几方（[红, 黑]），不给是双方——这时按方的开关写成一个 boolean（新局笺、记录里都是双方的）。
 */
/**
 * @param {readonly string[]} ids
 * @param {readonly boolean[] | null} [who]
 */
export function jieqiRulesOf(ids, who = null) {
  const on = new Set(ids);
  /** @type {Record<string, boolean | boolean[]>} */
  const out = {};
  for (const v of VARIANTS) {
    if (v.layer !== "jieqi") continue;
    const has = on.has(v.id);
    out[/** @type {string} */ (v.key)] = v.perSide && who ? who.map((w) => has && !!w) : has;
  }
  for (const v of JQ_XR) out[/** @type {string} */ (v.flag)] = on.has(v.id);
  return out;
}

/** 揭棋的规则 → 花样 id（按方的哪一方开着都算）。 */
export function variantsOfJieqi(rules) {
  if (!rules) return [];
  return VARIANTS.filter(
    (v) => (v.layer === "jieqi" && [rules[/** @type {string} */ (v.key)]].flat().some(Boolean)) || (JQ_XR.includes(v) && rules[/** @type {string} */ (v.flag)] === true),
  ).map((v) => v.id);
}

/** 新局笺上的设置 → 开着的花样 id（mode 是新局笺上的玩法）。 */
export const variantsOfPrefs = (prefs, mode) => sheetVariants(mode).filter((v) => !!prefs?.[v.sheet.pref]).map((v) => v.id);

/**
 * 一局记录（meta）是揭棋的话回这一局的规则 { free, dark, legless, pawn }，不是回 null。
 * 现在的记录写 jieqi: true 加 variants（花样 id）；旧记录的 jieqi 是 { free, dark } 对象，照旧读。
 */
export function jieqiOfRecord(meta) {
  const j = meta?.jieqi;
  if (!j) return null;
  const ids = typeof j === "object" ? variantsOfJieqi(j) : Array.isArray(meta.variants) ? meta.variants : [];
  return /** @type {{ free: boolean, dark: boolean, legless: boolean, pawn: boolean }} */ (jieqiRulesOf(ids));
}
