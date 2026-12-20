// @ts-check
// 侧边栏里的几样怎么画（docs/minigames-ai.md §3.0）：这一局的记录（她说的、你问的、几手一条分隔）、以前的对局列表、局势折线。
// 只管 DOM，局面和消息在 main.js。字体的规矩：只有她最新的那一句用书法（马善政）——整句短的整句书法，长的只写头一个短句
// （`brushHead`），切不出的整句正文；旧话和长讲解用宋体；
// 坐标、数字一律用正常字体（书法里的 G7、J9 会变形），所以她的话里的英文字母和数字单独包一层。

import { SPEECH_CHARS } from "./fonts/charset.js";

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/** 书法写这一句：短（≤ 40 字）、马善政里都有这些字。 */
export function brushable(text) {
  if (!text || [...text].length > 40) return false;
  return [...text].every((c) => c.charCodeAt(0) < 0x80 || SPEECH_CHARS.includes(c));
}

/**
 * 最新一句的书法头：第一个短句（第一个逗号、句号、问号、叹号、破折号、省略号前，连那个标点）
 * 写成书法、单独一行，后面接正文。
 * - 回 { head, rest }：切得出——短句头 1–8 个字、马善政里都有、不带坐标数字，后面还有话。
 * - 回 { head: text, rest: "" }：整句本来就短（≤ 10 个字、没切点或切完后面没话）又写得了书法：整句书法。
 * - 回 null：切不出好的头（太长、没有标点、带数字）：整句正文。模型的话也走这里，不另判断。
 */
export function brushHead(text) {
  const t = String(text ?? "").trim();
  if (!t) return null;
  const chars = [...t];
  const m = /^([^，,。！？!?—…]{1,8})([，,。！？!?]|——|…+)\s*/.exec(t);
  const ok = (s) => !/[A-Za-z0-9]/.test(s) && brushable(s);
  if (m && m[0].length < t.length) {
    const head = m[1] + m[2].replace(",", "，").replace("!", "！").replace("?", "？");
    return ok(head) ? { head, rest: t.slice(m[0].length) } : null;
  }
  if (chars.length <= 10 && ok(t)) return { head: t, rest: "" };
  return null;
}

/** 把一句话写进 node：坐标、数字、英文另包一层 .num（正常字体）。 */
export function richText(node, text) {
  node.textContent = "";
  for (const part of String(text).split(/([A-Za-z0-9][A-Za-z0-9.+%\-−]*)/)) {
    if (!part) continue;
    if (/^[A-Za-z0-9]/.test(part)) node.append(el("span", "num", part));
    else node.append(document.createTextNode(part));
  }
}

/**
 * 书法那一截句末的「，。、；：」不写出来（书法题字不带句读，行尾那个逗号占一整格、悬着）；读屏照旧念。问号、叹号留着。
 * @param {HTMLElement} node
 */
export function hideTailPunct(node) {
  const last = node.lastChild;
  if (!last || last.nodeType !== Node.TEXT_NODE) return;
  const m = /[，。、；：]+\s*$/.exec(last.textContent ?? "");
  if (!m || m.index === 0) return;
  last.textContent = (last.textContent ?? "").slice(0, m.index);
  node.append(el("span", "sr-only", m[0]));
}

/**
 * 她的话两行以上时，试着只在标点、空格处换行（像字幕按意群断，不把「盯上了」拆成「盯｜上了」）。
 * 只在每一截都放得下一行、最多多出一行时才这样排；放不下（会把「，」挤到下一行行首、或撑出框）就退回逐字断。
 * 要量排出来的大小，所以只在框看得见时起作用；回 true：按标点断了。
 * @param {HTMLElement} p
 */
export function phraseWrap(p) {
  p.classList.remove("phrase");
  const cs = getComputedStyle(p);
  const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.5;
  const h0 = p.getBoundingClientRect().height;
  if (!(lh > 0) || h0 < lh * 1.5) return false;
  p.classList.add("phrase");
  const box = p.getBoundingClientRect();
  const r = document.createRange();
  r.selectNodeContents(p);
  const over = [...r.getClientRects()].some((q) => q.right > box.right + 0.5);
  if (over || box.height > h0 + lh * 1.1) {
    p.classList.remove("phrase");
    return false;
  }
  return true;
}

/** 她在想：三个点（label 空：只有三个点，接在开局的官话后面）。 */
export function thinkingNode(label = "她在想") {
  const t = el("span", label ? "think" : "think dots", label ? label + " " : "");
  for (let k = 0; k < 3; k++) t.append(el("i"));
  return t;
}

