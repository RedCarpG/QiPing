// @ts-check
// 画五子棋的棋盘：线、星位、棋子、最后一手、连成的那一串、光标、鼠标下的虚影；游历的石头、小盘。
// 只管画和「点在哪个交叉点」，规则、AI 都不在这里。和围棋一样的那一半（尺寸、坐标换算、点击命中、一颗子、光照层的两遍画、
// 悬停、手数、光标、收子摆子）在 web/stone-board.js，这里只留五子棋自己的：几何（坐标带、盘边）、盘面（发光的外框、菱形星位、
// 只写上沿和左沿的坐标）、新下一手时播什么（关键一手、连五那条金线）、记号那一遍画什么。
// 样子（线、子、连五那条线、光标的颜色）都从 CSS 变量读，在 web/theme.css 里；换风格不用改这里。
// 动的：新落的子从空中落下（效果层 web/feel-hand.js 的 dropStone）、准备落子的呼吸悬停（hoverHold；动效「关」时还是那颗虚影）、
// 连五那条金线描出来（约 0.9 秒）；动完就停，静止时不跑逐帧。动效「关」（web/motion.js）时直接画成最后的样子。
// 只有正在下的一局播落下：复盘、看以前的局 moves 是 -1；drop: false 也不播。drop: { by: "you" | "her", doubt } 说这一手谁下的、
// 她犹豫时先悬在哪一点（不传就按 ghost 猜：和 ghost 同色是你）。hand：悬停挂在哪一格（不传就是 pending ?? hover）。
// 光照层（web/feel-lighting.js）：开着时盘面（线、星、落着的子）画进光照层的底色画布、再交高度和材质（只在局面变了时），
// #board 上只画记号（坐标、最后一手、连五、提示、光标、虚影……），不受光；没开（没 WebGL、软件渲染、单元测试）照老样子全画在 #board 上。

import { LINE_STEP, SHOULD_ALPHA, STRUCK_ALPHA, drawHint, drawLast, drawLastRing, drawLineStep, drawShould, drawStrike, markColors } from "./marks.js";
import { coordBand, coordMargin, coordPx, coordsQuiet } from "./coord-label.js";
import { dropStone, feelNow } from "./feel-hand.js";
import { drawGood, goodMark, keyDrop } from "./feel-key.js";
import { dropSound, keySound } from "./feel-sound.js";
import { motion } from "./motion.js";
import { slipEdge } from "./board-edge.js";
import { NUM_FONT, createStoneBoard, matColors } from "./stone-board.js";

const WIN_MS = 900;

/** 这次比上次多出来的子（1、2 是棋子；3 是游历的石头，不算）。 */
export function newStones(before, after) {
  const out = [];
  for (let i = 0; i < after.length; i++) if ((after[i] === 1 || after[i] === 2) && before[i] !== after[i]) out.push(i);
  return out;
}

const easeOut = (t) => 1 - Math.pow(1 - t, 3);
/** 子的半径（× 格距），留坐标带时算进去。 */
const STONE_R = 0.45;
/** 落着时影子的软硬、往下偏多少（× 半径）：照 0.36 的样子（以前是 shadowBlur 0.5r、往下 0.14r）。 */
const REST = { soft: 0.32, drop: 0.1 };
/** 外面那道淡框离网格多远。 */
const frameOut = (/** @type {number} */ step) => Math.max(5, step * 0.38);

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ size: number, stars: [number, number][], coords?: boolean }} spec
 */
