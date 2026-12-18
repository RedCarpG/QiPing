// 棋缘 Q2「她怎么变」（docs/board-games/bond.md §3.3、§3.5、plan-done.md §9 Q2）接到三种棋上：学你、开局起名、赌注、解锁的玩法和话题。
// 这里是插件那一半的编排（开局多给她的几句、终局结算、页面发来的几种消息）；判法在各自的纯函数里：
// web/mimic.js（学你的特征和挑法）、src/openings-name.ts（哪一路、模板名、验名字）、src/wager.ts（赌注）、src/bond.ts（解锁）。
// 数据都在 bond.json（棋缘那份），旧文件读得进来（没有的补默认）。

import type { PluginReactionLine } from "cirra-plugins-kit/api";
import { RATE, describe, profileOf, type Profile } from "../web/mimic.js";
import { limitOf, limitSpec } from "../web/timing.js";
import type { Access } from "./access.js";
import { GAME_NAME, STAGES, addWager, markUnlock, nextUnlock, type BoardGame, type BondStore } from "./bond.js";
import { dayOf } from "./json-file.js";
import { record as recordMemory, type LedgerStore } from "./ledger.js";
import { NAME_STYLE, countOpening, giveName, namedOf, openingOf, openingsView, removeOpening, renameOpening, takenNames, validName, type Opening, type PastGameLite } from "./openings-name.js";
import type { Records } from "./records.js";
import { extra } from "./style-parts.js";
import {
  INK_MAX,
  REFUSE_TEXT,
  STAKE_TEXT,
  applyOwe,
  fillClaim,
  herLines,
  lapseClaim,
  noteSettled,
  offerFor,
  offerList,
  payOwe,
  pickLine,
  refuse,
  refuseFor,
  setBet,
  settleBet,
  stakesFor,
  useGrip,
  welch,
  type Stake,
  type WagerBet,
  type WagerOwe,
} from "./wager.js";
import type { ToPage } from "./protocol.js";

/** 欠着的那一注页面上怎么写（「这盘你执后手」「她欠你一句「我下不过你」」）。 */
/** 一样赌注的名字和说明。 */
type StakeText = { stake: Stake; name: string; text: string };
/** 给页面的赌注那一块（棋缘 Q2）。 */
export interface WagerView {
  can: boolean;
  owe: { stake: Stake; loser: WagerOwe["loser"]; said: boolean; line: string | null; text: string; on: boolean } | null;
  cur: (StakeText & { by: WagerBet["by"] }) | null;
  offer: (StakeText & { more: boolean }) | null;
  refused: (StakeText & { why: string }) | null;
  claim: (StakeText & { lines: string[]; desc: string | null; max: number }) | null;
  grip: boolean;
  note: string | null;
  open: boolean;
  stakes: { stake: Stake; name: string; what: string }[];
  more: boolean;
}

export function oweText(o: Pick<WagerOwe, "stake" | "loser" | "line">): string {
  if (o.stake === "say") return o.loser === "you" ? `这盘你先认一句「${o.line ?? "愿赌服输"}」` : `她欠你一句「${o.line ?? ""}」`;
  return STAKE_TEXT[o.stake][o.loser];
}
/** 她赌赢了「起外号」：ending 多的一句。 */
export const NICK_STYLE = extra("wager", "她赌赢了「起外号」：给主人这盘那一路开局起个损他一点的外号，2–6 个汉字，用「」括起来说，别用不雅的字；");
/** 她赌赢了「题字」：ending 多的一句。 */
export const INK_STYLE = extra("wager", `她赌赢了「题字」：最后单独给这盘题一行字，用『』括起来，不超过 ${INK_MAX} 个字，可以损他一句；`);
/** 叫不了模型时她题的字。 */
export const INK_TPL = ["此局赢得不费力。", "落子太急，下回慢些。", "赌输了，认吧。", "这一盘，记你一笔。"];
/** 从她的话里取题字（『』括着的，最多 INK_MAX 个字）。 */
export function inkFromText(text: string | null): string | null {
  const m = text?.match(/『([^』]{1,40})』/);
  const t = m?.[1].trim();
  return t ? [...t].slice(0, INK_MAX).join("") : null;
}

/** 设置里的几样玩法（她提过、你打开了才算）。 */
export interface VariantPrefs {
  mirror: boolean;
  blitz: boolean;
  series: boolean;
  renju: boolean;
}
export type Variants = VariantPrefs;

