// @ts-check
// 一盘下完的收尾：
//   甲 题跋小笺：侧边栏「对局」页顶上一张纸笺——书法一行（这一盘怎么完的）、一行小字（几手 · 几分钟 · 玩法难度）、两个链接（复盘 · 收进棋谱本）。
//   乙 落款：棋盘右上角那枚印的正下方竖着一行小楷（日子、时辰、执什么、几手、胜负），像在这幅画上题款。
//   丙 一句台词：插件终局时本来就先说一句台词（src/index.ts 的 sayLine(endLine)），这里不用做。
// 这里只管拼字（纯函数，test/end-card.test.ts 测）；放哪、什么时候出在 main.js 的 renderEndCard()。
// 数据是页面发给插件的 game-end（三种棋各自的 finish 拼的）：{ game, result, resigned, herResigned, reason, moves, margin, timeout, herColor, mode, level, jieqi }。
// 默契不写数（棋缘的规矩：docs/board-games/bond.md「不写数」），所以笺上不写「默契 +3」（静帧里那样写过，做的时候去掉了）。

import { marginText } from "./go-rules.js";

const LEVEL_NAME = { easy: "陪你玩", normal: "认真下", hard: "不留手", adaptive: "棋逢对手" };
const DIGIT = "〇一二三四五六七八九";
/** 落款用到的字（fonts/subset.py 的 seal 照这个切进马善政；test/fonts.test.ts 查）。 */
export const COLOPHON_CHARS = "〇一二三四五六七八九十百初廿卅月子丑寅卯辰巳午未申酉戌亥时执红黑白手步胜负和认";
const SHICHEN = "子丑寅卯辰巳午未申酉戌亥";

/** 中文数字（0–999，落款用）：9 → 九，41 → 四十一，120 → 一百二十，105 → 一百〇五。 */
export function cnNum(n) {
  n = Math.max(0, Math.floor(n));
  if (n < 10) return DIGIT[n];
  if (n < 20) return `十${n % 10 ? DIGIT[n % 10] : ""}`;
  if (n < 100) return `${DIGIT[Math.floor(n / 10)]}十${n % 10 ? DIGIT[n % 10] : ""}`;
  if (n < 1000) {
    const h = Math.floor(n / 100);
    const r = n % 100;
    if (!r) return `${DIGIT[h]}百`;
    return `${DIGIT[h]}百${r < 10 ? `〇${DIGIT[r]}` : r < 20 ? `一${cnNum(r)}` : cnNum(r)}`;
  }
  return String(n);
}

/** 日子：1 → 初一，10 → 初十，15 → 十五，20 → 二十，22 → 廿二，30 → 三十，31 → 卅一。 */
export function cnDay(d) {
  if (d <= 10) return `初${d === 10 ? "十" : DIGIT[d]}`;
  if (d < 20) return `十${DIGIT[d % 10]}`;
  if (d === 20) return "二十";
  if (d < 30) return `廿${DIGIT[d % 10]}`;
  if (d === 30) return "三十";
  return `卅${DIGIT[d % 10]}`;
}

/** 时辰：23:00–00:59 子，01:00–02:59 丑……11:00–12:59 午……21:00–22:59 亥。 */
export const shichen = (hour) => SHICHEN[Math.floor((hour + 1) / 2) % 12];

/** 你执什么（一个字）。 */
function sideOf(d) {
  if (d.game === "xiangqi") return d.herColor === "red" ? "黑" : "红";
  return d.herColor === "black" ? "白" : "黑";
}
const unitOf = (d) => (d.game === "xiangqi" ? "步" : "手");
/** 书法那一行里的「第几手」：99 以内写成汉字（第十二手），整行都是书法；再大的用数字（数字落到宋体，见 base.css 的 BG Brush）。 */
const nth = (n, u) => (n < 100 ? `第${cnNum(n)}${u}` : `第 ${n} ${u}`);

/** 题跋笺的书法那一行：这一盘怎么完的。 */
export function endHead(d) {
  const n = d.moves ?? 0;
  const u = unitOf(d);
  if (d.timeout) return `香尽 · ${nth(n, u)}`;
  if (d.resigned) return `认输 · ${nth(n, u)}`;
  if (d.herResigned) return `她认输 · ${nth(n, u)}`;
  // 你求和、她接了（五子棋、围棋带 agreed；象棋一直是 reason）
  if (d.agreed || d.reason === "agreed") return "求和 · 和棋";
  if (d.game === "go") {
    if (d.result === "draw") return "数子 · 和棋";
    const m = d.margin == null ? "" : ` ${marginText(d.margin).replace(/（.*）/, "")}`;
    return `数子 · ${d.result === "you" ? "胜" : "负"}${m}`;
  }
  if (d.game === "xiangqi") {
    const r = d.reason;
    if (r === "mate") return `${nth(n, "步")} · ${d.result === "you" ? "将死" : "被将死"}`;
    if (r === "stalemate") return `${nth(n, "步")} · ${d.result === "you" ? "困毙" : "被困毙"}`;
    if (r === "repetition") return "重复局面 · 和棋";
    if (r === "rule60") return "六十回合不吃子 · 和棋";
    if (r === "material") return "子力不够 · 和棋";
    if (r === "agreed") return "求和 · 和棋";
    return d.result === "draw" ? "和棋" : `${nth(n, "步")} · ${d.result === "you" ? "胜" : "负"}`;
  }
  if (d.result === "draw") return "下满了 · 和棋";
  return `${nth(n, "手")} · ${d.result === "you" ? "连五" : "她连五"}`;
}

/** 题跋笺的小字那一行：几分钟 · 玩法难度（不到半分钟不写分钟）。手数不写：落款、题头、上沿都写着。 */
export function endFacts(d, ms = null) {
  const parts = [];
  if (ms != null && ms >= 30_000) parts.push(`${Math.max(1, Math.round(ms / 60_000))} 分钟`);
  const lv = LEVEL_NAME[d.level];
  parts.push(d.mode === "guide" ? "指点" : d.jieqi ? `揭棋${lv ? ` · ${lv}` : ""}` : `对弈${lv ? ` · ${lv}` : ""}`);
  return parts.join(" · ");
}

/** 落款：「十一月廿二午时 · 执黑九手胜」（日子按电脑的钟、公历）。你认输写「认负」，限时用完写「香尽」。 */
export function colophon(d, date) {
  const out = d.result === "draw" ? "和" : d.result === "you" ? "胜" : d.timeout ? "香尽" : d.resigned ? "认负" : "负";
  return `${cnNum(date.getMonth() + 1)}月${cnDay(date.getDate())}${shichen(date.getHours())}时 · 执${sideOf(d)}${cnNum(d.moves ?? 0)}${unitOf(d)}${out}`;
}
