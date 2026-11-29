// 赌注（docs/board-games/bond.md §3.3「赌注」、decisions.md §11 第 3 条）：只赌插件自己兑现得了的。
// 赌注的几种（要有点意思，不能只是数字）：
//   · 规矩：执后手、不许悔棋——下一盘照着摆。
//   · 欠一句：赢的人挑一句输的人难开口的话（按棋缘越深越难开口），下一盘开局输的人得说。
//   · 起外号：赢的人给这盘那一路开局起名（她赢了起个损你的）。
//   · 把柄：赢的人攥着，以后翻一次旧账。
//   · 题字：赢的人给这盘题一行（≤ 20 字），收进棋谱本那一页。
// 「棋友」开前三样（she 提过「赌一盘」，access wager），「老对手」开后三样（wager2），「知己」欠一句多几句（wager3）。
// 谁提：她看上一盘挑一样提（一天一次），你也能自己开赌；你开的她可以不应（一天最多一次，有个由头）。
// 下完：分出输赢记一笔，和棋作废；你欠的可以「不认这个」（她记一件「趣」，别的不罚）。不赌钱、不赌你的时间、不碰桌面上的东西。
// 纯函数；数据存在 bond.json 的 wager（src/bond.ts）。

import { dayOf } from "./json-file.js";
import type { BoardGame } from "./bond.js";

export type Stake = "second" | "undo" | "say" | "nick" | "grip" | "ink";
export const STAKES: Stake[] = ["second", "undo", "say", "nick", "grip", "ink"];
/** 「老对手」以后才有的（access wager2）。 */
export const BIG_STAKES: readonly Stake[] = ["nick", "grip", "ink"];
export type Side = "you" | "her";

/** 页面上的字：名字、一行怎么兑现；规矩那两样还有谁输了下一盘怎样。 */
export const STAKE_TEXT: Record<Stake, { name: string; what: string; you: string; her: string }> = {
  second: { name: "执后手", what: "输的人下一盘执后手", you: "这盘你执后手", her: "这盘她执后手，你先走" },
  undo: { name: "不许悔棋", what: "输的人下一盘一手也不许悔", you: "这盘你不许悔棋", her: "这盘她先认一句" },
  say: { name: "欠一句", what: "赢的人挑一句，输的人下一盘开局得说", you: "这盘你先认一句", her: "这盘她开局先说那一句" },
  nick: { name: "起外号", what: "赢的人给这盘那一路开局起个外号", you: "", her: "" },
  grip: { name: "把柄", what: "赢的人攥着，以后能翻一次旧账", you: "", her: "" },
  ink: { name: "题字", what: "赢的人给这盘题一行，收进棋谱本", you: "", her: "" },
};

/** 欠一句：她输了，你挑她说哪句（按棋缘一档比一档难开口）。0 档「棋友」，1 档「老对手」（wager2），2 档「知己」（wager3）。 */
export const HER_LINES: readonly (readonly string[])[] = [
  ["你这盘下得好", "我输了"],
  ["我下不过你", "下次让着我点"],
  ["和你下棋挺好的", "其实我在等你来下"],
];
/** 欠一句：你输了，她挑你说哪句（她挑最难开口的那一档）。 */
export const YOU_LINES: readonly string[] = ["愿赌服输", "还是你厉害", "我棋臭"];
/** 起外号、题字：你赢了、没写就开了下一盘——这一注算了。题字最多几个字。 */
export const INK_MAX = 20;

export interface WagerBet {
  stake: Stake;
  by: Side;
  game: BoardGame;
  at: number;
  rec?: string;
}

export interface WagerOwe {
  stake: Stake;
  loser: Side;
  /** 哪种棋那一盘输的（下一盘哪种棋都兑现）。 */
  game: BoardGame;
  at: number;
  from?: string;
  /** 正在兑现的那一盘（开局时标上；那一盘下完才算兑现）。 */
  on?: string;
  /** 欠一句：要说的那一句。 */
  line?: string;
  /** 「欠一句」你点了「认了」。 */
  said?: boolean;
}