export function createBoardView(canvas, spec) {
  /** 连五那条线开始描的时间。 */
  let winAt = 0;
  let winKey = "";

  const { board: B, A, api } = createStoneBoard(canvas, {
    kind: "gomoku",
    stoneR: STONE_R,
    rest: REST,
    hitR: 0.55,
    size: () => spec.size,
    geometry(px) {
      // 标坐标时边上留出坐标带（字 ≥ 12 像素，在边上那颗子外面；web/coord-label.js）
      const span = spec.size - 1;
      let margin = Math.max(13, px * (spec.coords && px >= 300 ? 0.058 : 0.05));
      let fs = 0;
      if (spec.coords && px >= 300) {
        fs = coordPx((px - margin * 2) / span);
        margin = Math.max(margin, coordMargin(px, span, coordBand(fs, 2), STONE_R));
      }
      // 下沿那一条盘边（外框线到画布下沿）留够写按钮的高（web/board-edge.js）；外框线离网格 frameOut 格
      const edge = slipEdge();
      if (edge) margin = Math.max(margin, edge + frameOut((px - margin * 2) / span));
      const step = (px - margin * 2) / span;
      return { margin, step, fs };
    },
    colors: (v) => ({
      grid: v("--grid", "rgb(220 188 124 / 0.4)"),
      frame: v("--frame", "#e4c88c"),
      frameGlow: v("--frame-glow", "transparent"),
      star: v("--star", "#dcbc7c"),
      black: v("--stone-black", "#070605"),
      blackHi: v("--stone-black-hi", "#6a625a"),
      blackRim: v("--stone-black-rim", "transparent"),
      white: v("--stone-white", "#d9ceb6"),
      whiteHi: v("--stone-white-hi", "#fffaf0"),
      whiteRim: v("--stone-white-rim", "transparent"),
      shadow: v("--stone-shadow", "rgb(0 0 0 / 0.5)"),
      rim: v("--lift-rim", "transparent"),
      win: v("--win", "#f3d590"),
      winGlow: v("--win-glow", "rgb(240 200 120 / 0.9)"),
      winUnder: v("--win-under", "rgb(20 12 4 / 0.55)"),
      // 记号的颜色（墨蓝你的、石青建议、朱刚发生的；web/marks.js）
      ...markColors(v),
      muted: v("--muted", "rgb(0 0 0 / 0.5)"),
      vermilion: v("--vermilion", "#b8371f"),
      text: v("--text", "#2a221a"),
      good: v("--good", "#2f6f73"),
      // 材质（web/feel-material.js）：盘面的纹、子的柔光、墨晕
      mat: matColors(v),
    }),
    surface: () => ({ seed: 3 }),
    slipLine: (geo, px) => px - geo.margin + frameOut(geo.step) + 1,
    drawBoard,
    drawCoords,
    sceneExtra: () => [B.state.hidden ? [...B.state.hidden].sort((a, b) => a - b).join(",") : "", B.state.small ? 1 : 0, B.state.shut?.join(",") ?? ""],
    onDraw,
    handOf,
    paintPass,
  });

  /** 石头（落石）：一块方的灰石，带一道裂纹；不像子，减少动效时一样。 */
  function rock(cx, cy) {
    const g = B.g;
    const { step } = B.geometry();
    const r = step * 0.42;
    g.save();
    g.fillStyle = B.colors.muted;
    g.globalAlpha = 0.85;
    g.beginPath();
    g.roundRect?.(cx - r, cy - r, r * 2, r * 2, r * 0.25);
    if (!g.roundRect) g.rect(cx - r, cy - r, r * 2, r * 2);
    g.fill();
    g.globalAlpha = 1;
    g.strokeStyle = B.colors.grid;
    g.lineWidth = Math.max(1, step * 0.05);
    g.beginPath();
    g.moveTo(cx - r * 0.5, cy - r * 0.6);
    g.lineTo(cx, cy);
    g.lineTo(cx + r * 0.2, cy + r * 0.6);
    g.stroke();
    g.restore();
  }

  const onEdge = (i) => {
    const n = spec.size;
    const x = i % n;
    const y = (i - x) / n;
    return x === 0 || y === 0 || x === n - 1 || y === n - 1;
  };

  function drawBoard({ coords = true } = {}) {
    const g = B.g;
    const colors = B.colors;
    const n = spec.size;
    const { margin, step } = B.geometry();
    const end = margin + (n - 1) * step;
    // 格线：细
    B.gridLines(Math.max(0.5, step * 0.035));
    // 外框：最亮，带一点光；再往外一道很淡的框
    g.save();
    g.shadowColor = colors.frameGlow;
    g.shadowBlur = 4;
    g.strokeStyle = colors.frame;
    g.lineWidth = Math.max(0.9, step * 0.06);
    g.strokeRect(margin, margin, end - margin, end - margin);
    g.restore();
    const o = frameOut(step);
    g.strokeStyle = colors.grid;
    g.lineWidth = 0.6;
    g.strokeRect(margin - o, margin - o, end - margin + o * 2, end - margin + o * 2);
    // 星位：小菱形
    g.fillStyle = colors.star;
    const d = Math.max(2, step * 0.12);
    for (const [x, y] of spec.stars) {
      const [cx, cy] = B.at(x, y);
      g.beginPath();
      g.moveTo(cx, cy - d);
      g.lineTo(cx + d, cy);
      g.lineTo(cx, cy + d);
      g.lineTo(cx - d, cy);
      g.closePath();
      g.fill();
    }
    if (coords) drawCoords();
  }

  /** 坐标：列 A–O、行从下往上 1–15（她说的 G9、J9 照这个找）；正常字体，数字不用书法。 */
  function drawCoords() {
    if (coordsQuiet()) return;
    B.coordLabels(B.colors.muted, { cols: "ABCDEFGHIJKLMNO" });
  }

  /**
   * draw(next) 收的局面（stone-board.js 的 draw 先记下、处理悬停和被拦，再叫这里）：
   * { cells, moves, last?, line?, cursor?, hover?, ghost?, pending?: { cell, color }, hints?, threats?, numbers?, dots?, lineBy?: "you" | "her",
   *   should?: { s, n, color, cur? }[] }。should 是复盘里该下的（半透明的子 + 石青虚线圈 + 小号；带 cur 的是一步步摆的线，见 marks.js 的 drawLineStep）；ghost 是虚影的颜色（轮到你时画在鼠标下面）；
   *   pending 是指导里还没落的那颗（半透明、一圈墨蓝虚线）；hints 是推荐点（石青虚线圈 + 1、2）；threats 是她的威胁点（淡朱的点）；
   *   numbers 在子上标手数（看以前的局、复盘）。moveList 是下过的格子（标手数用）；ring 是复盘里正在讲的那一手（朱圈）；
   *   walk 是复盘又走了一次（{ seq, dir }）：新号、只走一手时 stone-board.js 播那一手的落定 / 淡掉；
   *   游历：cells 里 3 是石头；hidden 是淡掉不画的子（Set）；small 是 13 路（外圈盖一层）；shut 是这一手下不了的空格（同样盖一层）
   */
  function onDraw(next, { before, prev, now, calm }) {
    const fresh = next.moves > prev && prev >= 0 && next.last !== undefined && next.last >= 0 && next.drop !== false;
    // 一次多了两手（你那一手和她应的一起摆上）：last 之外那一颗也落下，不让它直接冒出来。
    // 该由调用的一方分两次画（她那一手等你那颗落定再上盘，web/her-lands.js），这里只兜底、在控制台说一声
    const extra = fresh && next.moves - prev === 2 ? newStones(before, next.cells).filter((c) => c !== next.last) : [];
    const key = next.line ? next.line.join(",") : "";
    if (key !== winKey) {
      winKey = key;
      winAt = key && !calm ? now : 0;
    }
    // 新下了一手（悔棋、新局不算）：那颗子从空中落下（你从下方来、她从上方来）
    if (extra.length === 1) {
      console.warn("棋盘：一次重画多了两手，前一手照样落下；该分两次画", extra[0], next.last);
      const c = next.cells[extra[0]];
      dropStone(A, { kind: "gomoku", cell: extra[0], color: c, by: next.ghost && c !== next.ghost ? "her" : "you", doubt: null });
    }
    if (fresh) {
      const c = next.cells[next.last];
      const by = next.drop?.by ?? (next.ghost && c !== next.ghost ? "her" : "you");
      // 赢的那一手（对弈、残局、游历都算）：关键一手 +「敲」；别的照常落下
      const wins = !!next.line?.includes(next.last);
      const key = wins && keyDrop(A, { cell: next.last, color: c, by, line: next.line, lineBy: next.lineBy ?? by });
      if (!key) dropStone(A, { kind: "gomoku", cell: next.last, color: c, by, doubt: next.drop?.doubt ?? null });
      // 残局、游历那条金线：等「敲」完了再从一头描到另一头
      if (key && !next.dots && winAt) winAt = now + (feelNow()?.remaining("lead") ?? 0);
      // 声音（web/feel-sound.js）：拍到盘面那一刻；动效关了照响
      if (wins) keySound({ by });
      else dropSound({ kind: "gomoku", by, doubt: next.drop?.doubt ?? null, cell: next.last });
      // 指点局里你这一手是好棋：落定那一刻圆相圈住、字漂起来
      if (next.good === next.last) goodMark(A, { cell: next.last, at: motion() === "normal" ? 300 : 140 });
    }
  }

  /** 悬停在哪一格、什么颜色（空着才挂）。 */
  function handOf(s) {
    const n = spec.size;
    let cell = null;
    let color = s.ghost ?? 0;
    if ("hand" in s) cell = s.hand ?? null;
    else if (s.pending) {
      cell = s.pending.cell;
      color = s.pending.color;
    } else if (s.hover && s.ghost) cell = s.hover[1] * n + s.hover[0];
    if (cell !== null && (s.cells[cell] || !color)) cell = null;
    // 子一直拿在手上：下不了的地方（free：光标在画布上的位置）子跟着光标，换成「下不了」的样子
    const free = cell === null && color && s.free ? { x: s.free[0], y: s.free[1] } : null;
    return { cell, color, free, alpha: s.block && cell === s.block.cell ? 0.82 : 0.5 };
  }

  /** 盘面、坐标之后：威胁点、小盘、子（盘面那一遍）；连五、最后一手、手数、好棋、圈、斜划、还没落的、提示、该下、虚影、光标（记号那一遍）。 */
  function paintPass({ S, M, now }) {
    const g = B.g;
    const colors = B.colors;
    const state = B.state;
    const xy = B.xy;
    const n = spec.size;
    const { step } = B.geometry();
    // 她的威胁点：淡朱的一点（指导里才给）
    for (const i of M ? (state.threats ?? []) : []) {
      if (state.cells[i]) continue;
      const [cx, cy] = xy(i);
      g.save();
      g.fillStyle = colors.vermilion;
      g.globalAlpha = 0.13;
      g.beginPath();
      g.arc(cx, cy, step * 0.43, 0, Math.PI * 2);
      g.fill();
      g.globalAlpha = 0.55;
      g.beginPath();
      g.arc(cx, cy, step * 0.09, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    // 游历（web/journey/）：小盘时外面一圈盖一层（13 路）；石头（值 3）画成方的、不是子；淡掉的子（盲点、盲下）不画
    if (M && state.small) {
      const [ax, ay] = xy(0);
      const [bx, by] = xy(n * n - 1);
      g.save();
      g.fillStyle = colors.muted;
      g.globalAlpha = 0.28;
      const h = step * 0.5;
      g.beginPath();
      g.rect(ax - h, ay - h, bx - ax + 2 * h, by - ay + 2 * h);
      g.rect(ax + step * 0.5, ay + step * 0.5, bx - ax - step, by - ay - step);
      g.fill("evenodd");
      g.restore();
    }
    // 这一手下不了的空格（双子、先机的第二颗离第一颗太近的那几格）：和小盘外圈一样盖一层
    if (M && state.shut?.length) {
      g.save();
      g.fillStyle = colors.muted;
      g.globalAlpha = 0.28;
      const h = step * 0.5;
      for (const i of state.shut) {
        const [cx, cy] = xy(i);
        g.fillRect(cx - h, cy - h, 2 * h, 2 * h);
      }
      g.restore();
    }
    // 子
    let busy = false;
    for (let i = 0; i < (S ? state.cells.length : 0); i++) {
      const c = state.cells[i];
      if (!c) continue;
      const [cx, cy] = xy(i);
      if (c === 3) {
        if (!state.small || !onEdge(i)) rock(cx, cy);
        continue;
      }
      if (state.hidden?.has(i) || B.lifted.has(i)) continue;
      B.stone(cx, cy, c);
    }
    if (!M) return false;
    // 连成的那一串。对弈、指点、复盘（dots，设计 §6「不画连五的线」）：五颗子各一点——你连成的朱点、她的墨点，
    // 底下垫一圈纸色（压在黑子上也看得清）；残局、游历还是一条金线从一头描到另一头，五颗子各一圈光
    if (state.line && state.line.length && state.dots) {
      g.save();
      const ink = state.lineBy === "her" ? colors.text : colors.vermilion;
      for (const i of state.line) {
        if (B.lifted.has(i)) continue;
        const [cx, cy] = xy(i);
        if (state.numbers) {
          // 标着手数：不压数字，圈一圈
          g.strokeStyle = ink;
          g.lineWidth = Math.max(1.2, step * 0.07);
          g.beginPath();
          g.arc(cx, cy, step * 0.5, 0, Math.PI * 2);
          g.stroke();
          continue;
        }
        const r = Math.max(2.4, step * 0.12);
        g.fillStyle = colors.winUnder;
        g.beginPath();
        g.arc(cx, cy, r + Math.max(1, step * 0.04), 0, Math.PI * 2);
        g.fill();
        g.fillStyle = ink;
        g.beginPath();
        g.arc(cx, cy, r, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
    } else if (state.line && state.line.length) {
      const t = winAt ? Math.max(0, Math.min(1, (now - winAt) / WIN_MS)) : 1;
      if (t < 1) busy = true;
      const e = easeOut(t);
      const ends = [Math.min(...state.line), Math.max(...state.line)];
      const [ax, ay] = xy(ends[0]);
      const [bx, by] = xy(ends[1]);
      const tx = ax + (bx - ax) * e;
      const ty = ay + (by - ay) * e;
      g.save();
      g.lineCap = "round";
      // 标手数时不画穿过子的那一笔（会盖住数字），只圈五颗子
      if (state.numbers) {
        g.strokeStyle = colors.win;
        g.lineWidth = Math.max(1.2, step * 0.07);
        for (const i of state.line) {
          const [cx, cy] = xy(i);
          g.beginPath();
          g.arc(cx, cy, step * 0.5, 0, Math.PI * 2);
          g.stroke();
        }
        g.restore();
      } else {
        // 先垫一道暗线：金线压在骨白的子上也看得清
        g.strokeStyle = colors.winUnder;
        g.lineWidth = Math.max(4, step * 0.2);
        g.beginPath();
        g.moveTo(ax, ay);
        g.lineTo(tx, ty);
        g.stroke();
        g.shadowColor = colors.winGlow;
        g.shadowBlur = 10;
        g.strokeStyle = colors.win;
        g.lineWidth = Math.max(2, step * 0.11);
        g.beginPath();
        g.moveTo(ax, ay);
        g.lineTo(tx, ty);
        g.stroke();
        g.lineWidth = Math.max(1, step * 0.05);
        const lit = Math.ceil(state.line.length * e);
        const sorted = [...state.line].sort((p, q) => p - q);
        for (let k = 0; k < lit; k++) {
          const [cx, cy] = xy(sorted[k]);
          g.beginPath();
          g.arc(cx, cy, step * 0.5, 0, Math.PI * 2);
          g.stroke();
        }
        g.restore();
      }
    } else if (state.last !== undefined && state.last >= 0 && state.cells[state.last] && !B.lifted.has(state.last)) {
      // 最后一手：中间一点朱红（下完了有金线，就不再点）
      const [cx, cy] = xy(state.last);
      drawLast(g, cx, cy, step, colors);
    }
    // 手数（看以前的局、复盘）
    /** @type {Map<number, string>} */
    const want = new Map();
    if (state.numbers && state.moveList) state.moveList.forEach((i, k) => want.set(i, String(k + 1)));
    if (B.paintNumbers(want, Math.max(8, Math.round(step * 0.4)), now)) busy = true;
    // 复盘里标着好棋的那一手：石青圆相 + 「好棋」，静态画
    if (state.goodMark !== undefined && state.goodMark !== null && state.goodMark >= 0 && state.cells[state.goodMark]) {
      const [cx, cy] = xy(state.goodMark);
      drawGood(g, cx, cy, step, colors);
    }
    // 复盘里正在讲的那一手（子上标着手数，点不下）、游历里她刚应的那一手：贴着子的朱细圈
    if (state.ring !== undefined && state.ring !== null && state.ring !== state.goodMark && state.cells[state.ring]) {
      const [cx, cy] = xy(state.ring);
      drawLastRing(g, cx, cy, step, colors);
    }
    // 游历里等你点的几颗子（破子、化子能动的）：同样的朱细圈
    for (const i of state.rings ?? []) if (state.cells[i]) drawLastRing(g, ...xy(i), step, colors);
    // 再想一手：原来那一手淡淡摆着（不在 cells 里），朱笔划掉
    if (state.crossed && !state.cells[state.crossed.cell]) {
      const [cx, cy] = xy(state.crossed.cell);
      B.stone(cx, cy, state.crossed.color, { alpha: STRUCK_ALPHA, shadow: false });
      drawStrike(g, cx, cy, step, colors);
    }
    // 残局、游历做错的那一手：子上一笔朱色斜划
    if (state.strike !== undefined && state.strike !== null && state.cells[state.strike]) drawStrike(g, ...xy(state.strike), step, colors);
    // 指导里还没落的那一颗（你的、还没下）：半透明，外面一圈墨蓝虚线
    if (state.pending) B.pendingAt(state.pending.cell, state.pending.color);
    // 推荐点：石青虚线圈 + 淡底；两个以上才在右上角标 1、2（复盘里盘上的子带手数，该下的那一点只一个圈，不和第 1 手撞号）
    const hintNums = (state.hints ?? []).length > 1 && !state.numbers;
    const hintCount = hintNums ? state.hints.length : 1;
    (state.hints ?? []).forEach((i, k) => {
      if (state.cells[i]) return;
      const [cx, cy] = xy(i);
      drawHint(g, { x: cx, y: cy, step, C: colors, n: k + 1, count: hintCount, on: colors.whiteHi, font: NUM_FONT });
    });
    // 复盘里该下的（三种棋一个画法，web/marks.js）：半透明的子 + 石青虚线圈 + 右上角小号
    const should = (state.should ?? []).filter((m) => !state.cells[m.s]);
    // 带 cur 的是一步步摆的线（复盘「该下的」、争一手罚你的那条）：子几乎不透明，号写在子中间，正摆的这一手圈加粗
    for (const m of should) {
      const [cx, cy] = xy(m.s);
      if (typeof m.cur === "boolean") {
        B.stone(cx, cy, m.color, { alpha: LINE_STEP.alpha, shadow: false });
        drawLineStep(g, { x: cx, y: cy, step, n: m.n, count: m.total ?? should.length, cur: m.cur, hint: colors.hint, font: NUM_FONT, stone: m.color });
        continue;
      }
      B.stone(cx, cy, m.color, { alpha: SHOULD_ALPHA, shadow: false });
      drawShould(g, { x: cx, y: cy, step, n: m.n, count: should.length, hint: colors.hint, on: colors.whiteHi, font: NUM_FONT });
    }
    // 鼠标下的虚影（动效「关」时；别的时候是效果层上的呼吸悬停）
    B.hoverGhost(0.42);
    // 键盘光标：一圈淡光加四个角
    B.cursor();
    return busy;
  }

  return api;
}