/** 一个月一次评语。 */
const CRITIQUE_DAYS = 30;
const DAY = 86_400_000;

export interface Q2Deps {
  bond: BondStore;
  /** 能不能用某样、她照哪一段说话（src/access.ts；调试模式也在这里）。 */
  access(): Access;
  ledger: LedgerStore;
  records: Records;
  prefs(): VariantPrefs & { goSize?: number; temper?: import("./prefs.js").Temper };
  post(data: ToPage): void;
  /** 说一句台词（回她说的；说不了回 null）。 */
  sayLine(id: string, values?: Record<string, string | number>): string | null;
  /** 你在侧边栏说的一句记进这一局（「愿赌服输」）。 */
  youSaid(text: string): void;
  /** 上一盘（情绪延续那份）：结果、险不险。 */
  last(): { result: "you" | "her" | "draw"; close: boolean } | null;
  now(): number;
  log(text: string): void;
  /** 那一盘题了字（棋谱本里有这一页就写上）。 */
  ink?(rec: string, ink: { by: "you" | "her"; text: string }): void;
}

/** 这一局开局时 Q2 多给她的（拼进 bondOpening）。 */
export interface Q2Opening {
  state: string[];
  style: string;
  /** 换掉开局那句台词（她欠赌注先认、镜子局）。 */
  line?: string;
  lineValues?: Record<string, string | number>;
}

/** 终局多给她的。 */
export interface Q2End {
  event: string;
  style: string;
  onEnd?: (text: string | null) => void;
}

export interface EndInfo {
  game: BoardGame;
  mode: "play" | "guide";
  result: "you" | "her" | "draw";
  counted: boolean;
  undos: number;
  /** 这一局（开局判定、学你用）。 */
  lite: PastGameLite;
  handicap: boolean;
  /** 页面报的：她照你的习惯挑了几手。 */
  mimic: number;
  recordId?: string;
  /** 启蒙那一盘、复盘里换一手：不起名、不赌。 */
  special?: boolean;
}

const ym = (t: number) => dayOf(t).slice(0, 7);