/** 你赢了、要你动一下手的（挑她欠的那句、起外号、题字）：下一盘开局前有效。 */
export interface WagerClaim {
  stake: "say" | "nick" | "ink";
  game: BoardGame;
  at: number;
  /** 赢下的那一盘。 */
  rec?: string;
  /** 起外号：那一路开局（开局名的 key、说明）。 */
  key?: string;
  desc?: string;
}

/** 把柄：谁攥着、哪一盘赢来的。 */
export interface WagerGrip {
  holder: Side;
  game: BoardGame;
  at: number;
  rec?: string;
}

export interface WagerPast {
  at: number;
  game: BoardGame;
  stake: Stake;
  by: Side;
  /** 谁输了；draw 作废。 */
  loser: Side | "draw";
  /** 兑现了、赖了、还欠着、作废。 */
  end: "paid" | "welched" | "owed" | "void";
  /** 赌的那一盘。 */
  rec?: string;
  /** 说了哪句、起了什么外号、题了什么字。 */
  note?: string;
}

export interface WagerData {
  /** 这一盘赌的（下完结算）。 */
  cur?: WagerBet;
  /** 欠着的（下一盘兑现）。 */
  owe?: WagerOwe;
  /** 你赢了、等你挑 / 写的。 */
  claim?: WagerClaim;
  /** 攥着的把柄（每边最多一个，新的顶掉旧的）。 */
  grips: WagerGrip[];
  /** 她提过赌注的那天（一天最多一次）。 */
  offerDay?: string;
  /** 她不应你的那天（一天最多一次）。 */
  refuseDay?: string;
  /** 上一盘你悔了几次（她挑「不许悔棋」用）。 */
  lastUndos?: number;
  history: WagerPast[];
}

export const emptyWager = (): WagerData => ({ grips: [], history: [] });
export const WAGER_KEEP = 50;

const isStake = (v: unknown): v is Stake => typeof v === "string" && (STAKES as string[]).includes(v);
const isSide = (v: unknown): v is Side => v === "you" || v === "her";
const isGame = (v: unknown): v is BoardGame => v === "gomoku" || v === "go" || v === "xiangqi";
const str = (v: unknown, max = 200) => (typeof v === "string" && v.length <= max ? v : undefined);

/** 能赌哪几样（big：「老对手」以后）。 */
export const stakesFor = (big: boolean): Stake[] => STAKES.filter((s) => big || !BIG_STAKES.includes(s));
/** 欠一句：她能欠哪几句（tier：0–2，到哪一档）。 */
export const herLines = (tier: number): string[] => HER_LINES.slice(0, Math.max(0, Math.min(2, tier)) + 1).flat();
/** 欠一句：你输了，她挑你说哪句（到哪一档挑哪一档的）。 */
export const youLine = (tier: number): string => YOU_LINES[Math.max(0, Math.min(YOU_LINES.length - 1, tier))];

/**
 * 她想赌什么，按她最想的排（第一样她先提，「换一样」往后挑）：上一盘你悔棋多 → 不许悔棋；
 * 你刚赢她 → 能扳回面子的（把柄、起外号）、欠一句；她险胜 → 压着你的（执后手、题字）。只排 avail 里有的。
 */
export function offerList(w: WagerData, last: { result: "you" | "her" | "draw"; close: boolean }, avail: readonly Stake[]): Stake[] {
  const want: Stake[] = [];
  if ((w.lastUndos ?? 0) >= 2) want.push("undo");
  if (last.result === "you") want.push("grip", "nick", "say");
  else want.push("second", "ink", "say");
  want.push(...STAKES);
  return [...new Set(want)].filter((s) => avail.includes(s));
}

