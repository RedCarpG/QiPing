// 棋缘 Q3（docs/board-games/bond.md §3.4、§3.7、§3.8、plan-done.md §9 Q3）接到三种棋上：棋谱本、一局完了的小结带棋缘的事、邀约（不再自己写长期记忆：大事走报事迹，src/deeds.ts）。
// 这里是插件那一半的编排（终局后判、页面发来的消息、开局时的邀约那句）；判法在各自的纯函数里：
// src/album.ts（哪局能收、存副本、导出）、src/invite.ts（什么时候约）。
// 数据：棋谱本在 album.json + album/；邀约的状态在 bond.json（旧文件读得进来，没有的补默认）。

import { mkdirSync, writeFileSync } from "node:fs";
import type { PluginReactionLine, PluginStatus, PluginTalkRequest } from "cirra-plugins-kit/api";
import type { Access } from "./access.js";
import { ALBUM, AlbumStore, albumList, albumMarkdown, albumReasons, cleanInscription, exportFiles, keyTurn, pageView, recordReasons, templateInscription, type AlbumFacts, type AlbumReason } from "./album.js";
import { GAME_NAME, MILESTONES, STAGES, addInvite, nextUnlock, type BoardGame, type BondLevel, type BondStore, type GameOutcome } from "./bond.js";
import { inviteAnswered, inviteCheck, inviteOf, inviteSent, inviteTimer, openCheck, openSaid, youPlayed, acceptedDone, type GamesInvite, type InviteAnswer, type InviteFreq, type InviteReason } from "./invite.js";
import { dayOf } from "./json-file.js";
import type { LedgerItem, LedgerStore } from "./ledger.js";
import type { HandedOut, OutFile } from "./hand-out.js";
import { namedOf, openingOf, type PastGameLite } from "./openings-name.js";
import type { GameRecord, Records } from "./records.js";
import { STAKE_TEXT, inkOf } from "./wager.js";
import type { ToPage } from "./protocol.js";

export interface Q3Prefs {
  /** 她约你下棋：常约 / 偶尔（默认）/ 不约。 */
  invite: InviteFreq;
}

export interface Q3Deps {
  bond: BondStore;
  /** 能不能用某样（src/access.ts）：邀约、调试模式（调试时下的不进棋谱本）。 */
  access(): Access;
  ledger: LedgerStore;
  records: Records;
  album: AlbumStore;
  prefs(): Q3Prefs;
  post(data: ToPage): void;
  /** 叫她用模型说一句（题记）；叫不了回 null。 */
  talk(req: Omit<PluginTalkRequest, "onText">): Promise<string | null>;
  /** 说一句台词（回她说的；说不了回 null）。 */
  sayLine(id: string, values?: Record<string, string | number>): string | null;
  /** 上一盘（她输了不服那个由头）。 */
  last(): { result: "you" | "her" | "draw"; mode: string; at: number } | null;
  /** 导出时写进 exports/ 以后交出去（单独运行：浏览器下载、桌面版另存为，src/hand-out.ts）；不给就只写进 exports/。 */
  handOut?: (files: OutFile[], done: (r: HandedOut | null) => void) => void;
  /** 存数据的文件夹里的一个文件（导出用）。 */
  path(name: string): string;
  /** 数据变了：「棋缘」页刷新。 */
  onBond(): void;
  /** 收进棋谱本一页以后（报事迹用，src/deeds.ts；可以不给）。 */
  onAlbumAdded?(page: { id: string; game: BoardGame; reasons: readonly AlbumReason[] }): void;
  now(): number;
  log(text: string): void;
}

/** 一局完了交进来的（三种棋共用）。 */
export interface Q3Game {
  game: BoardGame;
  mode: "play" | "guide";
  level: BondLevel;
  result: "you" | "her" | "draw";
  counted: boolean;
  out: GameOutcome | null;
  /** 这一局真记下的旧事。 */
  kept: LedgerItem[];
  scores: (number | null)[];
  goods: number;
  blunders: number;
  yourMoves: number;
  /** 这一盘赌了什么（终局结算之前看的）。 */
  bet: string | null;
  lite: PastGameLite | null;
  primerDone?: boolean;
  recordId?: string;
  /** 换一手、启蒙的课这类：不收、不写。 */
  special?: boolean;
}

