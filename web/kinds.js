// @ts-check
// 棋签和新局笺（docs/board-games-ui.md 方案乙，U1、U2）里不碰页面的那一半：三种棋叫什么、Alt+1/2/3、点了签换不换、
// 难度按棋种记、新局笺上这种棋有哪些玩法、那一行小字、换棋种时棋盘的淡出淡入。main.js 用它，test/kinds.test.ts 测它。
// 叫什么、执子、玩法、那一行小字都从棋种登记（web/games/）生，这里不按棋种写分支。

import { GAME, GAMES, KINDS as GAME_KINDS } from "./games/index.js";

export const KINDS = GAME_KINDS;
/** 签上的一个字、读屏和悬停写的全名。 */
export const KIND_CHAR = Object.fromEntries(GAMES.map((g) => [g.id, g.char]));
export const KIND_NAME = Object.fromEntries(GAMES.map((g) => [g.id, g.name]));
export const MODE_NAME = { play: "对弈", guide: "指点", primer: "启蒙", puzzle: "残局", journey: "游历", jieqi: "揭棋" };
const LEVELS = ["adaptive", "easy", "normal", "hard"];
/**
 * 执子：新局页「执子」那一行。random 随机（默认）、first 你执先走的那一方（五子棋、围棋执黑，象棋执红）、second 你执后走的那一方。
 *五子棋、围棋一盘一换，象棋记在 xqSide（red / black）：老的（自己挑过）照旧执黑后走，
 * 存着「执红」的分不清是挑过还是默认，一律当随机。
 */
export const SIDES = ["random", "first", "second"];
/** 那一行三个按钮的字（随机 · 执黑（先下）· 执白）。 */
export const SIDE_NAME = Object.fromEntries(GAMES.map((g) => [g.id, { random: "随机", ...g.sides }]));
/** 这种棋记着的执子。 */
export function sideOf(prefs, k) {
  const v = prefs?.sides?.[k];
  if (SIDES.includes(v)) return v;
  if (k === "xiangqi" && prefs?.xqSide === "black") return "second";
  return "random";
}
/** 改了执子：只改这种棋那一份。 */
export function withSide(prefs, k, side) {
  if (!SIDES.includes(side) || !KINDS.includes(k)) return prefs;
  return { ...prefs, sides: { ...(prefs.sides ?? {}), [k]: side } };
}
/**
 * 她邀请开的那一盘（聊天里叫的、插件发 start 开的，不是你按「开始」）随机到她先：盘摆好先停这么久再落第一手，
 * 让你先看清棋盘。你按「开始」（by = "page"）照旧只等最少的想一下。
 */
export const OPEN_PAUSE_MS = 1500;
export const openPause = (by) => (by === "page" ? 0 : OPEN_PAUSE_MS);
/** 新局页猜先先掷好的结果（揭晓动画播完再开局）：下一次随机的开局照它，用一次就清掉。 */
let rolled = /** @type {boolean | null} */ (null);
/** @param {boolean | null} youWin */
export function rollNext(youWin) {
  rolled = youWin;
}
/** 这一盘你先不先走：随机的用 rng 掷一次（测试注入）；新局页猜先已经掷过的照那一次。 */
export function youFirst(side, rng = Math.random) {
  if (side === "first") return true;
  if (side === "second") return false;
  if (rolled !== null) {
    const r = rolled;
    rolled = null;
    return r;
  }
  return rng() < 0.5;
}

