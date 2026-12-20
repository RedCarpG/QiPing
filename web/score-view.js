// @ts-check
// 战绩页（菜单里「战绩」，#p-stats）：按棋种把攒着的胜负（插件推来的 stats，src/stats.ts）加起来，
// 写局数、胜负和、胜率、连胜；走势是棋录里这种棋最近下完的几局（一局一个点，胜在线上面、负在线下面）；
// 最下面一行三种棋合起来的总计。只读，不改统计。

import { KIND_NAME } from "./kinds.js";

/** 走势最多画几局。 */
export const TREND_MAX = 10;
const KINDS = ["gomoku", "go", "xiangqi"];
/** 段名左边那枚小印上的字：紧挨着全名的段名，只写一个字。 */
const KIND_MARK = { gomoku: "五", go: "围", xiangqi: "象" };

/** @typedef {{ you: number, her: number, draw: number }} Wdl */
/** @typedef {{ kind: string, you: number, her: number, draw: number, total: number, rate: number | null, streak: number, best: number, streakOf: string }} KindScore */

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

const SVG = "http://www.w3.org/2000/svg";
const svg = (tag, attrs = {}) => {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  return n;
};

/** 几栏胜负加起来。 @param {(Wdl | undefined | null)[]} list */
function sum(list) {
  const out = { you: 0, her: 0, draw: 0 };
  for (const s of list) {
    if (!s) continue;
    out.you += s.you || 0;
    out.her += s.her || 0;
    out.draw += s.draw || 0;
  }
  return out;
}

/**
 * 一种棋的战绩：各档难度加在一起（指点局另记、不算）。围棋各路数加在一起，连胜取最长的那一路（下过不止一路时悬停提示里写是哪一路）。
 * @param {any} stats  @param {string} kind  @returns {KindScore}
 */
export function kindScore(stats, kind) {
  let wdl = sum([]);
  let streak = 0;
  let best = 0;
  let streakOf = "";
  if (kind === "go") {
    const sizes = Object.entries(stats?.go ?? {}).filter(([, g]) => g);
    wdl = sum(sizes.flatMap(([, g]) => Object.values(g.levels ?? {})));
    const played = sizes.filter(([, g]) => {
      const s = sum(Object.values(g.levels ?? {}));
      return s.you + s.her + s.draw > 0;
    });
    for (const [n, g] of played) {
      if ((g.streak || 0) > streak) {
        streak = g.streak;
        streakOf = played.length > 1 ? `${n} 路` : "";
      }
      best = Math.max(best, g.bestStreak || 0);
    }
  } else if (kind === "xiangqi") {
    const x = stats?.xiangqi;
    wdl = sum([...Object.values(x?.levels ?? {}), x?.strong]);
    streak = x?.streak || 0;
    best = x?.bestStreak || 0;
  } else {
    wdl = sum(Object.values(stats?.levels ?? {}));
    streak = stats?.streak || 0;
    best = stats?.bestStreak || 0;
  }
  const total = wdl.you + wdl.her + wdl.draw;
  return { kind, ...wdl, total, rate: total ? Math.round((wdl.you / total) * 100) : null, streak, best, streakOf };
}

/**
 * 这种棋最近下完的几局（旧的在前）。指点局不算成绩，不画。
 * @param {any[]} rows 棋录的行（新的在前）  @param {string} kind  @returns {("you" | "her" | "draw")[]}
 */
export function kindTrend(rows, kind) {
  return rows
    .filter((r) => (r.game ?? "gomoku") === kind && r.result && r.mode !== "guide")
    .slice(0, TREND_MAX)
    .map((r) => r.result)
    .reverse();
}

const RESULT_NAME = { you: "胜", her: "负", draw: "和" };
/** 连着胜到几局起，连胜的数写成朱色。 */
export const STREAK_HOT = 2;

// 走势的画布：一局占 STEP 宽，中间一道线；胜是线上面的实心朱点，负是线下面的空心墨圈，和是压在线上的小点
const STEP = 14;
const TREND_H = 30;
const MID = TREND_H / 2;
/** 一局的那一颗。 */
function mark(res, cx) {
  if (res === "you") return svg("circle", { class: "w", cx, cy: MID - 8, r: 4.2 });
  if (res === "her") return svg("circle", { class: "l", cx, cy: MID + 8, r: 3.5 });
  return svg("circle", { class: "d", cx, cy: MID, r: 2 });
}
/** 最近几局的走势图（旧的在左，靠左排，和上面的项名对齐）。 @param {("you" | "her" | "draw")[]} trend */
function trendPic(trend) {
  const pic = svg("svg", { class: "score-trend", viewBox: `0 0 ${TREND_MAX * STEP} ${TREND_H}`, role: "img" });
  pic.setAttribute("aria-label", trend.map((r) => RESULT_NAME[r]).join(" "));
  pic.append(svg("line", { class: "base", x1: 0, x2: trend.length * STEP, y1: MID, y2: MID }));
  trend.forEach((r, k) => pic.append(mark(r, k * STEP + STEP / 2)));
  return pic;
}