/** 她今天想不想提：开了赌注、今天还没提过、上一盘很近（她险胜）或者你刚赢她、没有欠着 / 正赌着的。回她最想的那样（没有回 null）。 */
export function offerFor(
  w: WagerData,
  c: { can: boolean; at: number; last: { result: "you" | "her" | "draw"; close: boolean } | null; avail?: readonly Stake[] },
): Stake | null {
  if (!c.can || w.owe || w.cur || !c.last) return null;
  if (w.offerDay === dayOf(c.at)) return null;
  if (!(c.last.result === "you" || c.last.close)) return null;
  return offerList(w, c.last, c.avail ?? stakesFor(false))[0] ?? null;
}

/** 你开的这一注她应不应：一天最多不应一次，要有由头——刚输给你的就是这一样；把柄你手里已经攥着她一个。回由头（应了回 null）。 */
export function refuseFor(w: WagerData, stake: Stake, at: number): "lost" | "grip" | null {
  if (w.refuseDay === dayOf(at)) return null;
  if (stake === "grip" && w.grips.some((g) => g.holder === "you")) return "grip";
  const last = [...w.history].reverse().find((h) => h.end !== "void");
  if (last && last.stake === stake && last.loser === "her") return "lost";
  return null;
}
/** 她不应时页面上那一行。 */
export const REFUSE_TEXT: Record<"lost" | "grip", string> = {
  lost: "上一回她就输在这一样上，这回不赌这个。换一样，或者这盘不赌。",
  grip: "你手里已经攥着她一个把柄了。换一样，或者这盘不赌。",
};

/** 定下这一盘的赌注（null：不赌）。她提的那天记下（不管你应没应）。 */
export function setBet(w: WagerData, stake: Stake | null, by: Side, game: BoardGame, at: number, rec?: string) {
  if (by === "her") w.offerDay = dayOf(at);
  if (!stake) {
    delete w.cur;
    return;
  }
  w.cur = { stake, by, game, at, ...(rec ? { rec } : {}) };
}

/** 她不应：记下今天不应过。 */
export function refuse(w: WagerData, at: number) {
  w.refuseDay = dayOf(at);
}

function remember(w: WagerData, p: WagerPast) {
  w.history = [...w.history, p].slice(-WAGER_KEEP);
}

function last(w: WagerData, at: number): WagerPast | undefined {
  return [...w.history].reverse().find((x) => x.at === at);
}

/** 结算出来的：要么欠着下一盘兑现（owe），要么你赢了等你动手（claim），要么当场兑现（她起外号、她题字、把柄）。 */
export type Settled =
  | { kind: "void" }
  | { kind: "owe"; owe: WagerOwe }
  | { kind: "claim"; claim: WagerClaim }
  | { kind: "now"; stake: Stake; winner: Side };

/**
 * 赌了的这一盘下完：分出输赢就结算，和了作废。tier：欠一句到哪一档（她挑你说哪句用）。
 * 起外号要那一盘认得出的、不是常见定式的开局（open）；认不出就作废。
 */
export function settleBet(
  w: WagerData,
  r: { result: "you" | "her" | "draw"; at: number; rec?: string; tier?: number; open?: { key: string; desc: string } | null },
): Settled {
  const b = w.cur;
  if (!b) return { kind: "void" };
  delete w.cur;
  const rec = r.rec ? { rec: r.rec } : {};
  if (r.result === "draw" || (b.stake === "nick" && !r.open)) {
    remember(w, { at: r.at, game: b.game, stake: b.stake, by: b.by, loser: "draw", end: "void", ...rec });
    return { kind: "void" };
  }
  const loser: Side = r.result === "you" ? "her" : "you";
  const winner: Side = loser === "you" ? "her" : "you";
  if (b.stake === "second" || b.stake === "undo" || (b.stake === "say" && loser === "you")) {
    w.owe = { stake: b.stake, loser, game: b.game, at: r.at, ...(r.rec ? { from: r.rec } : {}), ...(b.stake === "say" ? { line: youLine(r.tier ?? 0) } : {}) };
    remember(w, { at: r.at, game: b.game, stake: b.stake, by: b.by, loser, end: "owed", ...rec, ...(w.owe.line ? { note: w.owe.line } : {}) });
    return { kind: "owe", owe: w.owe };
  }
  if (b.stake === "grip") {
    w.grips = [...w.grips.filter((g) => g.holder !== winner), { holder: winner, game: b.game, at: r.at, ...rec }];
    remember(w, { at: r.at, game: b.game, stake: b.stake, by: b.by, loser, end: "owed", ...rec });
    return { kind: "now", stake: b.stake, winner };
  }
  // 欠一句（她输）、起外号、题字：你赢了等你挑 / 写；她赢了当场（起外号、题字由她来）
  remember(w, { at: r.at, game: b.game, stake: b.stake, by: b.by, loser, end: winner === "you" ? "owed" : "paid", ...rec });
  if (winner === "her") return { kind: "now", stake: b.stake, winner };
  w.claim = { stake: b.stake as WagerClaim["stake"], game: b.game, at: r.at, ...rec, ...(b.stake === "nick" && r.open ? { key: r.open.key, desc: r.open.desc } : {}) };
  return { kind: "claim", claim: w.claim };
}

