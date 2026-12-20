// 页面的偏好（prefs.json）：收没收起、哪一页、玩法、难度……读进来先清一遍。

import { existsSync, readFileSync } from "node:fs";

import { DEBUG_OFF, cleanDebug, type DebugPrefs, cleanSeenNew } from "./access.js";

import { HANDICAPS as XQ_HANDICAPS, type Handicap as XqHandicap } from "./xiangqi.js";

import { cleanVolume } from "../web/volume.js";
import { isInviteFreq, type InviteFreq } from "./invite.js";
import { isTalkLevel, type PluginTalkLevel } from "./talk-host.js";
import type { Mode } from "./talk-text.js";
import { GO_SIZES, type GameId, type Level, isLevel, isMode, int, isGame } from "./consts.js";

// ── 页面的偏好（收没收起、哪一页、玩法、难度、棋风笔记进不进长期记忆）──────

export interface Prefs {
  collapsed: boolean;
  tab: "game" | "review" | "bond" | "stats" | "ai" | "settings" | "primer";
  /** 玩法：对弈、指点、启蒙（象棋、围棋）、残局（五子棋，R1）；别的棋选着别人的那一样按对弈。 */
  mode: Mode | "primer" | "puzzle" | "journey" | "jieqi";
  /** 揭棋的细则「士象自由」（R5，新局笺）。 */
  jqFree?: boolean;
  /** 揭棋的细则「过河兵」（新局页的花样）。 */
  jqPawn?: boolean;
  /** 揭棋的细则「马不蹩腿」（新局页的花样）。 */
  jqLegless?: boolean;
  /** 难度；「跟着你」只有五子棋有（象棋、围棋选着它时按认真）。新装的默认「跟着你」，老玩家不改（§4.6）。 */
  level: Level | "adaptive";
  /**
   * 难度按棋种记（docs/board-games-ui.md §6 第 8 条，U1）：页面换棋签时把 level 存进这里、换成那种棋的那一份；
   * level 一直是现在这种棋的。没记过的那种棋照 level。
   */
  levels?: Partial<Record<GameId, Level | "adaptive">>;
  /** 新局笺的细则展开着（U2；三种棋一份）。 */
  sheetMore?: boolean;
  /** 看过的花样：不在这里、又能用的是刚解锁的——新局笺的细则自动展开一次、按钮带小点；页面看过了写回来（src/access.ts 的 SHEET_VARIANTS）。 */
  seenNew?: string[];
  /** 学会了就不再写的提示（`web/hints.js` 的 HINTS：从天元开过局、复盘过）。 */
  hintsSeen?: string[];
  /** 棋缘页手卷上看过的那一段：比它高的那一段第一次看时落款、盖印；没有就当看过现在这一段（老玩家不补播）。 */
  bondSeen?: number;
  /** 哪天开过第一盘（本机日期 YYYY-MM-DD）：每天第一盘新局笺收起时盘中浮一个书法「请」字。 */
  openDay?: string;
  /** 哪天挑过入场那一页（本机日期 YYYY-MM-DD，web/entrance.js）：每天第一次打开入场停着等你挑下哪样，同一天再打开直接淡掉。 */
  entranceDay?: string;
  /** 上回关掉（窗口藏起来、页面卸掉）的时刻（毫秒时间戳，web/main.js 记）：隔 30 分钟以上再打开，入场停着等你挑。 */
  leftAt?: number;
  /** 小窗的字号（docs/board-games-ui.md「字号和窗口」）：小 · 中 · 大（默认大）。 */
  textSize?: "s" | "m" | "l";
  /** 字号迁移过（存着「中」的改成「大」，一次）；页面写 2。 */
  textV?: number;
  /** 动效（web/motion.js）：正常 · 少 · 关；没有就跟系统的「减少动态效果」（开了是关）。 */
  motion?: "normal" | "less" | "off";
  /** 声音（web/sound.js）：开（true）· 关；没有就是关。 */
  sound?: boolean;
  /** 音量 0–100（web/volume.js）；以前存的小 · 中 · 大读进来换成对应的数；没有就是 VOLUME_DEFAULT（以前的「小」）。 */
  volume?: number;
  /** 音效（落子、吃子这些声，web/sound.js 的 cue）：开 · 关（false）；没有就是开。声音关着时不响；关了不影响环境、曲。 */
  sfx?: boolean;
  /** 环境（环境声，web/ambient.js）：开 · 关（false）；没有就是开。声音关着时不响。 */
  ambient?: boolean;
  /** 曲（背景音乐，web/music.js）：开（true）· 关；没有就是关。声音关着时不响。 */
  music?: boolean;
  /** 光影（web/feel-lighting.js）：跟着时间和天气 · 只跟主题（一直晴天白天）· 关；没有就是跟着时间和天气。 */
  lighting?: "live" | "theme" | "off";
  /** 打开棋枰时放大窗口（cirra.maximize）：开 · 关（false）；没有就是开。你还原、放大窗口时页面跟着记。 */
  openMax?: boolean;
  /** 老玩家：开局时她问过一句「要不要换个下法」（adapt-offer）；看过设置里那一点了（adaptSeen）。 */
  adaptOffered: boolean;
  adaptSeen: boolean;
  /** 她约你下棋（§3.8）：常约 / 偶尔（默认）/ 不约。「老对手」以后才有用。 */
  invite: InviteFreq;
  /** 主线没有话多话少时（接口 1.24），存在这里。 */
  talkLevel: PluginTalkLevel;
  /** 下什么（聊天里叫的、「扩展 ▸ 小游戏」点的开这一种）。 */
  game: GameId;
  /** 围棋：路数、让几子、谁让谁（her 她让你 / you 你让她）、落子（自动 / 一直两步 / 一直一步）、19 路的默认让子已经给过了。 */
  goSize: number;
  goHandicap: number;
  goGiver: "her" | "you";
  goPlace: "auto" | "two" | "one";
  go19Set: boolean;
  /** 围棋复盘里形势图开着（G4；下次复盘照样）。 */
  goOwn?: boolean;
  /**
   * 执子（新局页）：按棋种记，random 随机（默认）· first 执先走的那一方 · second 执后走的那一方（web/kinds.js 的 sideOf）。
   * 没记过的：五子棋、围棋随机；象棋看 xqSide（存着「执黑」的是挑过的，照旧；「执红」分不清是不是默认，当随机）。
   */
  sides?: Partial<Record<GameId, Side>>;
  /** 象棋：你执红 / 执黑（只读来换成 sides）、让子、谁让谁、坐标写法（纵线 / 字母）。 */
  xqSide: "red" | "black";
  xqHandicap: XqHandicap;
  xqGiver: "her" | "you";
  xqCoords: "files" | "letters";
  /** 象棋侧边栏的形势条（X2；对弈里也显示，能关）。 */
  xqBar: boolean;
  /** 象棋难度「最强」（X4，装了 Pikafish 才有）：level 是 hard，这里是 true。 */
  xqStrong: boolean;
  /** 「局后她提一句」：关了小窗过一会儿她在桌面上提一句刚才那盘（src/aftermath.ts）。 */
  afterTalk: boolean;
  /** 棋缘解锁的玩法（docs/board-games/bond.md §3.5；她提过才在设置里出现）：镜子局、限时（blitz；档位在 limit）、三局两胜、连珠禁手（五子棋）。 */
  mirror: boolean;
  blitz: boolean;
  series: boolean;
  renju: boolean;
  /**
   * 限时（新局笺「执子」下面那一行；docs/board-games/timer-design.md）：按棋种记，off 不限时 · fast · mid · slow，只限你每一手（web/timing.js 的档位表）。
   * 以前按总时间存的也是这四个字，照同名的每手档读，不用迁移。没记过的：五子棋看老存档的 blitz（开着当 fast），其余不限时（web/timing.js 的 limitOf）。
   */
  limit?: Partial<Record<GameId, Limit>>;
  /**
   * 性子（新局页「棋逢对手」下面那一行；docs/board-games/f4-design.md §2.8）：her 随她（带情绪下）· calm 收着（只照你的水平下）。
   * 三种棋共用一个；没有就是随她。只在难度是「棋逢对手」的对弈里起作用（web/temper.js）。
   */
  temper?: Temper;
  /** 调试模式（设置最底下「调试（Debug）」；docs/board-games/debug-mode.md「调试模式」）：按棋缘解锁的都能用、把棋缘当作某一段；不改存档。 */
  debug: DebugPrefs;
}

