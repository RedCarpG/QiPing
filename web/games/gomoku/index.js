// @ts-check
// 五子棋的登记（docs/shared-layer-plan.md §3.2）：叫什么、记谱单位、有哪些玩法、棋盘的三个开关，加上规则、引擎、判题、游历这几份的出处。
// 只做登记，不搬代码：规则、引擎还在 web/gomoku-*.js 原处。不碰 DOM，页面、单测都能 import。

import * as rules from "../../gomoku-rules.js";
import * as engine from "../../gomoku-ai.js";
import * as analysis from "../../gomoku-analysis.js";
import * as exporter from "../../gomoku-export.js";
import * as renju from "../../renju.js";
import * as journeyRules from "../../journey/rules.js";
import * as journeyLevel from "../../journey/level.js";
import * as journeyHer from "../../journey/her.js";

/** @type {import("../index.js").GameEntry} */
export default {
  id: "gomoku",
  name: "五子棋",
  char: "五",
  sides: { first: "执黑（先下）", second: "执白" },
  unit: "手",
  verb: "下",
  board: { kind: "points", input: "place", markShape: "dot", size: () => rules.SIZE, reset: "sweep" },
  // 启蒙那一格是「残局」
  practice: "puzzle",
  extraModes: [],
  sheet: { set: null, guideVariants: "renju" },
  cue: "stone",
  handicap: () => false,
  handicapNote: () => "",
  line(prefs, side) {
    return `五子棋 · 15 路 · ${side === "random" ? "先后随机" : side === "first" ? "你执黑先下" : "她执黑先下"}`;
  },
  playTip: "照选的难度下，不给提示、不拦你。复盘在菜单「复盘本局」。",
  review: { moves: false, retry: true, contest: true, hand: true, analyze: true },
  // 对局记录那一行打头的（「围棋 9 路 · 」）
  recordHead: () => "",
  canExport: false,
  rules,
  renju,
  engine,
  analysis,
  exporter,
  primer: null,
  journey: { rules: journeyRules, level: journeyLevel, her: journeyHer },
};