/**
 * 这一局的记录。entries：{ kind: "her", text, thinking, long } | { kind: "you", text, via } | { kind: "mv", text } | { kind: "act", text, title, onClick }（你那边的一个按钮）。
 * 最新那句她说的在最下面、大一号；书法只给它（短的时候）。
 * stickBottom：原来就在底部附近（差不到一行），或者没往上翻过（box.dataset.stuck 不是 "no"，见 feedFollow），画完跟到最新一句；smooth 时平滑滚过去。
 * @param {HTMLElement} box
 * @param {any[]} entries
 * @param {{ stickBottom?: boolean, smooth?: boolean, onSee?: ((see: any) => void) | null }} [o]
 */
export function renderFeed(box, entries, { stickBottom = true, smooth = false, onSee = null } = {}) {
  const atBottom = feedGap(box) < feedLine(box);
  box.textContent = "";
  let latest = -1;
  for (let k = entries.length - 1; k >= 0; k--)
    if (entries[k].kind === "her") {
      latest = k;
      break;
    }
  entries.forEach((e, k) => {
    if (e.kind === "mv") return box.append(el("div", "e mv", e.text));
    if (e.kind === "note" && e.stamp) {
      // 带一方朱印的一行（争一手亲手下算你有理：「有理」）
      const d = el("div", "e note stamped");
      d.append(el("span", "stamp", e.stamp), document.createTextNode(e.text));
      return box.append(d);
    }
    if (e.kind === "note") {
      const d = el("div", "e note", e.text);
      if (e.title) d.title = e.title;
      return box.append(d);
    }
    // 你那一边的一句、点了就做（争一手的「那我下给你看」）
    if (e.kind === "act") {
      const d = el("div", "e you act");
      const b = el("button", "chip say", e.text);
      b.type = "button";
      if (e.title) b.title = e.title;
      b.addEventListener("click", () => e.onClick?.());
      d.append(b);
      return box.append(d);
    }
    if (e.kind === "you") {
      const d = el("div", "e you");
      const p = el("p");
      richText(p, e.text);
      d.append(p);
      if (e.via === "pet") d.append(el("span", "via", "在桌面上问的"));
      return box.append(d);
    }
    const d = el("div", `e her${k === latest ? " latest" : ""}`);
    const p = el("p");
    if (e.thinking && !e.text) p.append(thinkingNode());
    else {
      const cut = k === latest && !e.long ? brushHead(e.text) : null;
      if (cut && !cut.rest) {
        richText(p, e.text);
        hideTailPunct(p);
        d.classList.add("brush");
      } else if (cut) {
        // 头一个短句书法、单独一行；后面正文（读屏照一句念）
        d.classList.add("brush-head");
        const h = el("span", "bh", cut.head);
        hideTailPunct(h);
        const r = el("span", "br");
        richText(r, cut.rest);
        p.append(h, r);
      } else richText(p, e.text);
      // 开局的官话写上了、她的话还在路上：后面三个点跳着
      if (e.thinking) (p.querySelector(".br") ?? p).append(thinkingNode(""));
    }
    d.append(p);
    // 终局点评了关键一手：旁边「看那一手」，点了打开复盘停在那一手（五子棋、象棋）
    if (e.see && onSee && !e.thinking) {
      const b = el("button", "link see", "看那一手");
      b.type = "button";
      b.title = `第 ${e.see.turn} ${e.see.unit ?? "手"}`;
      b.addEventListener("click", () => onSee(e.see));
      d.append(b);
    }
    box.append(d);
  });
  // 最近几句按标点断行（要量，只排看得见的那几句）
  for (const p of [...box.querySelectorAll(".e.her > p")].slice(-6)) phraseWrap(/** @type {HTMLElement} */ (p));
  if (stickBottom && (atBottom || box.dataset.stuck !== "no")) feedToEnd(box, smooth);
}

/** 离最底还有多少像素（藏着时是 0）。 */
export const feedGap = (/** @type {HTMLElement} */ box) => box.scrollHeight - box.scrollTop - box.clientHeight;
/** 一行字高（「底部附近」就是差不到这么多）；量不到时 24。 */
export function feedLine(/** @type {HTMLElement} */ box) {
  const h = parseFloat(getComputedStyle(box).lineHeight);
  return h > 0 ? h : 24;
}
/**
 * 滚到最新一句。smooth：平滑滚过去（动效「正常」时）；滚着的时候 dataset.auto 标着，feedFollow 不把中途那几下当成人往上翻。
 * @param {HTMLElement} box
 */
