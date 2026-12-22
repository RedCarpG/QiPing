// 封盘（docs/board-games-ui.md §2、U2）：每种棋各留一局，切走时放下、切回来接着；关了窗、Cirra 重开都还在。
// seals.json 存页面摆回来用的样子、记录 id、开局那一条（src/seals.ts）；parked 是这次 Cirra 开着时放下的那一局（Live 原样）。
// 从 index.ts 的 activate() 里拆出来：共用的状态在 S，别的从 deps 进来。

import { BLACK as GO_BLACK, Game as GoGame, WHITE as GO_WHITE } from "../web/go-rules.js";
import { GAMES } from "./consts.js";
import type { GoLive, Live } from "./live.js";
import type { FromPage } from "./protocol.js";
import type { Records } from "./records.js";
import { SEAL_GAMES, type SealEntry, type SealGame, type Seals } from "./seals.js";
import type { ActivateState } from "./state.js";
import { dropTalk } from "./talk-pace.js";
import { xqMove, type XqLive } from "./xiangqi.js";

export interface SealDeps {
  S: ActivateState;
  records: Records;
  seals: Seals;
  now(): number;
  /** 把局面推给主线（桌宠输入框里问到棋时她看得到）。 */
  pushContext(): void;
  sayLine(id: string, values?: Record<string, string | number>): unknown;
  startGame(m: Extract<FromPage, { type: "game-start" }>): void;
  xqYou(x: XqLive): number;
}

export function createSealHost(d: SealDeps) {
  const { S, records, seals, now, pushContext, sayLine, startGame, xqYou } = d;
  const parked: Partial<Record<SealGame, { live: Live | GoLive | XqLive; recordId: string | null; start: Extract<FromPage, { type: "game-start" }> | null }>> = {};

  /** 这次 Cirra 开着时已经提过「接着下」的那几盘（按记录 id）：来回换棋种，同一盘只提一句。 */
  const greeted = new Set<string>();

  const activeOf = (g: SealGame): Live | GoLive | XqLive | null => (g === "go" ? S.goLive : g === "xiangqi" ? S.xqLive : S.live);
  /** 那一局又成了现在这一局（别的棋这时都已经封了或者下完了：只留它一个，「悔棋」这些按哪局走才不会认错）。 */
  function setActive(g: SealGame, l: Live | GoLive | XqLive | null) {
    S.live = g === "gomoku" ? (l as Live | null) : null;
    S.goLive = g === "go" ? (l as GoLive | null) : null;
    S.xqLive = g === "xiangqi" ? (l as XqLive | null) : null;
  }

  /** 页面切走了：这一局放下（她那句没说出来的撤掉，记录写好放下，存一份页面的样子）。 */
  function parkActive(game: SealGame, snap: Record<string, unknown> | null) {
    const l = activeOf(game);
    if (!l || l.over || l.branch) return;
    dropTalk(l);
    const recordId = records.park();
    const start = S.activeStart && S.activeStart.game === game ? S.activeStart : null;
    parked[game] = { live: l, recordId, start };
    if (game === "gomoku") S.live = null;
    else if (game === "go") S.goLive = null;
    else S.xqLive = null;
    const s = snap ?? (S.activeSnap?.game === game ? S.activeSnap.snap : null);
    if (s) seals.set(game, { snap: s, recordId, start: start as unknown as Record<string, unknown> | null, at: now() });
    S.activeSnap = null;
    S.activeStart = null;
    pushContext();
  }

  /** 页面切回来了：放下的那一局接着（这次 Cirra 开着时放下的原样拿回来；Cirra 重开过的照开局那一条重建）。她提一句。 */
  function unpark(game: SealGame) {
    const p = parked[game];
    const e = seals.get(game);
    const rid = p?.recordId ?? e?.recordId ?? null;
    if (p) {
      setActive(game, p.live);
      records.resume(p.recordId);
      S.activeStart = p.start;
      delete parked[game];
    } else if (!e || !rebuild(game, e)) return;
    seals.delete(game);
    S.viewingLive = true;
    pushContext();
    if (rid !== null && greeted.has(rid)) return;
    if (rid !== null) greeted.add(rid);
    sayLine("seal-back", { game: GAMES[game] });
  }

  /** 封着的那盘不要了（在那种棋上开了新局）。 */
  function dropSeal(game: SealGame) {
    delete parked[game];
    seals.delete(game);
  }

  /** Cirra 重开以后：照开局那一条再开一次（她不说话、记录接着原来那一份），把下过的几手摆回去。 */
  function rebuild(game: SealGame, e: SealEntry): boolean {
    const m = e.start as unknown as Extract<FromPage, { type: "game-start" }> | null;
    if (!m || m.type !== "game-start" || m.game !== game) return false;
    const moves = Array.isArray(e.snap.moves) ? (e.snap.moves as unknown[]).filter((x): x is number => Number.isInteger(x)) : [];
    S.replaying = { recordId: e.recordId };
    try {
      setActive(game, null);
      startGame(m);
      if (game === "gomoku" && S.live) {
        for (const c of moves) S.live.view.moves.push(c);
        S.live.view.help = moves.map(() => []);
      } else if (game === "go" && S.goLive) {
        const g = S.goLive;
        const v = g.view;
        const board = new GoGame({ size: v.size, handicap: v.handicap, komi: v.komi });
        for (const c of moves) {
          const mover = board.turn;
          const other = mover === GO_BLACK ? GO_WHITE : GO_BLACK;
          const before = board.cells.filter((x: number) => x === other).length;
          if (!board.play(c)) break;
          const n = before - board.cells.filter((x: number) => x === other).length;
          const by = (mover === GO_BLACK ? "black" : "white") === v.you ? "you" : "her";
          v.moves.push(c);
          g.caps.push({ by, n });
          g.help.push([]);
          v.caps[by === "you" ? 0 : 1] += n;
        }
      } else if (game === "xiangqi" && S.xqLive) {
        const x = S.xqLive;
        for (const mv of moves) if (!xqMove(x, x.game.moves.length + 1, mv, x.game.turn === xqYou(x) ? "you" : "her")) break;
      }
    } finally {
      S.replaying = null;
    }
    S.activeStart = m;
    return !!activeOf(game);
  }

  /** 这一份对局记录是不是某盘封着的（清旧记录时跳过，不然切回来接不上前半盘）。 */
  const sealedRecord = (id: string) => SEAL_GAMES.some((g) => parked[g]?.recordId === id || seals.get(g)?.recordId === id);

  return { activeOf, parkActive, unpark, dropSeal, sealedRecord };
}