/** 限时的档。 */
export const LIMITS = ["off", "fast", "mid", "slow"] as const;
export type Limit = (typeof LIMITS)[number];

/** 性子的两档：随她 · 收着。 */
export const TEMPERS = ["her", "calm"] as const;
export type Temper = (typeof TEMPERS)[number];

/** 新局页的执子：随机 · 执先走的 · 执后走的。 */
export const SIDES = ["random", "first", "second"] as const;
export type Side = (typeof SIDES)[number];

export const defaultPrefs = (): Prefs => ({
  collapsed: false,
  tab: "game",
  mode: "play",
  level: "adaptive",
  adaptOffered: false,
  adaptSeen: false,
  invite: "sometimes",
  talkLevel: "normal",
  game: "gomoku",
  goSize: 9,
  goHandicap: 0,
  goGiver: "her",
  goPlace: "auto",
  go19Set: false,
  xqSide: "red",
  xqHandicap: "none",
  xqGiver: "her",
  xqCoords: "files",
  xqBar: true,
  xqStrong: false,
  afterTalk: true,
  mirror: false,
  blitz: false,
  series: false,
  renju: false,
  debug: { ...DEBUG_OFF },
});

export function cleanPrefs(raw: Record<string, unknown>): Partial<Prefs> {
  const out: Partial<Prefs> = {};
  if (typeof raw.collapsed === "boolean") out.collapsed = raw.collapsed;
  if (raw.tab === "game" || raw.tab === "review" || raw.tab === "bond" || raw.tab === "stats" || raw.tab === "ai" || raw.tab === "settings" || raw.tab === "primer") out.tab = raw.tab;
  if (isMode(raw.mode) || raw.mode === "primer" || raw.mode === "puzzle" || raw.mode === "journey" || raw.mode === "jieqi") out.mode = raw.mode;
  if (typeof raw.jqFree === "boolean") out.jqFree = raw.jqFree;
  if (typeof raw.jqPawn === "boolean") out.jqPawn = raw.jqPawn;
  if (typeof raw.jqLegless === "boolean") out.jqLegless = raw.jqLegless;
  if (isLevel(raw.level) || raw.level === "adaptive") out.level = raw.level;
  if (typeof raw.sheetMore === "boolean") out.sheetMore = raw.sheetMore;
  const seen = int(raw.bondSeen, 4);
  if (seen !== null) out.bondSeen = seen;
  if (typeof raw.openDay === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.openDay)) out.openDay = raw.openDay;
  if (typeof raw.entranceDay === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.entranceDay)) out.entranceDay = raw.entranceDay;
  if (typeof raw.leftAt === "number" && Number.isFinite(raw.leftAt) && raw.leftAt > 0) out.leftAt = Math.round(raw.leftAt);
  const seenNew = cleanSeenNew(raw.seenNew);
  if (seenNew) out.seenNew = seenNew;
  if (Array.isArray(raw.hintsSeen)) {
    const hs = [...new Set(raw.hintsSeen.filter((x): x is string => typeof x === "string" && /^[a-z-]{1,24}$/.test(x)))].slice(0, 16);
    if (hs.length) out.hintsSeen = hs;
  }
  if (raw.textSize === "s" || raw.textSize === "m" || raw.textSize === "l") out.textSize = raw.textSize;
  if (raw.textV === 2) out.textV = 2;
  if (raw.motion === "normal" || raw.motion === "less" || raw.motion === "off") out.motion = raw.motion;
  if (typeof raw.sound === "boolean") out.sound = raw.sound;
  const volume = cleanVolume(raw.volume);
  if (volume !== null) out.volume = volume;
  if (typeof raw.sfx === "boolean") out.sfx = raw.sfx;
  if (typeof raw.ambient === "boolean") out.ambient = raw.ambient;
  if (typeof raw.music === "boolean") out.music = raw.music;
  if (raw.lighting === "live" || raw.lighting === "theme" || raw.lighting === "off") out.lighting = raw.lighting;
  if (typeof raw.openMax === "boolean") out.openMax = raw.openMax;
  if (raw.levels && typeof raw.levels === "object" && !Array.isArray(raw.levels)) {
    const lv: Partial<Record<GameId, Level | "adaptive">> = {};
    for (const [k, v] of Object.entries(raw.levels as Record<string, unknown>)) if (isGame(k) && (isLevel(v) || v === "adaptive")) lv[k] = v;
    out.levels = lv;
  }
  if (typeof raw.adaptOffered === "boolean") out.adaptOffered = raw.adaptOffered;
  if (typeof raw.adaptSeen === "boolean") out.adaptSeen = raw.adaptSeen;
  if (isInviteFreq(raw.invite)) out.invite = raw.invite;
  if (isTalkLevel(raw.talkLevel)) out.talkLevel = raw.talkLevel;
  if (isGame(raw.game)) out.game = raw.game;
  if ((GO_SIZES as readonly number[]).includes(raw.goSize as number)) out.goSize = raw.goSize as number;
  const hc = int(raw.goHandicap, 9);
  if (hc !== null) out.goHandicap = hc >= 2 ? hc : 0;
  if (raw.goGiver === "her" || raw.goGiver === "you") out.goGiver = raw.goGiver;
  if (raw.goPlace === "auto" || raw.goPlace === "two" || raw.goPlace === "one") out.goPlace = raw.goPlace;
  if (typeof raw.go19Set === "boolean") out.go19Set = raw.go19Set;
  if (typeof raw.goOwn === "boolean") out.goOwn = raw.goOwn;
  if (raw.xqSide === "red" || raw.xqSide === "black") out.xqSide = raw.xqSide;
  if (raw.sides && typeof raw.sides === "object" && !Array.isArray(raw.sides)) {
    const sd: Partial<Record<GameId, Side>> = {};
    for (const [k, v] of Object.entries(raw.sides as Record<string, unknown>)) if (isGame(k) && (SIDES as readonly unknown[]).includes(v)) sd[k] = v as Side;
    out.sides = sd;
  }
  if ((XQ_HANDICAPS as readonly unknown[]).includes(raw.xqHandicap)) out.xqHandicap = raw.xqHandicap as XqHandicap;
  if (raw.xqGiver === "her" || raw.xqGiver === "you") out.xqGiver = raw.xqGiver;
  if (raw.xqCoords === "files" || raw.xqCoords === "letters") out.xqCoords = raw.xqCoords;
  if (raw.limit && typeof raw.limit === "object" && !Array.isArray(raw.limit)) {
    const lm: Partial<Record<GameId, Limit>> = {};
    for (const [k, v] of Object.entries(raw.limit as Record<string, unknown>)) if (isGame(k) && (LIMITS as readonly unknown[]).includes(v)) lm[k] = v as Limit;
    out.limit = lm;
  }
  if ((TEMPERS as readonly unknown[]).includes(raw.temper)) out.temper = raw.temper as Temper;
  if (typeof raw.xqBar === "boolean") out.xqBar = raw.xqBar;
  if (typeof raw.xqStrong === "boolean") out.xqStrong = raw.xqStrong;
  if (typeof raw.afterTalk === "boolean") out.afterTalk = raw.afterTalk;
  for (const k of ["mirror", "blitz", "series", "renju"] as const) if (typeof raw[k] === "boolean") out[k] = raw[k] as boolean;
  if (raw.debug !== undefined) out.debug = cleanDebug(raw.debug);
  return out;
}

export function loadPrefs(file: string): Prefs {
  try {
    if (!existsSync(file)) return defaultPrefs();
    // 有 prefs.json 的是老玩家：没存难度的照以前的默认（认真），不改成「跟着你」（§4.6、§11 第 8 条）
    return { ...defaultPrefs(), level: "normal", ...cleanPrefs(JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>) };
  } catch {
    return defaultPrefs();
  }
}