/** 当场兑现了的（她起的外号、她题的字）：那一笔记成兑现、记下写了什么。 */
export function noteSettled(w: WagerData, at: number, note: string) {
  const h = last(w, at);
  if (h) h.note = note;
}

/** 欠一句：你挑了她说哪句（得在能挑的那几句里）。回欠着的那一注。 */
export function pickLine(w: WagerData, line: string, tier: number): WagerOwe | null {
  const c = w.claim;
  if (!c || c.stake !== "say" || !herLines(tier).includes(line)) return null;
  delete w.claim;
  w.owe = { stake: "say", loser: "her", game: c.game, at: c.at, ...(c.rec ? { from: c.rec } : {}), line };
  const h = last(w, c.at);
  if (h) h.note = line;
  return w.owe;
}

/** 起外号、题字：你写好了。回那一笔（不对的回 null）。 */
export function fillClaim(w: WagerData, stake: "nick" | "ink", note: string): WagerClaim | null {
  const c = w.claim;
  if (!c || c.stake !== stake) return null;
  delete w.claim;
  const h = last(w, c.at);
  if (h) {
    h.end = "paid";
    h.note = note;
  }
  return c;
}

/**
 * 下一盘开局：你赢了还没动手的这一注收掉——欠一句没挑就由她挑（第一句）变成欠着的；起外号、题字没写就算了。
 * 回变成欠着的那一注（欠一句），别的回 null。
 */
export function lapseClaim(w: WagerData): WagerOwe | null {
  const c = w.claim;
  if (!c) return null;
  if (c.stake === "say") return pickLine(w, HER_LINES[0][0], 0);
  delete w.claim;
  const h = last(w, c.at);
  if (h) h.end = "void";
  return null;
}

/** 翻旧账：用掉谁的把柄。回那一个（没有回 null）。 */
export function useGrip(w: WagerData, holder: Side): WagerGrip | null {
  const g = w.grips.find((x) => x.holder === holder);
  if (!g) return null;
  w.grips = w.grips.filter((x) => x !== g);
  const h = last(w, g.at);
  if (h && h.stake === "grip") h.end = "paid";
  return g;
}

/** 这一盘照欠着的那一注下（开局时）。回那一注（没有回 null）。 */
export function applyOwe(w: WagerData, rec: string | undefined): WagerOwe | null {
  if (!w.owe) return null;
  w.owe.on = rec ?? "live";
  return w.owe;
}

function close(w: WagerData, end: "paid" | "welched") {
  const o = w.owe;
  if (!o) return;
  const h = [...w.history].reverse().find((x) => x.end === "owed" && x.at === o.at);
  if (h) h.end = end;
  delete w.owe;
}

/** 你赖账（只有你欠的能赖）。回赖掉的那一注。 */
export function welch(w: WagerData): WagerOwe | null {
  const o = w.owe;
  if (!o || o.loser !== "you") return null;
  close(w, "welched");
  return o;
}

