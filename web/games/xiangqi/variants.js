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
//   for     新局笺上哪种玩法出它（"jieqi"、以后 "play"）；空的只给游历的卡用；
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
  { id: "no-hobble", name: "马不蹩腿", layer: "xr", flag: "legless", for: [], engines: ["builtin"] },
  { id: "bishop-cross", name: "飞象", layer: "xr", flag: "fly", for: [], engines: ["builtin"] },
  { id: "advisor-out", name: "出宫士", layer: "xr", flag: "advisor", for: [], engines: ["builtin"] },
  { id: "pawn-sideways", name: "过河兵", layer: "xr", flag: "pawn", for: [], engines: ["builtin"] },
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
  return out;
}

/** 揭棋的规则 → 花样 id（按方的哪一方开着都算）。 */
export function variantsOfJieqi(rules) {
  if (!rules) return [];
  return VARIANTS.filter((v) => v.layer === "jieqi" && [rules[/** @type {string} */ (v.key)]].flat().some(Boolean)).map((v) => v.id);
}

/** 新局笺上的设置 → 开着的花样 id（mode 是新局笺上的玩法）。 */
export const variantsOfPrefs = (prefs, mode) => sheetVariants(mode).filter((v) => !!prefs?.[v.sheet.pref]).map((v) => v.id);

/**
 * 一局记录（meta）是揭棋的话回这一局的规则 { free, dark }，不是回 null。
 * 现在的记录写 jieqi: true 加 variants（花样 id）；旧记录的 jieqi 是 { free, dark } 对象，照旧读。
 */
export function jieqiOfRecord(meta) {
  const j = meta?.jieqi;
  if (!j) return null;
  if (typeof j === "object") return { free: !!j.free, dark: !!j.dark };
  return /** @type {{ free: boolean, dark: boolean }} */ (jieqiRulesOf(Array.isArray(meta.variants) ? meta.variants : []));
}
