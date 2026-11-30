// 开局时棋缘多给她的（docs/board-games/bond.md §3）：交情一句、到了新的一段、提一件她记下的事、引一句诗。
// 从 index.ts 的 activate() 里拆出来，要用的从 deps 进来；「当作」的那一段说过没有（debugTold）、引过的诗（poemLog）只在这里用。

import type { Ctx } from "./ctx.js";
import type { PluginReactionLine } from "cirra-plugins-kit/api";

import { STAGES, markTold, openingNews, type BoardGame } from "./bond.js";
import { markRecalled, pickRecall, recallText } from "./ledger.js";

import type { bondPlay } from "./bond-play.js";

import { readSky } from "./sky.js";
import { afterPoem, emptyPoemLog, poemOpening } from "./poem.js";

import type { bondQ3 } from "./bond-q3.js";

export interface BondOpeningDeps extends Ctx {
  q2: ReturnType<typeof bondPlay>;
  q3: ReturnType<typeof bondQ3>;
}

export function createBondOpening(d: BondOpeningDeps) {
  const { cirra, now, rng, access, bond, ledger, records, saveBond, saveLedger, sendBond, q2, q3 } = d;
  /** 调试模式换了「当作」那一段：下一局开局她照新的那段说一次。 */
  const resetDebugTold = () => {
    debugTold = null;
  };
  /**
   * 开局时棋缘多给她的：交情一句（state）；到了新的一段（style 里说这个变化，叫不了模型说 bond-stage-<n>）；
   * 没有新的一段时，「认得」起每局 1/3 的机会提一件她记下的事（bond-recall）。都是她真开了口才算提过。
   */
  /** 调试模式：「当作」的那一段她开局说过了没有（只在内存里；换一段她再说一次，不写 told）。 */
  let debugTold: number | null = null;
  /** 引过的诗（src/poem.ts）：最近引过的、今天引了几回，只在内存里（照 lines.ts 的台词去重）。 */
  let poemLog = emptyPoemLog();

  function bondOpening(game: BoardGame, c: { mode: string; handicap: boolean; special?: boolean } = { mode: "play", handicap: false }) {
    const d = bond.data;
    const a = access();
    // 棋缘藏着（没有模型）：到了新的一段、新得、每月、评语、提旧事、约你都不说（不退回台词）；没说的那一段留着，接上模型再说
    const real = a.hidden ? { ...openingNews(d, now()), stage: null } : openingNews(d, now());
    // 调试：照「当作」的那一段说「到了这一段」那句（换了一段说一次）；存档里没说的那一段不提（提了也记不上）
    const news = a.debug ? { ...real, stage: a.stage >= 1 && a.stage !== debugTold ? a.stage : null } : real;
    const st = STAGES[a.stage];
    const state = [`和主人下棋的交情：${st.name}（${st.line}）`];
    let style = "";
    let fallback: PluginReactionLine | undefined;
    let onEnd: ((text: string | null) => void) | undefined;
    if (news.awayDays) state.push(`上一盘是 ${news.awayDays} 天前`);
    // Q2：赌注、镜子局、三局两胜、学你、起过名的开局（docs/board-games/bond.md §3.3）
    const q = q2.opening(game, { ...c, away: !!news.awayDays, ...(records.current ? { rec: records.current.id } : {}) });
    state.push(...q.state);
    const topic = news.stage === null && !a.hidden && a.can("recall") ? q2.topic(game) : null;
    if (news.stage !== null) {
      const to = news.stage;
      style = `这是你们关系的一个变化：${STAGES[to].line}用一句话带过，不要说「解锁」「升级」「阶段」。`;
      fallback = { kind: `bond-stage-${to}` };
      onEnd = (text) => {
        if (!text) return;
        if (a.debug) {
          debugTold = to;
          return;
        }
        markTold(d, to, now());
        saveBond();
        sendBond();
      };
    } else if (topic) {
      // 新得的一样、每月第一盘、评语：一局只多提一样，有它就不提旧事
      state.push(topic.state);
      style = topic.style;
      fallback = topic.fallback;
      onEnd = topic.onEnd;
    } else if (a.can("recall")) {
      const pick = pickRecall(ledger.data, game, rng);
      saveLedger();
      if (pick) {
        const t = recallText(pick, game);
        state.push(t.state);
        style = "那件旧事可以提，也可以不提；提就一句带过，别念日期。";
        fallback = { kind: "bond-recall", values: { date: t.date, what: t.what } };
        onEnd = (text) => {
          if (!text) return;
          markRecalled(ledger.data, pick.id, now());
          saveLedger();
        };
      }
    }
    // Q3 邀约的退路（§3.8，还没有 games.invite）：你自己开的这一局，满足条件的话开局那句换成邀约那句（一天最多一次）
    let line = q.line;
    let lineValues: Record<string, string | number> | undefined = q.lineValues;
    const inv = a.hidden ? null : q3.openingInvite(game, { away: !!news.awayDays, busy: !!q.line || !!c.special || news.stage !== null });
    if (inv) {
      line = inv.line;
      lineValues = inv.values;
      state.push(inv.state);
    }
    // 她引一句诗（§9.3，src/poem.ts）：这一局没有别的要提（新的一段、旧事、赌注那些、邀约、好久没下）时偶尔给一句候选
    if (!fallback && !line && !news.awayDays && !c.special) {
      const sky = readSky(cirra);
      const p = poemOpening({ at: now(), sky: sky.weather, lat: sky.place?.lat ?? null, log: poemLog, rng });
      if (p) {
        state.push(p.state);
        style += p.style;
        // 不当退路（开局只说一句）：叫不了模型时说开局那句台词（认真、指点、让子……比一句诗要紧）
        onEnd = (text) => {
          poemLog = afterPoem(poemLog, p.poem, text, now());
        };
      }
    }
    // 开局只说一句：「好久没下了」那句台词成了退路，叫模型时让她先提这个
    const away = news.awayDays ? "好久没下了，先提一句这个。" : "";
    // verbatim：那句台词得原话说出口（赌输了「欠一句」，主人挑的那句）：开局只说它，不叫模型
    return { away: news.awayDays, state, style: away + q.style + style, fallback, onEnd, line, lineValues, verbatim: line === "wager-owe-say" };
  }

  return { bondOpening, resetDebugTold };
}

export type BondOpening = ReturnType<typeof createBondOpening>["bondOpening"];