/** 兑现那一盘下完了：算了的局才算兑现（没算的局——开局就认输、乱点——还欠着，下一盘再兑现）。回兑现了的那一注。 */
export function payOwe(w: WagerData, counted: boolean): WagerOwe | null {
  const o = w.owe;
  if (!o?.on) return null;
  if (!counted) {
    delete o.on;
    return null;
  }
  close(w, "paid");
  return o;
}

export function parseWager(raw: unknown): WagerData {
  const w = emptyWager();
  if (!raw || typeof raw !== "object") return w;
  const o = raw as Record<string, unknown>;
  const bet = o.cur as Record<string, unknown> | undefined;
  if (bet && isStake(bet.stake) && isSide(bet.by) && isGame(bet.game) && typeof bet.at === "number")
    w.cur = { stake: bet.stake, by: bet.by, game: bet.game, at: bet.at, ...(typeof bet.rec === "string" ? { rec: bet.rec } : {}) };
  const owe = o.owe as Record<string, unknown> | undefined;
  if (owe && isStake(owe.stake) && isSide(owe.loser) && isGame(owe.game) && typeof owe.at === "number") {
    const line = str(owe.line, 40);
    w.owe = {
      stake: owe.stake,
      loser: owe.loser,
      game: owe.game,
      at: owe.at,
      ...(typeof owe.from === "string" ? { from: owe.from } : {}),
      ...(typeof owe.on === "string" ? { on: owe.on } : {}),
      // 老存档的「欠一句」没有那一句：照以前的「愿赌服输」
      ...(line ? { line } : owe.stake === "say" && owe.loser === "you" ? { line: YOU_LINES[0] } : {}),
      ...(owe.said === true ? { said: true } : {}),
    };
  }
  const cl = o.claim as Record<string, unknown> | undefined;
  if (cl && (cl.stake === "say" || cl.stake === "nick" || cl.stake === "ink") && isGame(cl.game) && typeof cl.at === "number")
    w.claim = {
      stake: cl.stake,
      game: cl.game,
      at: cl.at,
      ...(str(cl.rec) ? { rec: str(cl.rec)! } : {}),
      ...(str(cl.key) ? { key: str(cl.key)! } : {}),
      ...(str(cl.desc) ? { desc: str(cl.desc)! } : {}),
    };
  if (Array.isArray(o.grips))
    for (const g of o.grips)
      if (g && typeof g === "object" && isSide(g.holder) && isGame(g.game) && typeof g.at === "number" && !w.grips.some((x) => x.holder === g.holder))
        w.grips.push({ holder: g.holder, game: g.game, at: g.at, ...(str(g.rec) ? { rec: str(g.rec)! } : {}) });
  if (typeof o.offerDay === "string") w.offerDay = o.offerDay;
  if (typeof o.refuseDay === "string") w.refuseDay = o.refuseDay;
  if (typeof o.lastUndos === "number" && o.lastUndos >= 0) w.lastUndos = Math.round(o.lastUndos);
  if (Array.isArray(o.history))
    w.history = o.history
      .filter((h): h is Record<string, unknown> => !!h && typeof h === "object")
      .filter((h) => typeof h.at === "number" && isGame(h.game) && isStake(h.stake) && isSide(h.by) && (isSide(h.loser) || h.loser === "draw"))
      .map((h) => ({
        at: h.at as number,
        game: h.game as BoardGame,
        stake: h.stake as Stake,
        by: h.by as Side,
        loser: h.loser as Side | "draw",
        end: (h.end === "paid" || h.end === "welched" || h.end === "void" ? h.end : "owed") as WagerPast["end"],
        ...(str(h.rec) ? { rec: str(h.rec)! } : {}),
        ...(str(h.note, 40) ? { note: str(h.note, 40)! } : {}),
      }))
      .slice(-WAGER_KEEP);
  return w;
}

/** 那一盘题的字（棋谱本收页时带上）。 */
export function inkOf(w: WagerData, rec: string): { by: Side; text: string } | null {
  const h = [...w.history].reverse().find((x) => x.rec === rec && x.stake === "ink" && x.end === "paid" && x.note);
  return h ? { by: h.loser === "you" ? "her" : "you", text: h.note! } : null;
}