export function feedToEnd(box, smooth = false) {
  delete box.dataset.stuck;
  if (feedGap(box) < 1) return;
  if (!smooth) {
    delete box.dataset.auto;
    box.scrollTop = box.scrollHeight;
    return;
  }
  box.dataset.auto = "1";
  box.scrollTo({ top: box.scrollHeight, behavior: "smooth" });
}
/**
 * 记下人自己往上翻了没有（box.dataset.stuck = "no"）：翻上去看旧话时新话进来不把他拉回去；自己滚回底部附近又跟着。
 * 代码在平滑滚的那一段（dataset.auto）不算；人一动滚轮、手指、键盘就算他的。
 * @param {HTMLElement} box
 */
export function feedFollow(box) {
  box.addEventListener("scroll", () => {
    if (box.dataset.auto) return;
    if (feedGap(box) < feedLine(box)) delete box.dataset.stuck;
    else box.dataset.stuck = "no";
  });
  // 平滑滚的途中又长了一截（新的一句排好、断行以后变高）：滚完差的那点直接补上
  box.addEventListener("scrollend", () => {
    if (box.dataset.auto && box.dataset.stuck !== "no" && feedGap(box) >= 1) box.scrollTop = box.scrollHeight;
    delete box.dataset.auto;
  });
  for (const ev of ["wheel", "touchstart", "keydown"]) box.addEventListener(ev, () => delete box.dataset.auto, { passive: true });
}

/** 「今天 21:40」「昨天 23:12」「11-13 20:50」。 */
export function whenText(ts, now = Date.now()) {
  const d = new Date(ts);
  const n = new Date(now);
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(n) - day(d)) / 86_400_000);
  if (diff === 0) return `今天 ${hm}`;
  if (diff === 1) return `昨天 ${hm}`;
  return `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${hm}`;
}

const LEVEL = { easy: "陪你玩", normal: "认真下", hard: "不留手", adaptive: "棋逢对手" };
export const modeText = (mode, level) => (mode === "guide" ? "指点" : `对弈 ${LEVEL[level] ?? ""}`);
export function resultText(row, liveId, sealedIds) {
  if (row.id === liveId && row.result === null) return { text: "下着", cls: "muted" };
  // 封盘（docs/board-games-ui.md U2）：切到别的棋时留着的那一局
  if (row.result === null && sealedIds?.has(row.id)) return { text: "封盘", cls: "muted" };
  if (row.result === null) return { text: "没下完", cls: "muted" };
  if (row.result === "draw") return { text: "和", cls: "muted" };
  return row.result === "you" ? { text: "胜", cls: "win" } : { text: "负", cls: "lose" };
}