/** 等你点「收下」的那一局（她提议的）。 */
interface Offer {
  recordId: string;
  game: BoardGame;
  reasons: AlbumReason[];
  key: number | null;
  bet: string | null;
  named: string | null;
}

/** 一局的小结（主线 round 那句）后面带的棋缘的事：最多 80 字，放不下的不带。 */
export function roundSummary(base: string, extras: string[], max = 80): string {
  let s = base;
  for (const e of extras) {
    const next = `${s}；${e}`;
    if ([...next].length <= max) s = next;
  }
  return s;
}

/** 这一局棋缘里的事，写给桌面上的她（「刚才那盘」）：她记下的一件、赌的什么、到了新的一段。 */
export function roundExtras(x: Pick<Q3Game, "kept" | "bet" | "out">): string[] {
  const out: string[] = [];
  const pick = x.kept.find((k) => k.kind === "chou") ?? x.kept.find((k) => k.kind === "en" && !k.quiet) ?? x.kept.find((k) => k.kind === "shi") ?? x.kept.find((k) => k.kind === "qu");
  if (pick) out.push(`她记下了：${pick.text.replace(/^你/, "主人")}`);
  if (x.bet) out.push(`这局赌的是${x.bet}`);
  if (x.out?.stageUp != null && x.out.stageUp >= 1) out.push(`交情到了「${STAGES[x.out.stageUp].name}」`);
  return out;
}

/** 邀约的由头（§3.8 第 5 条，按 REASON_ORDER 排；台词 invite-<由头>）。 */
export function inviteReasons(c: {
  last: { result: string; mode: string } | null;
  owe: boolean;
  unlock: boolean;
  played: number;
  firstDay: string | undefined;
  now: number;
}): InviteReason[] {
  const out: InviteReason[] = [];
  if (c.last && c.last.mode === "play" && c.last.result === "you") out.push("grudge");
  if (c.owe) out.push("wager");
  if (c.unlock) out.push("unlock");
  if (MILESTONES.includes(c.played + 1)) out.push("milestone");
  if (c.firstDay) {
    const today = dayOf(c.now);
    if (c.firstDay.slice(5) === today.slice(5) && Number(c.firstDay.slice(0, 4)) === Number(today.slice(0, 4)) - 1) out.push("anniversary");
  }
  return out;
}

/** 邀约那句台词的 {what}（由头说成一小段，给模型、给灰字）。 */
export const REASON_TEXT: Record<InviteReason, string> = {
  grudge: "上一盘她输了，不服",
  wager: "还欠着一注赌注",
  journey: "有一趟旅途停在半路",
  unlock: "有一样新的想跟主人说",
  milestone: "再下一盘就是一个整数了",
  anniversary: "你们第一盘是一年前的今天",
};

/** 她提议收进棋谱本的那一局（满了带上同一种棋的页，挑一页换掉）。 */
export interface OfferView {
  recordId: string;
  game: BoardGame;
  reasons: string[];
  full: boolean;
  pages: ReturnType<typeof albumList>;
}
/** 给页面的邀约那一块。 */
export interface InviteView {
  stage: number;
  can: boolean;
  desk: boolean;
  stopped: boolean;
  restUntil: number | null;
}

