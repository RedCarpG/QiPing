// @ts-check
// 象棋的登记（docs/shared-layer-plan.md §3.2）：叫什么、记谱单位、有哪些玩法、棋盘的三个开关，加上规则、引擎、启蒙、游历、揭棋这几份的出处。
// 只做登记，不搬代码：规则、引擎还在 web/xiangqi-*.js 原处。不碰 DOM，页面、单测都能 import。

import * as rules from "../../xiangqi-rules.js";
import * as engine from "../../xiangqi-engine.js";
import * as analysis from "../../xiangqi-analysis.js";
import * as review from "../../xiangqi-review.js";
import * as exporter from "../../xiangqi-export.js";
import * as notation from "../../xiangqi-notation.js";
import * as book from "../../xiangqi-book.js";
import * as jieqi from "../../jieqi.js";
import * as primerJudge from "../../primer-xq.js";
import * as primerBank from "../../primer-xq-bank.js";
import * as journeyRules from "../../journey/xq-rules.js";
import * as journeyLevel from "../../journey/xq-level.js";
import * as journeyHer from "../../journey/xq-her.js";
import { VARIANTS, sheetVariants } from "./variants.js";

const HC_NAME = { knight: "单马", knights: "双马", rook: "单车", rookKnight: "车马" };

/** @type {import("../index.js").GameEntry} */
export default {
  id: "xiangqi",
  name: "象棋",
  char: "象",
  sides: { first: "执红（先走）", second: "执黑" },
  unit: "步",
  verb: "走",
  // 子大、带字：「点」换成贴着子的细圈；选子再走
  board: { kind: "points", input: "select-target", markShape: "ring", size: () => 9, reset: "home" },
  practice: "primer",
  puzzle: true,
  extraModes: ["jieqi"],
  sheet: { set: "xqHc", guideVariants: null },
  cue: "piece",
  handicap: (prefs) => (prefs.xqHandicap ?? "none") !== "none",
  handicapNote: (prefs, mode) => (mode !== "jieqi" && prefs.xqHandicap === "first" ? "让先：受让的一方执黑先走。" : ""),
  line(prefs, side) {
    const who = side === "random" ? "先后随机" : side === "second" ? "你执黑" : "你执红先走";
    if (prefs.mode === "jieqi") return `揭棋 · ${who}${sheetVariants("jieqi").filter((v) => prefs[v.sheet.pref]).map((v) => ` · ${v.name}`).join("")}`;
    const hc = prefs.xqHandicap ?? "none";
    if (hc === "first") return `象棋 · ${prefs.xqGiver === "you" ? "你让她先" : "她让你先"}`;
    const name = HC_NAME[hc];
    return `象棋 · ${who}${name ? ` · ${prefs.xqGiver === "you" ? "你让她" : "她让你"}${name}` : ""}`;
  },
  playTip: "照选的难度下，不给提示、不拦你。",
  // 规则花样（§5）：新局笺细则里的开关、游历的卡、对局记录都引用这张表
  variants: VARIANTS,
  // 复盘：有记谱、「再想一手」「争一手」「亲手下」（揭棋都不做，在 main.js 里另看 rv.jieqi）
  review: { moves: true, retry: true, contest: true, hand: true, analyze: true },
  // 对局记录那一行打头的（「围棋 9 路 · 」）
  recordHead: () => "象棋 · ",
  canExport: true,
  rules,
  engine,
  analysis,
  reviewText: review,
  exporter,
  notation,
  book,
  jieqi,
  primer: { bank: primerBank, Puzzle: primerJudge.Puzzle, hintOf: primerJudge.hintOf, demoOf: primerJudge.demoOf },
  journey: { rules: journeyRules, level: journeyLevel, her: journeyHer },
};