export function bondPlay(d: Q2Deps) {
  const b = () => d.bond.data;
  const save = () => d.bond.save();
  /** 学你：每种棋的样子（对局记录算的，下完一局那种棋重算）。 */
  const profiles = new Map<BoardGame, Profile | null>();
  /** 她这一盘提了要赌什么（等你应）。 */
  let offer: { stake: Stake; game: BoardGame; list: Stake[]; i: number } | null = null;
  /** 你开的那一注她没应（这一盘开局前有效）。 */
  let refused: { stake: Stake; why: "lost" | "grip" } | null = null;
  /** 页面上的一句出错（起外号的名字不合格）。 */
  let note: string | null = null;
  /** 这一局：哪种棋、几手了、叫过开局名没有、能不能赌（对弈、不让子、还没落子）。 */
  let cur: { game: BoardGame; named: boolean; opening: Opening | null; canBet: boolean; rec?: string; lite: PastGameLite | null } | null = null;

  // ── 对局记录 ──

  /** 这种棋最近下完的几局（旧的在前）。 */
  function pastLite(game: BoardGame, max: number): PastGameLite[] {
    const out: PastGameLite[] = [];
    for (const row of d.records.list(0, 1000).rows) {
      if ((row.game ?? "gomoku") !== game || row.result === null) continue;
      const r = d.records.load(row.id);
      if (!r) continue;
      out.push({
        you: r.meta.you,
        moves: r.moves.map((m) => m.cell),
        ...(r.meta.size ? { size: r.meta.size } : {}),
        ...(r.meta.fen ? { fen: r.meta.fen } : {}),
        ...(r.meta.handicap ? { handicap: r.meta.handicap } : {}),
      });
      if (out.length >= max) break;
    }
    return out.reverse();
  }

  function profile(game: BoardGame): Profile | null {
    if (!profiles.has(game)) {
      try {
        profiles.set(game, profileOf(game, pastLite(game, 20)));
      } catch (e) {
        d.log(`学你：算你的样子出错了（${String(e)}）`);
        profiles.set(game, null);
      }
    }
    return profiles.get(game) ?? null;
  }

  /** 开局名第一次用时从对局记录数一遍（只数、不起名）。 */
  function seedOpenings() {
    const data = b();
    if (data.openSeeded) return;
    for (const game of ["gomoku", "xiangqi", "go"] as const)
      for (const g of pastLite(game, 200)) {
        const o = openingOf(game, g);
        if (o) countOpening(data.openings, o);
      }
    data.openSeeded = true;
    save();
  }

  // ── 设置里的玩法 ──

  /** 这一局开着哪几样（她提过、你打开了；镜子局、限时只在对弈；三局两胜、赌注不让子；连珠禁手只有五子棋）。 */
  function variants(game: BoardGame, mode: string, handicap: boolean): Variants {
    const p = d.prefs();
    const a = d.access();
    const play = mode === "play";
    return {
      mirror: play && p.mirror && a.can("mirror"),
      // 限时（只限你每一手）挑了档就算开着
      blitz: play && limitOf(p, game) !== "off" && a.can("blitz"),
      series: play && !handicap && p.series && a.can("series"),
      renju: game === "gomoku" && p.renju && a.can("renju"),
    };
  }

  // ── 推给页面 ──

  /** 每种棋上一次推给页面的（onlyChanged 时比一比，一样就不推）。 */
  const mimicSent = new Map<BoardGame, string>();
  /**
   * 推「学你」给页面。onlyChanged：只推变了的——页面每存一次设置都叫 prefsChanged，
   * 以前三种棋各推一条、页面各 render 一次（实测：新打开一次 34 条消息里 12 条是它，多 9 次整页 render）。
   */
  function sendMimic(game?: BoardGame, onlyChanged = false) {
    const a = d.access();
    // 学你的比例照她「当作」的那一段（调试时当作初识也给熟识那档，不然打开了也看不出来）
    const rate = a.can("mimic") ? (RATE[Math.max(1, a.stage)] ?? 0) : 0;
    for (const g of game ? [game] : (["gomoku", "xiangqi", "go"] as const)) {
      const msg = { type: "mimic" as const, game: g, profile: rate || a.can("mirror") ? profile(g) : null, rate };
      const key = JSON.stringify(msg);
      if (onlyChanged && mimicSent.get(g) === key) continue;
      mimicSent.set(g, key);
      d.post(msg);
    }
  }

  /** 上一次推给页面的性子（onlyChanged 时比一比）。 */
  let temperSent = "";
  /**
   * 推「性子」给页面：新局页「性子」那一行（prefs.temper，没有就是随她）。
   * 只给开不开；难度是不是棋逢对手、是不是对弈、镜子局，页面落子前自己看（三个 *-play.js）。
   */
  function sendTemper(onlyChanged = false) {
    const msg = { type: "temper" as const, on: (d.prefs().temper ?? "her") === "her", temperament: 0.5, base: null };
    const key = JSON.stringify(msg);
    if (onlyChanged && temperSent === key) return;
    temperSent = key;
    d.post(msg);
  }

  /** 欠一句到哪一档（「老对手」「知己」各多两句）。 */
  const tier = () => (d.access().can("wager3") ? 2 : d.access().can("wager2") ? 1 : 0);
  /** 能赌哪几样（「老对手」以后多三样）。 */
  const avail = () => stakesFor(d.access().can("wager2"));

  function wagerView(): WagerView {
    const w = b().wager;
    const a = d.access();
    const can = a.can("wager");
    const t = (s: Stake) => ({ stake: s, name: STAKE_TEXT[s].name, text: STAKE_TEXT[s].what });
    return {
      can,
      owe: w.owe ? { stake: w.owe.stake, loser: w.owe.loser, said: !!w.owe.said, line: w.owe.line ?? null, text: oweText(w.owe), on: !!w.owe.on } : null,
      cur: w.cur ? { ...t(w.cur.stake), by: w.cur.by } : null,
      offer: offer && can ? { ...t(offer.stake), more: offer.list.length > 1 } : null,
      refused: refused && can && cur?.canBet ? { ...t(refused.stake), why: REFUSE_TEXT[refused.why] } : null,
      claim: w.claim && can ? { ...t(w.claim.stake), lines: w.claim.stake === "say" ? herLines(tier()) : [], desc: w.claim.desc ?? null, max: INK_MAX } : null,
      grip: can && w.grips.some((g) => g.holder === "you"),
      note,
      open: !!cur?.canBet,
      stakes: avail().map((s) => ({ stake: s, name: STAKE_TEXT[s].name, what: STAKE_TEXT[s].what })),
      more: can && !(a.can("wager2") && a.can("wager3")),
    };
  }
  const sendWager = () => d.post({ type: "wager", wager: wagerView() });
  const sendSeries = () => d.post({ type: "series", series: b().series });
  const view = () => ({ openings: openingsView(b().openings) });

  function sendAll() {
    sendMimic();
    sendTemper();
    sendWager();
    sendSeries();
  }

  // ── 开局 ──

  /**
   * 开局时（对局记录开好以后）：赌注（欠着的这盘兑现、她想赌什么）、镜子局、三局两胜、学你、起过名的开局。
   * 回 state 几行、style、要不要换开局那句台词。
   */
  function opening(game: BoardGame, c: { mode: string; handicap: boolean; special?: boolean; rec?: string; away: boolean }): Q2Opening {
    const data = b();
    const w = data.wager;
    const out: Q2Opening = { state: [], style: "" };
    const v = variants(game, c.mode, c.handicap);
    const playable = c.mode === "play" && !c.handicap && !c.special;
    cur = { game, named: false, opening: null, canBet: false, ...(c.rec ? { rec: c.rec } : {}), lite: null };
    offer = null;
    refused = null;
    note = null;
    // 你赢了还没动手的那一注：欠一句没挑就由她挑（这一盘就说），起外号、题字没写就算了
    if (w.claim && !c.special) {
      lapseClaim(w);
      save();
    }
    // 赌注：欠着的这一盘兑现（对弈、不让子的下一盘，哪种棋都算）
    // 棋缘藏着（没有模型）：欠着的赌注先不兑现，留到接上模型（docs/standalone.md §15）
    // 久别回来那一盘开局说「好久没下了」：她欠的那句留到下一盘再说（不然那句被顶掉、这注却算兑现了）
    const holdSay = c.away && w.owe?.stake === "say" && w.owe.loser === "her";
    if (playable && w.owe && !w.owe.on && !d.access().hidden && !holdSay) {
      const o = applyOwe(w, c.rec)!;
      if (o.loser === "her" && o.stake === "say" && o.line) {
        // 欠一句：主人挑的那句，她开局得说出口（台词保证原话；久别那句让给它）
        out.state.push(`上一盘她赌输了「欠一句」：主人挑的那句是「${o.line}」，她开局已经别别扭扭地说出口了`);
        out.style += "那句已经说了，别再重复，嘴硬一点也行；";
        out.line = "wager-owe-say";
        out.lineValues = { what: o.line };
      } else if (o.loser === "her") {
        out.state.push(`上一盘她赌输了（赌的是：${STAKE_TEXT[o.stake].what}）：${STAKE_TEXT[o.stake].her}`);
        out.style += "开口先认赌输了这件事（愿赌服输），一句，嘴硬一点也行；";
        if (!c.away) out.line = "wager-pay";
      } else {
        out.state.push(`上一盘主人赌输了（赌的是：${STAKE_TEXT[o.stake].what}）：${oweText(o)}，插件已经照着摆好了`);
        out.style += "可以提一句他欠的赌注，别逼；";
      }
      save();
    } else if (playable && d.access().can("wager")) {
      cur.canBet = true;
      const last = d.last();
      const stake = offerFor(w, { can: true, at: d.now(), last, avail: avail() });
      if (stake && last) {
        offer = { stake, game, list: offerList(w, last, avail()), i: 0 };
        setBet(w, null, "her", game, d.now());
        save();
        out.state.push(`她想赌一盘「${STAKE_TEXT[stake].name}」：${STAKE_TEXT[stake].what}（侧边栏有「应了」「换一样」「不赌」，主人可以不应）`);
        out.style += "顺口提一句想赌什么，一句；";
      }
    }
    // 她攥着主人的把柄：隔了天、主人又输给她（或者攥了三天以上），开局翻出来
    const hg = w.grips.find((g) => g.holder === "her");
    const lastR = d.last()?.result;
    if (hg && playable && !c.away && !out.line && d.access().can("wager") && dayOf(d.now()) !== dayOf(hg.at) && (lastR === "her" || d.now() - hg.at > 3 * DAY)) {
      useGrip(w, "her");
      save();
      out.line = "wager-grip-her";
      out.state.push(`她攥着主人一个把柄（${dayOf(hg.at)} 那盘主人赌输了），这盘开局她翻出来了`);
      out.style += "顺着那个把柄笑他一句；";
    }
    if (v.mirror) {
      out.state.push("这是镜子局：她整盘照主人的习惯下（只在差不多好的几手里挑，不放水）");
      if (!out.line && !c.away) out.line = "mirror-open";
    }
    if (v.series) {
      const s = data.series && data.series.game === game ? data.series : null;
      out.state.push(`三局两胜：现在主人 ${s?.you ?? 0} : ${s?.her ?? 0} 她`);
    }
    if (v.blitz) {
      const p = d.prefs();
      const lim = limitSpec(game, limitOf(p, game), p.goSize) ?? limitSpec(game, "fast", p.goSize);
      out.state.push(`限时：主人每手限 ${Math.round((lim?.perMs ?? 0) / 1000)} 秒，超时算输；她不限时`);
    }
    if (v.renju) out.state.push("这局用连珠禁手：黑方三三、四四、长连不能下");
    // 学你：说得出主人的样子、她已经在学了
    if (d.access().can("mimic")) {
      const desc = describe(profile(game));
      const m = data.mimic[game];
      if (desc.length) out.state.push(`她最近在学主人的下法（主人${desc.join("、")}）${m?.last ? `，上一盘有 ${m.last} 手是照主人的习惯挑的` : ""}`);
    }
    // 起过名的开局
    const named = data.openings.filter((x) => x.game === game && x.name && !x.gone).slice(-2);
    if (named.length) out.state.push(`主人常下的开局她起过名：${named.map((x) => `「${x.name}」（${x.desc}）`).join("；")}`);
    sendWager();
    sendSeries();
    return out;
  }

  /**
   * 开局没有到新一段时，她可以多提的一样（一次一样）：新得的一样（她顺口说）> 每月第一盘 > 评语。都没有回 null（照旧挑旧事）。
   * 她真开了口才算提过（onEnd）。
   */
  function topic(game: BoardGame): { state: string; style: string; fallback: PluginReactionLine; onEnd: (text: string | null) => void } | null {
    const data = b();
    const t = d.now();
    const a = d.access();
    // 调试时不提「新得的」（都开着；她提了也记不进存档，会每盘都提）；每月、评语照提但不记「提过」，关掉调试一切照旧
    const u = a.debug ? null : nextUnlock(data, game);
    if (u) {
      return {
        state: `可以顺口提一句新的：${u.hint ?? u.text}`,
        style: "像随口一提，一句，别说「解锁」「升级」「恭喜」；",
        fallback: { kind: `unlock-${u.id}` },
        onEnd: (text) => {
          if (!text) return;
          markUnlock(data, u.id, d.now());
          save();
          d.post({ type: "bond-unlocks", ids: data.unlocked.map((x) => x.id) });
          sendAll();
          // 「她和你」页、页面的能不能用（access）跟着变
          sendBondView();
        },
      };
    }
    if (a.can("month") && data.topics.month !== ym(t)) {
      const prev = new Date(t);
      prev.setDate(0);
      const pm = ym(prev.getTime());
      const rows = d.records.list(0, 1000).rows.filter((r) => r.result !== null && ym(r.startedAt) === pm);
      if (rows.length >= 3) {
        const won = rows.filter((r) => r.result === "you").length;
        const best = d.ledger.data.items.filter((x) => ym(x.at) === pm && (x.kind === "chou" || x.kind === "en")).sort((a, b) => b.at - a.at)[0];
        return {
          state: `这是这个月第一盘：上个月（${Number(pm.slice(5))} 月）下了 ${rows.length} 盘，主人赢了 ${won} 盘${best ? `；上个月最记得的一件：${best.text}` : ""}`,
          style: "可以用一句说说上个月，别报流水账；",
          fallback: { kind: "bond-month", values: { n: rows.length, won } },
          onEnd: (text) => {
            if (!text || a.debug) return;
            data.topics.month = ym(d.now());
            save();
          },
        };
      }
    }
    if (a.can("critique") && t - (data.topics.critiqueAt ?? 0) >= CRITIQUE_DAYS * DAY) {
      const desc = describe(profile(game));
      if (desc.length >= 2)
        return {
          state: `可以挑一句主人${GAME_NAME[game]}棋风的毛病（她看出来的：主人${desc.join("；")}）`,
          style: "一句评语，像熟人直说，可以挑毛病，别刻薄、别报数；",
          fallback: { kind: "bond-critique", values: { what: desc[0].replace(/她/g, "我") } },
          onEnd: (text) => {
            if (!text || a.debug) return;
            data.topics.critiqueAt = d.now();
            save();
          },
        };
    }
    return null;
  }

  // ── 下棋当中 ──

  /** 每一手以后：下到认得出开局了，这一路她起过名就叫一声（一局一次，台词）。 */
  function onMoves(game: BoardGame, lite: PastGameLite) {
    if (!cur || cur.game !== game) return;
    cur.lite = lite;
    if (cur.canBet && lite.moves.length > 0) {
      // 你落了子就不能再改赌注了（她先走的那一手不算）
      const youFirst = game === "xiangqi" ? lite.you === "red" : lite.you === "black";
      if (lite.moves.length >= (youFirst ? 1 : 2)) {
        cur.canBet = false;
        offer = null;
        sendWager();
      }
    }
    if (cur.named) return;
    const o = openingOf(game, lite);
    if (!o || lite.moves.length < o.at) return;
    cur.named = true;
    cur.opening = o;
    const e = namedOf(b().openings, o.key, o.alias);
    // 起过的名字：她叫得出来（棋缘藏着时不叫，docs/standalone.md §15）
    if (e && d.access().can("naming")) d.sayLine("opening-name", { name: e.name! });
  }

  // ── 终局 ──

  function end(x: EndInfo): Q2End {
    const data = b();
    const w = data.wager;
    const events: string[] = [];
    let style = "";
    let onEnd: ((text: string | null) => void) | undefined;
    const at = d.now();
    // 学你：这一盘她挑了几手
    if (x.mode === "play" && !x.special) data.mimic[x.game] = { last: x.mimic, at };
    profiles.delete(x.game);
    // 赌注：这一盘赌了的结算；欠着的这一盘兑现了
    const ends: ((text: string | null) => void)[] = [];
    let nickFor: Opening | null = null;
    if (w.cur && !x.special) {
      const stake = w.cur.stake;
      const nm = STAKE_TEXT[stake].name;
      const op = stake === "nick" ? openingOf(x.game, x.lite) : null;
      const open = op && !op.std ? op : null;
      const rec = x.recordId ? { rec: x.recordId } : {};
      const r = settleBet(w, { result: x.result, at, ...rec, tier: tier(), open: open ? { key: open.key, desc: open.desc } : null });
      if (r.kind === "void") events.push(x.result === "draw" ? "这盘赌了，可是和了，这一注作废。" : "这盘赌的是「起外号」，可这盘的开局太常见、认不出是哪一路，这一注作废。");
      else if (r.kind === "owe") {
        events.push(`这盘赌的是「${nm}」：${r.owe.loser === "you" ? "主人输了，下一盘" : "她输了，下一盘"}${oweText(r.owe).replace(/^这盘/, "")}。`);
        style += extra("wager", "顺带提一句赌注的结果（谁欠谁），一句；");
      } else if (r.kind === "claim") {
        const what = { say: "她欠主人一句，主人在侧边栏挑她下一盘开局说哪句", nick: `这盘那一路开局（${r.claim.desc ?? ""}）的外号由主人起`, ink: "这盘的题字由主人写" }[r.claim.stake];
        events.push(`这盘赌的是「${nm}」：她输了，${what}。`);
        style += extra("wager", "认一句这注输了，嘴硬一点也行，一句；");
      } else if (r.stake === "grip") {
        const you = r.winner === "you";
        events.push(you ? "这盘赌的是「把柄」：她输了，主人攥着她一个把柄，以后能翻一次旧账。" : "这盘赌的是「把柄」：主人输了，她攥着主人一个把柄，以后能翻一次旧账。");
        style += extra("wager", "顺带提一句把柄归谁了，一句；");
        recordMemory(d.ledger.data, [you ? { kind: "chou", key: "wager-grip", text: "她赌输了，你攥着她一个把柄" } : { kind: "qu", key: "wager-grip", text: "你赌输了，她攥着你一个把柄" }], { at, game: x.game, ...rec });
        d.ledger.save();
      } else if (r.stake === "nick" && open) {
        events.push(`这盘赌的是「起外号」：主人输了，她给主人这盘那一路开局（${open.desc}）起外号。`);
        style += NICK_STYLE;
        nickFor = open;
      } else if (r.stake === "ink") {
        events.push("这盘赌的是「题字」：主人输了，这盘的题字由她写。");
        style += INK_STYLE;
        ends.push((text) => {
          const ink = inkFromText(text) ?? INK_TPL[Math.floor(at / 1000) % INK_TPL.length];
          noteSettled(w, at, ink);
          save();
          if (x.recordId) d.ink?.(x.recordId, { by: "her", text: ink });
          sendWager();
        });
      }
    }
    if (w.owe?.on && !x.special) {
      const o = payOwe(w, x.counted);
      if (o) {
        addWager(data, { at, game: x.game, ...(x.recordId ? { recordId: x.recordId } : {}) });
        if (o.loser === "you") {
          recordMemory(d.ledger.data, [{ kind: "en", key: "wager-paid", text: "你兑现了赌注" }], { at, game: x.game, ...(x.recordId ? { rec: x.recordId } : {}) });
          d.ledger.save();
        }
      }
    }
    w.lastUndos = x.undos;
    // 三局两胜
    const v = variants(x.game, x.mode, x.handicap);
    if (v.series && !x.special) {
      const s = data.series && data.series.game === x.game ? data.series : { game: x.game, you: 0, her: 0, at };
      if (x.result === "you") s.you++;
      else if (x.result === "her") s.her++;
      s.at = at;
      if (s.you >= 2 || s.her >= 2) {
        events.push(`三局两胜这一场完了：${s.you > s.her ? `主人 ${s.you} : ${s.her} 赢了` : `她 ${s.her} : ${s.you} 赢了`}。`);
        style += "带一句三局两胜的结果；";
        data.series = null;
      } else {
        data.series = s;
        events.push(`三局两胜：现在主人 ${s.you} : ${s.her} 她。`);
      }
    } else if (data.series && data.series.game === x.game && x.mode === "play" && !x.special) data.series = null;
    // 开局起名：算了的局、不是启蒙那一盘
    if (x.counted && !x.special) {
      seedOpenings();
      const o = openingOf(x.game, x.lite);
      if (o) {
        const { entry, due } = countOpening(data.openings, o);
        if (entry && due && d.access().can("naming")) {
          events.push(`这路开局主人下了 ${entry.n} 次了（${o.desc}），她还没给起名。`);
          style += NAME_STYLE;
          onEnd = (text) => {
            const name = giveName(data.openings, entry, o, text, d.now());
            save();
            d.post({ type: "opening-named", name, game: x.game });
            sendBondView();
          };
        }
      }
    }
    // 她赌赢了「起外号」：这一路开局的名字她来起（盖过平常的起名）
    if (nickFor) {
      const o = nickFor;
      const entry = data.openings.find((e) => e.key === o.key) ?? countOpening(data.openings, o).entry;
      if (entry) {
        onEnd = (text) => {
          const name = giveName(data.openings, entry, o, text, d.now());
          entry.nick = true;
          noteSettled(w, at, name);
          save();
          d.post({ type: "opening-named", name, game: x.game });
          sendBondView();
          sendWager();
        };
      }
    }
    if (onEnd) ends.unshift(onEnd);
    save();
    sendWager();
    sendSeries();
    sendMimic(x.game);
    cur = null;
    return { event: events.join(""), style, ...(ends.length ? { onEnd: (text: string | null) => ends.forEach((f) => f(text)) } : {}) };
  }

  let sendBondView = () => {};

  // ── 页面发来的 ──

  function setWager(stake: Stake | null) {
    if (!cur?.canBet || (stake && !avail().includes(stake))) return sendWager();
    const w = b().wager;
    const by = offer && stake === offer.stake ? "her" : "you";
    // 你开的她可以不应（一天一次，有由头）
    const why = stake && by === "you" ? refuseFor(w, stake, d.now()) : null;
    if (stake && why) {
      refuse(w, d.now());
      refused = { stake, why };
      offer = null;
      save();
      d.sayLine("wager-refuse", { what: STAKE_TEXT[stake].name });
      return sendWager();
    }
    setBet(w, stake, by, cur.game, d.now(), cur.rec);
    offer = null;
    refused = null;
    save();
    if (stake) d.sayLine("wager-set", { what: STAKE_TEXT[stake].what });
    sendWager();
  }

  /** 她提的那样你想换一样：往她想赌的下一样挑。 */
  function swapOffer() {
    if (offer && cur?.canBet && offer.list.length > 1) {
      offer.i = (offer.i + 1) % offer.list.length;
      offer.stake = offer.list[offer.i];
    }
    sendWager();
  }

  /** 你赢了「欠一句」：挑她下一盘开局说哪句。 */
  function pickWagerLine(line: string) {
    if (pickLine(b().wager, line, tier())) save();
    sendWager();
  }

  /** 你赢了「起外号」：给那一路开局起名。 */
  function nameNick(raw: string) {
    const w = b().wager;
    const c = w.claim;
    if (!c || c.stake !== "nick" || !c.key) return sendWager();
    const data = b();
    const name = raw.trim();
    let e = data.openings.find((x) => x.key === c.key);
    const taken = takenNames(data.openings).filter((n) => n !== e?.name);
    if (!validName(name, taken)) {
      note = /^[一-鿿]{2,6}$/.test(name) ? "这个名字用过了，或者不太好听，换一个" : "外号要 2–6 个汉字";
      return sendWager();
    }
    if (!e) {
      e = { key: c.key, game: c.game, n: 1, desc: c.desc ?? "" };
      data.openings.push(e);
    }
    e.name = name;
    e.by = "you";
    e.at = d.now();
    delete e.gone;
    delete e.nick;
    fillClaim(w, "nick", name);
    note = null;
    save();
    d.sayLine("wager-nick", { name });
    sendWager();
    sendBondView();
  }

  /** 你赢了「题字」：给那一盘题一行。 */
  function writeInk(raw: string) {
    const w = b().wager;
    const c = w.claim;
    const text = [...raw.replace(/\s+/g, " ").trim()].slice(0, INK_MAX).join("");
    if (!c || c.stake !== "ink" || !text) return sendWager();
    fillClaim(w, "ink", text);
    save();
    if (c.rec) d.ink?.(c.rec, { by: "you", text });
    d.sayLine("wager-ink");
    sendWager();
  }

  /** 你赢了这注、不挑了：欠一句由她挑，起外号、题字算了。 */
  function skipClaim() {
    if (b().wager.claim) {
      lapseClaim(b().wager);
      save();
    }
    sendWager();
  }

  /** 你翻她的旧账（用掉你攥着的把柄）。 */
  function flipGrip() {
    const g = useGrip(b().wager, "you");
    if (g) {
      save();
      d.sayLine("wager-grip-you");
    }
    sendWager();
  }

  function welchWager() {
    const o = welch(b().wager);
    if (!o) return sendWager();
    recordMemory(d.ledger.data, [{ kind: "qu", key: "wager-welch", text: `你赖了一次赌注（${STAKE_TEXT[o.stake].name}）`, crack: true }], { at: d.now(), game: cur?.game ?? o.game, ...(cur?.rec ? { rec: cur.rec } : {}) });
    d.ledger.save();
    save();
    d.sayLine("wager-welch");
    sendWager();
    sendBondView();
  }

  function owned() {
    const o = b().wager.owe;
    if (!o || o.loser !== "you" || o.stake !== "say" || o.said) return;
    o.said = true;
    save();
    d.youSaid(`……${o.line ?? "愿赌服输"}。`);
    d.sayLine("wager-said");
    sendWager();
  }

  function rename(key: string, name: string) {
    const e = b().openings.find((x) => x.key === key);
    const nick = !!e?.nick && e.by === "her" ? e.name : null;
    const why = renameOpening(b().openings, key, name);
    if (!why) {
      // 她赌赢了起的外号你改了：照样改，算赖账（她记一件「趣」）
      if (nick && e) {
        delete e.nick;
        recordMemory(d.ledger.data, [{ kind: "qu", key: "wager-welch", text: `你把她起的外号「${nick}」改了`, crack: true }], { at: d.now(), game: e.game });
        d.ledger.save();
        d.sayLine("wager-welch");
      }
      save();
    }
    d.post({ type: "opening-rename", key, error: why });
    sendBondView();
  }

  function forget(key: string) {
    if (removeOpening(b().openings, key)) save();
    sendBondView();
  }

  /** 设置里关了三局两胜：那一场不打了。 */
  function prefsChanged() {
    if (!d.prefs().series && b().series) {
      b().series = null;
      save();
      sendSeries();
    }
    sendMimic(undefined, true);
    sendTemper(true);
  }

  /** 清掉棋缘以后：缓存也清。 */
  function reset() {
    profiles.clear();
    offer = null;
    cur = null;
    sendAll();
  }

  return {
    variants,
    opening,
    topic,
    onMoves,
    end,
    view,
    sendAll,
    sendMimic,
    setWager,
    swapOffer,
    pickWagerLine,
    nameNick,
    writeInk,
    skipClaim,
    flipGrip,
    welchWager,
    owned,
    rename,
    forget,
    prefsChanged,
    reset,
    stageLine: (s: number) => STAGES[s]?.line ?? "",
    set onBond(f: () => void) {
      sendBondView = f;
    },
  };
}

export type BondPlay = ReturnType<typeof bondPlay>;
