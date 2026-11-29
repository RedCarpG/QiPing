// 象棋游历奇遇格的揭棋小局（R5）：模拟的你 × 她的两档 × 三张揭棋的卡（翻她、士象自由、暗着吃），看通过率变多少。
// 和页面同一份规则、关（web/journey/xq-level.js）、她的引擎（web/jieqi.js）。「模拟的你」也是揭棋的引擎（只看公开的局面）
// + 按概率乱走一步（模拟大错）。钟是假的（只看层数），同一个种子跑出同样的数。不进打包。
//
//   node bench/jieqi-sim.mjs [--games 40] [--seed 1]

import { RED } from "../web/xiangqi-rules.js";
import { JieqiSearch, jieqiView } from "../web/jieqi.js";
import { XqLevelGame } from "../web/journey/xq-level.js";
import { xqRulesOf } from "../web/journey/xq-rules.js";
import { JQ_LEAD, JQ_LIMIT } from "../web/journey/run.js";
import { rng } from "../web/journey/cards.js";

const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const GAMES = Number(arg("games", 40));
const SEED0 = Number(arg("seed", 1));

/** 模拟的你：搜几层、每步乱走的概率。 */
const PLAYERS = {
  novice: { depth: 1, level: "easy", blunder: 0.25 },
  amateur: { depth: 1, level: "normal", blunder: 0.1 },
  strong: { depth: 2, level: "hard", blunder: 0.03 },
};
/** 她：奇遇格第 2–3 层手下留情（1 层），往上认真（2 层）。 */
const HER = { easy: { depth: 1, level: "easy" }, normal: { depth: 2, level: "normal" } };
const CONFIGS = { 不带卡: [], 翻她: ["xReveal"], 士象自由: ["xFree"], 暗着吃: ["xDark"] };

function playOne(seed, player, her, cards) {
  const spec = { type: "game", odd: "jieqi", you: RED, fen: null, jieqi: { seed, lead: JQ_LEAD }, limit: JQ_LIMIT, engine: { rung: "X4", jq: her.level } };
  const rules = xqRulesOf(cards, { you: RED, type: "game", seed, node: "2-0" });
  const g = new XqLevelGame(spec, rules);
  const r = rng(seed ^ 0x5bd1e995);
  let t = 0;
  const now = () => (t += 1) && 0;
  for (let k = 0; k < 200 && !g.over; k++) {
    const mine = g.turn === g.you;
    const view = { ...jieqiView(g.game, g.jq), legal: mine ? g.game.legalMoves() : g.herMoves0() };
    const who = mine ? player : her;
    let move;
    if (mine && r() < who.blunder) move = view.legal[Math.floor(r() * view.legal.length)];
    else move = new JieqiSearch(view, who.level, { maxDepth: who.depth, now, rng: r }).run().move;
    if (mine) g.play(move);
    else g.herPlay(move);
  }
  return { win: g.result === "win", mate: g.result === "win" && /将死|困毙/.test(g.why), lead: g.lead(), steps: g.yourMoves };
}

const out = [];
out.push(`揭棋小局：${GAMES} 盘一格（种子 ${SEED0}–${SEED0 + GAMES - 1}），${JQ_LIMIT} 步内将死、或者走满时领先 ${JQ_LEAD} 分算过`);
out.push("");
out.push(`| 模拟的你 | 她 | ${Object.keys(CONFIGS).join(" | ")} |`);
out.push(`|---|---|${Object.keys(CONFIGS).map(() => "---").join("|")}|`);
const t0 = Date.now();
for (const [pn, player] of Object.entries(PLAYERS)) {
  for (const [hn, her] of Object.entries(HER)) {
    const cells = [];
    for (const [, cards] of Object.entries(CONFIGS)) {
      let win = 0;
      let mate = 0;
      let lead = 0;
      for (let k = 0; k < GAMES; k++) {
        const r = playOne(SEED0 + k, player, her, cards);
        win += r.win ? 1 : 0;
        mate += r.mate ? 1 : 0;
        lead += r.lead;
      }
      cells.push(`${Math.round((win / GAMES) * 100)}%（你杀的 ${mate}，平均领先 ${(lead / GAMES).toFixed(1)}）`);
    }
    out.push(`| ${pn} | ${hn} | ${cells.join(" | ")} |`);
    console.error(`${pn} × ${hn} 完了（${Math.round((Date.now() - t0) / 1000)} 秒）`);
  }
}
console.log(out.join("\n"));