/** 一格：上面小字的项名，下面数。 */
function cell(cls, name, value, sub) {
  const box = el("div", `score-cell ${cls}`);
  const dd = el("dd", "", value);
  if (sub) dd.append(el("small", "", sub));
  box.append(el("dt", "", name), dd);
  return box;
}

/**
 * @param {HTMLElement} root
 * @param {any} stats 插件推来的胜负（还没到是 null）
 * @param {any[]} rows 棋录的行
 * @param {{ onNew: () => void }} opts
 */
export function renderScore(root, stats, rows, { onNew }) {
  const list = KINDS.map((k) => kindScore(stats, k));
  root.textContent = "";
  if (!list.some((s) => s.total)) {
    const box = el("div", "score-empty");
    const slot = el("span", "seal-slot");
    slot.setAttribute("aria-hidden", "true");
    const say = el("div", "score-empty-say");
    say.append(el("p", "", "暂无战绩，下完一局后显示在这里。"));
    const b = /** @type {HTMLButtonElement} */ (el("button", "chip score-new", "开一局"));
    b.type = "button";
    b.addEventListener("click", onNew);
    say.append(b);
    box.append(slot, say);
    root.append(box);
    return;
  }
  for (const s of list) {
    const sec = el("section", "score-kind");
    const h = el("h3", "set-h score-h");
    h.id = `score-h-${s.kind}`;
    // 棋种的小印挂在标题左边外面：标题和下面的数对齐
    const seal = el("span", "score-seal", KIND_MARK[s.kind]);
    seal.setAttribute("aria-hidden", "true");
    h.append(seal, el("span", "", KIND_NAME[s.kind]));
    sec.setAttribute("aria-labelledby", h.id);
    sec.append(h);
    if (!s.total) {
      sec.append(el("p", "note score-none", "还没下过"));
      root.append(sec);
      continue;
    }
    const dl = el("dl", "score-row");
    const streak = cell(s.streak >= STREAK_HOT ? "streak hot" : "streak", "连胜", String(s.streak), s.best > s.streak ? `最长 ${s.best}` : "");
    // 格子本身不占盒子（display: contents），悬停提示挂在数上
    /** @type {HTMLElement} */ (streak.lastChild).title = `认真下、不留手、棋逢对手的对弈才算连胜${s.streakOf ? `；围棋各路数分开算，这是 ${s.streakOf}的` : ""}`;
    dl.append(cell("rate", "胜率", String(s.rate), "%"), cell("", "局数", String(s.total)), cell("", "胜", String(s.you)), cell("", "负", String(s.her)), cell("", "和", String(s.draw)), streak);
    // 连胜和前面几项之间一道竖线（.score-row::before，占一列）
    const trend = kindTrend(rows, s.kind);
    const tbox = el("div", "score-cell trend");
    const dots = el("dd", "score-dots");
    if (trend.length) dots.append(trendPic(trend));
    else dots.append(el("span", "score-nil", "暂无记录"));
    tbox.append(el("dt", "", trend.length ? `近 ${trend.length} 局` : "走势"), dots);
    dl.append(tbox);
    sec.append(dl);
    root.append(sec);
  }
  // 页脚：图例（三种点各是什么，一个点都没画时不出）和口径；最下面一行三种棋合起来的总计
  const foot = el("p", "score-foot");
  const key = el("span", "score-key");
  key.setAttribute("aria-hidden", "true");
  if (root.querySelector(".score-trend"))
    for (const [res, name] of [["you", "胜"], ["her", "负"], ["draw", "和"]]) {
      const one = el("span", "");
      const pic = svg("svg", { viewBox: `0 0 ${STEP} ${STEP}` });
      const m = mark(res, STEP / 2);
      m.setAttribute("cy", String(STEP / 2));
      pic.append(m);
      one.append(pic, name);
      key.append(one);
    }
  foot.append(key, el("span", "", "指点局不算成绩"));
  const all = sum(list);
  const total = el("p", "score-total");
  total.append(el("span", "", "共"), el("b", "", String(all.you + all.her + all.draw)), el("span", "", "局"));
  for (const [name, n] of [["胜", all.you], ["负", all.her], ["和", all.draw]]) total.append(el("b", "", String(n)), el("span", "", name));
  root.append(foot, total);
}