export function bondQ3(d: Q3Deps) {
  const b = () => d.bond.data;
  let offer: Offer | null = null;
  let stopTimer: (() => void) | null = null;

  // ── 棋谱本 ──

  function sendAlbum() {
    d.post({
      type: "album",
      list: albumList(d.album.data),
      counts: { gomoku: d.album.count("gomoku"), go: d.album.count("go"), xiangqi: d.album.count("xiangqi") },
      offer: offer ? offerView(offer) : null,
    });
  }

  function offerView(o: Offer): OfferView {
    const full = d.album.full(o.game);
    return {
      recordId: o.recordId,
      game: o.game,
      reasons: o.reasons.map((r) => r.text),
      full,
      // 满了：同一种棋的页（旧的在前），挑一页换掉
      pages: full ? albumList(d.album.data).filter((p) => p.game === o.game).reverse() : [],
    };
  }

  /** 一局完了：判能不能收（能的话她提议，一天一次）、接了邀约的那盘算默契。回小结后面带的几句。 */
  function afterGame(x: Q3Game): string[] {
    const at = d.now();
    if (x.special && !x.primerDone) return [];
    // 接了邀约的那一盘（有 games.invite 以后才会有）
    if (x.counted && b().invite.accepted) {
      const r = acceptedDone(b().invite, at);
      b().invite = r.state;
      if (r.pay) addInvite(b(), { at, game: x.game, ...(x.recordId ? { recordId: x.recordId } : {}) });
      d.bond.save();
    }
    // 棋谱本：她提议
    let named: { key: string; name: string } | null = null;
    if (x.lite && x.result === "you") {
      const o = openingOf(x.game, x.lite);
      const e = o ? namedOf(b().openings, o.key, o.alias) : null;
      if (e?.name) named = { key: e.key, name: e.name };
    }
    const facts: AlbumFacts = {
      game: x.game,
      mode: x.mode,
      level: x.level,
      result: x.result,
      counted: x.counted,
      firsts: x.out?.firsts ?? [],
      comeback: x.out?.comeback ?? null,
      blunders: x.blunders,
      goods: x.goods,
      yourMoves: x.yourMoves,
      scores: x.scores,
      graduated: !!x.out?.graduated,
      primerDone: !!x.primerDone,
      bet: x.bet,
      named,
      grace: d.access().reach(ALBUM.graceStage),
    };
    // 调试模式里下的不进棋谱本（她不提议；docs/board-games/debug-mode.md「调试模式」）
    // 棋缘藏着（没有模型）：她不问收不收，你在「棋录」里自己点（docs/standalone.md §15）
    const reasons = d.access().debug || d.access().hidden ? [] : albumReasons(facts, d.album.data.namedWins);
    offer = null;
    if (reasons.length && x.recordId && !d.album.has(x.recordId) && !d.album.offeredToday(at)) {
      offer = { recordId: x.recordId, game: x.game, reasons, key: keyTurn(x.scores, x.out?.comeback ?? null), bet: x.bet, named: named?.key ?? null };
      d.album.markOffered(at);
    }
    sendAlbum();
    return roundExtras(x);
  }

  /** 收下（她提议的那一局，或者你在「以前的」里点的任一局）。 */
  function albumAdd(recordId: string, replace?: string) {
    const r = d.records.load(recordId);
    if (!r || r.meta.result === null) return d.post({ type: "album-added", recordId, error: "这局的记录找不到了" });
    if (r.meta.debug) return d.post({ type: "album-added", recordId, error: "调试模式里下的局不收进棋谱本" });
    const mine = offer && offer.recordId === recordId ? offer : null;
    const fromRecord = mine ? null : recordReasons(r);
    const res = d.album.add({
      record: r,
      reasons: mine?.reasons ?? fromRecord!.reasons,
      key: mine ? mine.key : fromRecord!.key,
      bet: mine?.bet ?? null,
      ink: inkOf(b().wager, recordId),
      stage: b().stage,
      ...(replace ? { replace } : {}),
    });
    if (!res.ok) {
      const why = { full: `本子里${GAME_NAME[r.meta.game ?? "gomoku"]}满 30 页了：先挑一页换掉`, have: "这局已经在本子里了", bad: "没下完的局收不了", io: "没存上：看看数据文件夹能不能写" }[res.why];
      d.post({ type: "album-added", recordId, error: why, ...(res.why === "full" ? { full: offerView({ recordId, game: r.meta.game ?? "gomoku", reasons: [], key: null, bet: null, named: null }) } : {}) });
      return;
    }
    if (mine?.named) d.album.noteNamedWin(mine.named);
    offer = null;
    d.onAlbumAdded?.({ id: res.page.id, game: r.meta.game ?? "gomoku", reasons: res.page.reasons });
    d.post({ type: "album-added", recordId, id: res.page.id });
    sendAlbum();
    inscribe(res.page.id);
  }

  /** 题记：叫她用模型写一句（windowOnly，不冒桌面气泡）；叫不了用模板（页面上能点「让她写一句」再叫一次）。 */
  function inscribe(id: string) {
    const p = d.album.page(id);
    if (!p) return;
    const game = p.record.meta.game ?? "gomoku";
    const v = pageView(p, true);
    d.post({ type: "album-inscribing", id });
    void d
      .talk({
        kind: "review",
        turn: p.record.moves.length,
        state: `${v.head}，${v.result}，一共 ${v.moves} ${v.unit}（${v.date}）`,
        event: `主人把这局收进了棋谱本。为什么收：${p.reasons.map((r) => r.text).join("；")}${p.bet ? `；这盘赌的是${p.bet}` : ""}`,
        style: "给这局题一句字，像写在棋谱边上的批注，你的口气，最多 16 个字，不要引号、不要报数",
        maxChars: 24,
        filler: false,
        windowOnly: true,
      })
      .then(
        (text) => text,
        () => null,
      )
      .then((text) => {
        const t = cleanInscription(text);
        const ins = t ? { text: t, by: "her" as const, at: d.now() } : { text: templateInscription(p.reasons, game), by: "tpl" as const, at: d.now() };
        d.album.inscribe(id, ins);
        d.post({ type: "album-page", page: pageOf(id) });
      });
  }

  function pageOf(id: string) {
    const p = d.album.page(id);
    return p ? pageView(p, !!d.records.load(id)) : null;
  }

  /** 看这局 / 复盘：对局记录里没有了（删了、清了）就把副本放回去，再交给页面照「以前的」那样打开。 */
  function albumOpen(id: string, how: "view" | "review") {
    const p = d.album.page(id);
    if (!p) return d.post({ type: "album-opened", id, ok: false });
    const ok = !!d.records.load(id) || d.records.restore(p.record);
    d.post({ type: "album-opened", id, ok, how, turn: p.key ?? p.record.moves.length });
  }

  /** 写进 exports/ 以后交出去，回给页面（how、where 照 src/hand-out.ts）。 */
  function give(id: string | null, files: OutFile[]) {
    const post = (r: HandedOut | null) =>
      d.post(r ? { type: "album-exported", id, files: r.files, how: r.how, ...(r.where ? { where: r.where } : {}) } : { type: "album-exported", id, files: null });
    if (d.handOut) d.handOut(files, post);
    else post({ files: files.map(([n]) => n), how: "folder" });
  }

  function albumExport(id: string | null) {
    try {
      mkdirSync(d.path("exports"), { recursive: true });
      if (id) {
        const p = d.album.page(id);
        if (!p) return d.post({ type: "album-exported", id, files: null });
        const files = exportFiles(p);
        for (const f of files) writeFileSync(d.path(`exports/${f.name}`), f.text, "utf8");
        return give(id, files.map((f) => [f.name, f.text]));
      }
      const pages = d.album.data.pages.map((e) => d.album.page(e.id)).filter((p): p is NonNullable<typeof p> => !!p);
      const name = `album-${dayOf(d.now()).replace(/-/g, "")}.md`;
      const md = albumMarkdown(pages, d.now());
      writeFileSync(d.path(`exports/${name}`), md, "utf8");
      give(null, [[name, md]]);
    } catch (e) {
      d.log(`棋谱本导出没存成：${String(e)}`);
      d.post({ type: "album-exported", id, files: null });
    }
  }

  function albumRemove(id: string) {
    d.album.remove(id);
    sendAlbum();
  }

  function albumDecline() {
    offer = null;
    sendAlbum();
  }

  function albumClear() {
    d.album.clear();
    offer = null;
    sendAlbum();
  }

  // ── 邀约 ──

  function reasonsNow(game: BoardGame): InviteReason[] {
    const data = b();
    return inviteReasons({ last: d.last(), owe: !!data.wager.owe && !data.wager.owe.on, unlock: !!nextUnlock(data, game), played: data.played, firstDay: data.days[0], now: d.now() });
  }

  /**
   * 退路（还没有 games.invite）：你自己开一局时，满足条件的话开局那句换成邀约那句。回台词和多给她的一行；不提回 null。
   * 你开了一局，拒绝期里「不再约」的也恢复了（§3.8 第 6 条）。
   */
  function openingInvite(game: BoardGame, c: { away: boolean; busy: boolean }): { line: string; values: Record<string, string>; state: string } | null {
    const data = b();
    // 开了新的一局：上一局的「收进本子？」不问了
    if (offer) {
      offer = null;
      sendAlbum();
    }
    data.invite = youPlayed(data.invite);
    let out: { line: string; values: Record<string, string>; state: string } | null = null;
    if (!c.away && !c.busy) {
      const ok = openCheck({ now: d.now(), stage: data.stage, open: d.access().can("invite"), freq: d.prefs().invite, state: data.invite, reasons: reasonsNow(game) });
      if (ok.ok) {
        data.invite = openSaid(data.invite, d.now());
        out = { line: `invite-${ok.reason}`, values: { what: REASON_TEXT[ok.reason] }, state: `她正想找主人下棋（由头：${REASON_TEXT[ok.reason]}），开口那句就是在约他` };
      }
    }
    d.bond.save();
    return out;
  }

  /**
   * 桌面上约（有主线的 games.invite 才开；接口 1.NEXT）：每 10 分钟看一次、你从「不在」回到「在」的那一刻看一次。
   * status / starts / lastGameAt 从外面给。没有 games.invite 回 false（什么都不开）。
   */
  function startInvites(c: {
    games: unknown;
    status(): PluginStatus | null;
    onStatus(fn: (s: PluginStatus) => void): () => void;
    starts(): number[];
    lastGameAt(): number | undefined;
    game(): BoardGame;
    setInterval(fn: () => void, ms: number): unknown;
    clearInterval(h: unknown): void;
  }): boolean {
    const invite: GamesInvite | null = inviteOf(c.games);
    if (!invite || stopTimer) return !!invite;
    stopTimer = inviteTimer({
      invite,
      setInterval: c.setInterval,
      clearInterval: c.clearInterval,
      onStatus: c.onStatus,
      ask: () => {
        const game = c.game();
        const data = b();
        const r = inviteCheck({ now: d.now(), stage: data.stage, open: d.access().can("invite"), freq: d.prefs().invite, status: c.status(), state: data.invite, lastGameAt: c.lastGameAt(), starts: c.starts(), reasons: reasonsNow(game) });
        if (!r.ok) return null;
        const wager = data.wager.owe && !data.wager.owe.on ? `；欠着的赌注：${STAKE_TEXT[data.wager.owe.stake].name}` : "";
        return {
          game,
          invite: {
            line: { kind: `invite-${r.reason}`, values: { what: REASON_TEXT[r.reason] } } as PluginReactionLine,
            detail: `棋枰 · ${GAME_NAME[game]}${wager}`,
            expiresAt: d.now() + 10 * 60_000,
            payload: `${game}:${r.reason}`.slice(0, 64),
          },
        };
      },
      sent: () => {
        b().invite = inviteSent(b().invite, d.now());
        d.bond.save();
      },
      answered: (answer: InviteAnswer, game) => {
        const r = inviteAnswered(b().invite, answer, d.now(), game);
        b().invite = r.state;
        d.bond.save();
        if (r.sayStop) d.sayLine("invite-stop");
      },
    });
    return true;
  }

  function inviteView(): InviteView {
    const s = b().invite;
    const a = d.access();
    return { stage: a.stage, can: a.can("invite"), desk: false, stopped: s.stopped, restUntil: s.restUntil ?? null };
  }
  const sendInvite = () => d.post({ type: "invite", invite: inviteView() });

  function sendAll() {
    sendAlbum();
    sendInvite();
  }

  /** 清掉棋缘以后（棋谱本不动）。 */
  function reset() {
    sendAll();
  }

  return {
    afterGame,
    albumAdd,
    albumOpen,
    albumExport,
    albumRemove,
    albumDecline,
    albumClear,
    albumPage: (id: string) => d.post({ type: "album-page", page: pageOf(id) }),
    albumInscribe: (id: string) => inscribe(id),
    openingInvite,
    startInvites,
    stop: () => stopTimer?.(),
    sendAll,
    sendAlbum,
    sendInvite,
    reset,
    /** 测试用：现在的提议。 */
    get offer() {
      return offer;
    },
  };
}

export type BondQ3 = ReturnType<typeof bondQ3>;
export type { GameRecord };