/** 这一局是哪一天（棋录按天分组的小节头）：今天、昨天，再早写月-日。 */
export function dayText(ts, now = Date.now()) {
  const d = new Date(ts);
  const midnight = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((midnight(new Date(now)) - midnight(d)) / 86400000);
  if (diff === 0) return "今天";
  if (diff === 1) return "昨天";
  return `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** 棋种那枚小字印写全名：五子棋 / 围棋 / 象棋（揭棋写「揭棋」）。 */
export const kindSeal = (r) => (r.game === "go" ? "围棋" : r.game === "xiangqi" ? (r.jieqi ? "揭棋" : "象棋") : "五子棋");

/** 棋录页头那一行的数：下完了的几局里胜、负、和各几局（下着、封盘、没下完的不算）。 */
export function recordTally(rows) {
  const t = { n: 0, win: 0, lose: 0, draw: 0 };
  for (const r of rows) {
    if (r.result === null || r.result === undefined) continue;
    t.n++;
    t[r.result === "draw" ? "draw" : r.result === "you" ? "win" : "lose"]++;
  }
  return t;
}

/** 页头那一行：「近 6 局」+ 胜 / 负（有和棋才写和）；一局下完的都没有时收起。 */
export function renderTally(box, rows) {
  const t = recordTally(rows);
  box.textContent = "";
  box.hidden = !t.n;
  if (!t.n) return;
  box.append(el("span", "sum-n", `近 ${t.n} 局`));
  for (const [cls, name, n] of [["win", "胜", t.win], ["lose", "负", t.lose], ["draw", "和", t.draw]]) {
    if (cls === "draw" && !n) continue;
    const s = el("span", `sum-k ${cls}`);
    s.append(el("span", "", name), el("b", "", String(n)));
    box.append(s);
  }
}

/**
 * 以前的对局：按天分组（同一天的头一条上面一行日期），一局一行排成几列：最左胜负一枚小印（胜朱底、负墨框、和淡；
 * 没下完的只写字），再是棋种、玩法、执什么几手，最右几点。onNew：空着时「开一局」打开新局笺。
 */
export function renderRecords(ul, rows, { selected, liveId, sealedIds, now, onPick, onNew }) {
  ul.textContent = "";
  if (!rows.length) {
    const li = el("li", "empty");
    const slot = el("span", "seal-slot");
    slot.setAttribute("aria-hidden", "true");
    const say = el("div", "rec-empty");
    say.append(el("p", "", "暂无记录，下完一局后显示在这里。"));
    if (onNew) {
      const b = el("button", "chip rec-new", "开一局");
      b.type = "button";
      b.addEventListener("click", onNew);
      say.append(b);
    }
    li.append(slot, say);
    ul.append(li);
    return;
  }
  const XQ_HC = { first: "让先", knight: "让单马", knights: "让双马", rook: "让单车", rookKnight: "让车马" };
  let day = null;
  for (const r of rows) {
    const li = el("li");
    const d = dayText(r.startedAt, now);
    if (d !== day) {
      day = d;
      li.classList.add("first");
      li.append(el("div", "rec-day", d));
    }
    const b = el("button", r.id === selected ? "on" : "");
    b.type = "button";
    const res = resultText(r, liveId, sealedIds);
    const kindName = r.game === "go" ? "围棋" : r.game === "xiangqi" ? (r.jieqi ? "揭棋" : "象棋") : "五子棋";
    const what =
      r.game === "go"
        ? `${r.size} 路${r.handicap ? ` 让 ${r.handicap} 子` : ""} · `
        : r.game === "xiangqi" && r.xqHandicap && XQ_HC[r.xqHandicap]
          ? `${XQ_HC[r.xqHandicap]} · `
          : "";
    const hm = whenText(r.startedAt, now).split(" ").at(-1);
    const meta = [
      `执${r.you === "black" ? "黑" : r.you === "red" ? "红" : "白"}`,
      `${r.turns} ${r.game === "xiangqi" ? "步" : "手"}`,
      r.reviewed ? "复盘过" : "",
      // 调试模式里下的（docs/board-games/debug-mode.md「调试模式」）：照记，不算棋缘
      r.debug ? "调试" : "",
    ].filter(Boolean);
    const full = `${whenText(r.startedAt, now)} · ${kindName} · ${what}${modeText(r.mode, r.level)}`;
    b.title = full;
    b.setAttribute("aria-label", `${full} · ${res.text} · ${meta.join(" · ")}`);
    // 下完了的盖一枚印（和是淡的）；下着、封盘、没下完只写字
    const cls = res.cls === "win" || res.cls === "lose" ? `${res.cls} seal` : r.result === "draw" ? "draw seal" : res.cls;
    b.append(
      el("span", `r ${cls}`, res.text),
      el("span", "k", kindName),
      el("span", "t", `${what}${modeText(r.mode, r.level)}`),
      el("span", "m", meta.join(" · ")),
      el("span", "h", hm),
    );
    b.addEventListener("click", () => onPick(r.id));
    li.append(b);
    ul.append(li);
  }
}

/**
 * 转折点（§3.6 先做标点，讲解下一版）：你那几手分差 ≥ 25（大错朱红、好棋石青）、她第一次快赢 / 快输（灰），最多 6 个。
 * moves：[{ by, score, diff }]（score 是下了以后的局势分）。
 */
export function turningPoints(moves) {
  const out = [];
  let near = false;
  moves.forEach((m, k) => {
    if (m.score === null || m.score === undefined) return;
    const prev = k ? (moves[k - 1].score ?? 0) : 0;
    if (m.by === "you" && (m.diff ?? 0) >= 25) out.push({ turn: k + 1, kind: "bad", weight: m.diff });
    else if (m.by === "you" && (m.diff ?? 99) <= 3 && m.score - prev >= 25) out.push({ turn: k + 1, kind: "good", weight: m.score - prev });
    else if (!near && Math.abs(m.score) >= 80) {
      near = true;
      out.push({ turn: k + 1, kind: "near", weight: 30 });
    }
  });
  return out
    .sort((p, q) => q.weight - p.weight)
    .slice(0, 6)
    .sort((p, q) => p.turn - q.turn);
}

const SVG = "http://www.w3.org/2000/svg";
const svg = (tag, attrs) => {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
};

/**
 * 局势折线：上面对你有利，中间一道淡墨是 0；转折点标朱点。at：复盘停在第几手（一道竖线）；onPick(第几手)：点折线跳过去。
 * 以前固定 242 × 84 像素，侧边栏宽时只占一小块；现在和侧边栏一样宽（量 box），高跟着宽（84–150），
 * 线是一笔墨：每一段的粗细跟着那时差多少变（差得越多越粗），转折点的点大一号。
 * @param {HTMLElement} box
 * @param {any[]} moves
 * @param {any[]} points
 * label：左上角写不写「对你有利」（复盘看过一次以后不写，放进折线的悬停）。
 * @param {{ width?: number, height?: number, at?: number | null, onPick?: ((turn: number) => void) | null, label?: boolean }} [o]
 */
export function renderChart(box, moves, points, { width = 0, height = 0, at = null, onPick = null, label = true } = {}) {
  box.textContent = "";
  if (!width) width = Math.round(box.clientWidth) || 242;
  // 复盘那张纸上（有 at）矮一点（给转折点、她讲的那张小笺让地方）
  const cap = at !== null ? 104 : 150;
  if (!height) height = Math.max(84, Math.min(cap, Math.round(width * 0.4)));
  const scores = moves.map((m) => m.score ?? null);
  if (!scores.some((s) => s !== null)) return;
  const n = Math.max(2, scores.length);
  const x = (k) => 6 + (k * (width - 12)) / (n - 1);
  const y = (a) => 8 + (height - 16) * (1 - (a + 100) / 200);
  const s = svg("svg", { width, height: height + 14, viewBox: `0 0 ${width} ${height + 14}`, role: "img", "aria-label": "局势折线：上面对你有利" });
  s.append(svg("line", { x1: 0, y1: y(0), x2: width, y2: y(0), class: "zero" }));
  const pts = /** @type {number[][]} */ (scores.map((v, k) => (v === null ? null : [x(k), y(v)])).filter(Boolean));
  if (pts.length) {
    s.append(svg("path", { d: `M${pts[0][0]},${y(0)} ${pts.map((p) => `L${p[0]},${p[1]}`).join(" ")} L${pts[pts.length - 1][0]},${y(0)} Z`, class: "area" }));
    s.append(svg("polyline", { points: pts.map((p) => p.join(",")).join(" "), class: "curve" }));
    // 一笔墨：每一段按两头离 0 多远加粗（1.2–3.6 像素），圆头接起来
    const zero = y(0);
    const span = Math.max(1, (height - 16) / 2);
    for (let k = 1; k < pts.length; k++) {
      const [a, b] = [pts[k - 1], pts[k]];
      const far = Math.min(1, (Math.abs(a[1] - zero) + Math.abs(b[1] - zero)) / 2 / span);
      s.append(svg("line", { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: "ink", "stroke-width": (1.2 + 2.4 * far).toFixed(2) }));
    }
  }
  const step = Math.max(1, Math.ceil(n / Math.max(6, Math.floor(width / 36))));
  for (let k = 0; k < scores.length; k += step) {
    const t = svg("text", { x: x(k), y: height + 12, class: "tick", "text-anchor": "middle" });
    t.textContent = String(k + 1);
    s.append(t);
  }
  for (const p of points) {
    const v = scores[p.turn - 1];
    if (v === null) continue;
    s.append(svg("circle", { cx: x(p.turn - 1), cy: y(v), r: p.kind === "bad" ? 5.6 : 4.4, class: `dot ${p.kind}` }));
  }
  if (at !== null && at >= 1 && at <= scores.length) s.append(svg("line", { x1: x(at - 1), y1: 2, x2: x(at - 1), y2: height, class: "at" }));
  if (label) {
    const lab = svg("text", { x: 2, y: 10, class: "tick" });
    lab.textContent = "对你有利";
    s.append(lab);
  } else {
    const tip = svg("title", {});
    tip.textContent = "上面对你有利";
    s.prepend(tip);
  }
  if (onPick) {
    // 点哪一手跳到哪一手（键盘用转折点列表、左右键）
    s.classList.add("pick");
    // 点的是图上的一手，不是拖窗口（点进去的页、本局笺都挂了 cirra.drag）
    s.setAttribute("data-no-drag", "");
    s.addEventListener("click", (e) => {
      const r = s.getBoundingClientRect();
      const px = ((e.clientX - r.left) / r.width) * width;
      const k = Math.round(((px - 6) * (n - 1)) / (width - 12));
      onPick(Math.max(1, Math.min(scores.length, k + 1)));
    });
  }
  box.append(s);
}

/** 一手做成了什么（和 src/talk-text.ts 的 LABEL_TEXT 一样）。 */
export const LABEL_TEXT = {
  five: "连五",
  "block-four": "挡冲四",
  open4: "成活四",
  "four-three": "成四三",
  "block-three": "挡活三",
  "double-three": "成双活三",
  four: "冲四",
  three: "做活三",
  block: "挡眠三",
  build: "占位置",
};
const MISSED = { five: "没连五", "block-four": "没挡冲四", "block-three": "没挡活三", open4: "错过了成活四", "four-three": "错过了四三", "double-three": "错过了双活三" };
const COLS = "ABCDEFGHIJKLMNO";
export const coordOf = (i) => `${COLS[i % 15]}${15 - Math.floor(i / 15)}`;

/** 转折点那一行：「第 9 手 F8 · 没挡活三」（和 src/review.ts 的 pointLabel 一样）。 */
export function pointLabel(kind, ply) {
  const head = `第 ${ply.turn} 手${ply.by === "her" ? "她" : ""} ${coordOf(ply.cell)}`;
  if (kind === "bad") {
    const best = ply.best[0];
    const why = best && best.cell !== ply.cell && MISSED[best.label] ? MISSED[best.label] : ply.score <= -100 && ply.before > -100 ? "下了以后她必胜" : "大错";
    return `${head} · ${why}`;
  }
  if (kind === "good") return `${head} · ${LABEL_TEXT[ply.label]}`;
  return `${head} · ${ply.score > 0 ? "她败势" : "她胜势"}`;
}

/**
 * 转折点那一行的短写法：「第 7 手 C3 · 没挡活三」→ 手数、着法、为什么三段。
 * 点的颜色已经说了是大错，「大错」两个字不再写；象棋「大错（亏了差不多一个车）」→「约亏一车」。整句照旧放 title、读屏。
 * 认不出来的（格式变了）原样一段。回 { n, what, why } 或 null。
 */
export function tpShort(text) {
  const m = /^第\s*(\d+)\s*(?:手|步)(她)?\s+(\S+)(?:\s*·\s*(.*))?$/.exec(String(text).trim());
  if (!m) return null;
  let why = (m[4] ?? "").trim();
  why = why === "大错" ? "" : why.replace(/^大错（(.*)）$/, "$1").replace(/^大错\s*·\s*/, "");
  why = why
    .replace(/^亏了差不多一个(.)(（.）)?$/, "约亏一$1")
    .replace(/^亏了一车还多$/, "亏一车多")
    .replace(/^亏了一点$/, "亏一点");
  return { n: Number(m[1]), what: `${m[2] ? "她 " : ""}${m[3]}`, why };
}

/** 把转折点那一行写进 node（.t）：手数一格、着法、为什么（淡）；认不出来的原样写。 */
export function tpLine(node, text) {
  node.textContent = "";
  // 整句（悬停、读屏用）：那一行的按钮 title 取它
  node.dataset.full = String(text);
  const s = tpShort(text);
  if (!s) return richText(node, text);
  const n = el("span", "tn num", String(s.n));
  const w = el("span", "tw");
  richText(w, s.what);
  node.append(n, w);
  if (s.why) {
    const y = el("span", "ty");
    richText(y, s.why);
    node.append(y);
  }
}

/** 不是转折点的那一手：「第 7 手 J6 · 做活三 · 差 2 分」「第 8 手她 K5 · 挡眠三」。 */
export function plyLine(ply) {
  const head = `第 ${ply.turn} 手${ply.by === "her" ? "她" : ""} ${coordOf(ply.cell)} · ${LABEL_TEXT[ply.label]}`;
  // 连五这一手棋已经下完了：不再接「她必胜」「好」（以前写「连五 · 她必胜」）
  if (ply.label === "five") return head;
  if (ply.by === "her") return `${head}${ply.score >= 100 ? " · 你必胜" : ply.score <= -100 ? " · 她必胜" : ""}`;
  const d = ply.diff ?? 0;
  const best = ply.best[0];
  if (d <= 3) return `${head} · 好`;
  return `${head} · 差 ${d} 分${best && best.cell !== ply.cell ? `，该下 ${coordOf(best.cell)}` : ""}`;
}