/** Alt+1/2/3 → 签上的第 1、2、3 种棋（五子棋、围棋、象棋）；按着 Ctrl、Shift、⌘ 的不算（Ctrl + Alt 是 Cirra 主线的全局快捷键）。 */
export function kindOfKey(e) {
  if (!e || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return null;
  const d = /^Digit([1-9])$/.exec(e.code ?? "")?.[1] ?? (/^[1-9]$/.test(e.key ?? "") ? e.key : null);
  return d ? (KINDS[Number(d) - 1] ?? null) : null;
}

/**
 * 点了一个签（或者 Alt+数字）怎么办：同一种棋不动（same），别的直接换（switch）——正下着的那一局封盘（U2），不问。
 */
export function switchPlan({ from, to }) {
  return !KINDS.includes(to) || from === to ? "same" : "switch";
}

/** 难度按棋种记（§6 第 8 条）：没记过的照全局那一个（旧存档、刚升上来的）。 */
export function levelOf(prefs, k) {
  const v = prefs.levels?.[k];
  return LEVELS.includes(v) ? v : LEVELS.includes(prefs.level) ? prefs.level : "adaptive";
}

/**
 * 换到 k 这种棋：先把现在这种棋的难度记进 levels，再把 level 换成 k 那一份。
 * prefs.level 一直是「现在这种棋的难度」（插件、页面里别的地方照旧读它）。
 */
export function withKind(prefs, k) {
  const levels = { ...(prefs.levels ?? {}) };
  if (KINDS.includes(prefs.game) && LEVELS.includes(prefs.level)) levels[prefs.game] = prefs.level;
  return { ...prefs, levels, game: k, level: levelOf({ ...prefs, levels }, k) };
}

/** 改了难度：level 和这种棋的那一份一起改。 */
export function withLevel(prefs, level) {
  if (!LEVELS.includes(level)) return prefs;
  const levels = { ...(prefs.levels ?? {}) };
  if (KINDS.includes(prefs.game)) levels[prefs.game] = level;
  return { ...prefs, levels, level };
}

/**
 * 新局笺上这种棋的玩法：对弈、启蒙那一格（残局或启蒙，看登记的 practice）、游历到了「熟识」才有、
 * 登记里多出来的（揭棋：到了「老对手」、她提过才有）。
 */
export function sheetModes(k, { journeyOpen = false, jieqi = false } = {}) {
  const g = GAME[k] ?? GAME.xiangqi;
  const extra = g.extraModes.filter((m) => m !== "jieqi" || jieqi);
  return ["play", g.practice, ...(journeyOpen && g.journey ? ["journey"] : []), ...extra];
}

/**
 * 新局笺细则里这种棋、这种玩法出的规则花样开关（登记的 variants 里有 sheet、for 写了这种玩法的，表里的先后）。
 * 不是棋缘解锁的那排「花样」（快棋、三局两胜……，sheetRows 的 variants）。
 */
export function ruleVariants(k, mode) {
  return (GAME[k]?.variants ?? []).filter((v) => v.sheet && v.for.includes(mode));
}

/**
 * 新局页上这种棋、这种玩法要哪几样。玩法不在新局页上挑（Esc 菜单顶上那一行就是；窄窗口另说，见 style.css）。
 *   level 难度：对弈、揭棋（指点局三种棋她都不看难度：围棋、象棋固定「手下留情」那档，五子棋按指点自己的挑法）；
 *   side 执子：对弈、指点、揭棋；goSet 路数 · 让子（围棋）、xqHc 让子（象棋）：对弈、指点（指点局照用）；
 *   jq 揭棋的细则（登记里规则花样 for 写了 "jieqi" 的那几个开关，ruleVariants）：揭棋；
 *   variants 花样："all" 对弈都出，"renju" 只出连珠禁手（五子棋指点局照用），null 不出。
 *   启蒙、残局、游历什么都不选：只有一段说明和「开始」。
 */
export function sheetRows(k, mode) {
  const none = { level: false, side: false, coach: false, goSet: false, xqHc: false, jq: false, variants: null };
  const set = GAME[k]?.sheet.set;
  const own = { goSet: set === "goSet", xqHc: set === "xqHc" };
  if (mode === "play") return { ...none, level: true, side: true, coach: true, ...own, variants: "all" };
  // 指点是对弈里的开关（「她在旁边指点」），和难度各管各的：难度照选；花样照旧只有登记里写了的（五子棋的连珠禁手）
  if (mode === "guide") return { ...none, level: true, side: true, coach: true, ...own, variants: GAME[k]?.sheet.guideVariants ?? null };
  if (mode === "jieqi" && GAME[k]?.extraModes.includes("jieqi")) return { ...none, level: true, side: true, jq: ruleVariants(k, mode).length > 0 };
  return none;
}

/**
 * 新局笺标题后面那一行小字：这一盘是什么（「五子棋 · 15 路 · 你执黑先下」）。
 * 执子照 sideOf（随机的写「先后随机」）；first：赌注定了这一盘谁先（"you" / "her"），盖过执子。
 */
export function sheetLine(k, prefs, { first = null } = {}) {
  const side = first ? (first === "you" ? "first" : "second") : sideOf(prefs, k);
  return (GAME[k] ?? GAME.gomoku).line(prefs, side);
}

/**
 * 换棋种时棋盘淡出、换、淡入（§6）：el 上先挂 k-out（CSS 里 opacity 变 0），outMs 以后 swap() 换上新的一种棋，
 * 换成 k-in（淡入），inMs 以后都拿掉。减少动效（reduced() 为真）时直接 swap()，不挂类名。
 * 淡出时又换了一次：只换最后那一次（swap 读的是那时的设置）。timers 给测试换假时钟。
 */
export function createFader({ el, reduced = () => false, timers = globalThis, outMs = 160, inMs = 220 }) {
  let out = null;
  let fin = null;
  let pending = null;
  const clear = () => {
    if (fin !== null) timers.clearTimeout(fin);
    fin = null;
    el.classList.remove("k-in");
  };
  return {
    run(swap) {
      if (reduced()) {
        if (out !== null) timers.clearTimeout(out);
        out = null;
        pending = null;
        clear();
        el.classList.remove("k-out");
        swap();
        return;
      }
      pending = swap;
      if (out !== null) return;
      clear();
      el.classList.add("k-out");
      out = timers.setTimeout(() => {
        out = null;
        const fn = pending;
        pending = null;
        fn?.();
        el.classList.remove("k-out");
        el.classList.add("k-in");
        fin = timers.setTimeout(() => {
          fin = null;
          el.classList.remove("k-in");
        }, inMs);
      }, outMs);
    },
    /** 淡出的那一小段（还没换上）。 */
    get busy() {
      return out !== null;
    },
  };
}

/**
 * 上沿第一格（「第 9 手 · 你执白 · 轮到你」，只写「轮到你」）。
 * count 是 0（还没下）就不写第几手。回 { text, short }：short 不带「你执什么」，
 * 窄窗口连第一格都放不下时退到它（见 fitLine）。
 * @param {{ count?: number, unit?: string, side: string, what: string }} o side 是「黑」「白」「红」
 */
export function turnLine({ count: _count = 0, unit: _unit = "手", side: _side, what }) {
  //上沿只写轮到谁、她在想；
  // 第几手在「本局」那张纸里，执什么看棋罐。参数照旧收着（三种棋的 statusText 不用跟着改）
  return { text: what, short: what };
}

/**
 * 窄窗口第二行放不下时的退路：整句是「第一格 · 第二格」，第二格的条件（让子、花样……）从后往前一项项去掉，
 * 直到放得下；第二格去光了还放不下，第一格退到不带「你执什么」的那一份。不截半个词、不折行。
 * @param {{ text: string, short?: string }} first 第一格（turnLine 回的那一份）
 * @param {string} second 第二格（「对弈 · 棋逢对手 · 她让你 2 子」）
 * @param {(s: string) => boolean} fits 这一句放不放得下
 */
/**
 * 启蒙、残局、游历上沿第一格的短说法：挤的时候先退到它。
 * 签上看得出是哪种棋、你执什么，第一格就不再写：「启蒙 · 象棋 · 第一课 · 盘」→「启蒙 · 第一课 · 盘」，
 * 「残局 · 你执黑 · 3 手内连五」→「残局 · 3 手内连五」；游历去掉打头的「游历」（「换玩法」和侧边栏页名都写着）。
 * 不是这几种的回 undefined。
 * @param {string} text
 */
export function sideShort(text) {
  const segs = text.split(" · ");
  if (segs[0] === "游历" && segs.length > 1) return segs.slice(1).join(" · ");
  if ((segs[0] === "启蒙" || segs[0] === "残局") && segs.length >= 3) return [segs[0], ...segs.slice(2)].join(" · ");
  return undefined;
}

/**
 * 窄窗口启蒙、残局、游历的第二行：「第一格 · 第二格」一行写完。先保住第二格（第几题、还有几手），
 * 第一格放不下就换短的（sideShort）；还放不下，第二格从后往前去掉；最后只剩第一格的短说法。
 * @param {{ text: string, short?: string }} first
 * @param {string} second
 * @param {(s: string) => boolean} fits
 */
export function fitSide(first, second, fits) {
  const heads = [first.text, first.short].filter((h, i, a) => h && a.indexOf(h) === i);
  const tail = second ? second.split(" · ") : [];
  for (let n = tail.length; n >= 0; n--)
    for (const h of heads) {
      const s = [h, ...tail.slice(0, n)].join(" · ");
      if (fits(s)) return s;
    }
  return heads.at(-1) ?? "";
}

export function fitLine(first, second, fits) {
  const tail = second ? second.split(" · ") : [];
  for (let n = tail.length; n >= 0; n--) {
    const s = [first.text, ...tail.slice(0, n)].join(" · ");
    if (fits(s)) return s;
  }
  return first.short ?? first.text;
}
