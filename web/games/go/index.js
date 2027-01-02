// @ts-check
// 围棋的登记（docs/shared-layer-plan.md §3.2）：叫什么、记谱单位、有哪些玩法、棋盘的三个开关，加上规则、引擎、启蒙、游历这几份的出处。
// 只做登记，不搬代码：规则、引擎还在 web/go-*.js 原处。不碰 DOM，页面、单测都能 import。

import * as rules from "../../go-rules.js";
import * as engine from "../../go-engine.js";
import * as analysis from "../../go-analysis.js";
import * as review from "../../go-review.js";
import * as exporter from "../../go-export.js";
import * as primerJudge from "../../primer-go.js";
import * as primerBank from "../../primer-go-bank.js";
import * as journeyRules from "../../journey/go-rules.js";
import * as journeyLevel from "../../journey/go-level.js";
import * as journeyHer from "../../journey/go-her.js";

const SIZES = [9, 13, 19];
/** 新局笺上的路数（不是 9、13、19 的当 9 路）。 @param {unknown} v */
const sizeOf = (v) => (typeof v === "number" && SIZES.includes(v) ? v : 9);
/** 新局笺上的让子数（2 子起才算让子局）。 */
const hcOf = (prefs) => (Number(prefs.goHandicap) >= 2 ? Number(prefs.goHandicap) : 0);

/** @type {import("../index.js").GameEntry} */
export default {
  id: "go",
  name: "围棋",
  char: "围",
  sides: { first: "执黑（先下）", second: "执白" },
  unit: "手",
  verb: "下",
  board: { kind: "points", input: "place", markShape: "dot", size: (prefs) => sizeOf(prefs?.goSize), reset: "sweep" },
  practice: "primer",
  puzzle: true,
  extraModes: [],
  sheet: { set: "goSet", guideVariants: null },
  cue: "goStone",
  handicap: (prefs) => hcOf(prefs) > 0,
  handicapNote: (prefs) => (hcOf(prefs) ? "让子局：受让的一方执黑先下。" : ""),
  line(prefs, side) {
    const n = sizeOf(prefs.goSize);
    const hc = hcOf(prefs);
    // 让子局照让子的规矩（受让的执黑），不随机
    return `围棋 · ${n} 路 · ${hc ? `${prefs.goGiver === "you" ? "你让她" : "她让你"} ${hc} 子` : `分先 · ${side === "random" ? "先后随机" : side === "first" ? "你执黑先下" : "她执黑先下"}`}`;
  },
  playTip: "照选的难度下，不给提示、不拦你。形势块只说谁好，不是提示。",
  // 复盘：有记谱；不做「再想一手」「争一手」
  review: { moves: true, retry: false, contest: false, hand: false, analyze: true },
  // 对局记录那一行打头的（「围棋 9 路 · 」）
  recordHead: (meta) => `围棋 ${meta.size} 路 · `,
  canExport: true,
  rules,
  engine,
  analysis,
  reviewText: review,
  exporter,
  primer: { bank: primerBank, Puzzle: primerJudge.Puzzle, hintOf: primerJudge.hintOf, demoOf: primerJudge.demoOf },
  journey: { rules: journeyRules, level: journeyLevel, her: journeyHer },
};
