// @ts-check
// 画围棋棋盘（docs/go.md §4）：9 / 13 / 19 路，四边各留一格标坐标（列 A–T 跳过 I，行从下往上）；星位、子、最后一手、劫（□）、
// 鼠标下的虚影、键盘光标、两步落子（半透明的子 + 墨蓝虚线圈）、提子、点目时的地（小方块）和死子（半透明 + ×）；启蒙的只亮一块、标一片、数气。
// 只管画和「点在哪个交叉点」，规则、引擎都不在这里。和五子棋一样的那一半（尺寸、坐标换算、点击命中、一颗子、光照层的两遍画、
// 悬停、手数、光标、收子摆子）在 web/stone-board.js，这里只留围棋自己的。样子全从 CSS 变量读（web/go-theme.css），换主题不改这里：
//   --stone-kind：glossy 立体的子 / flat 平涂；--grid、--frame、--star、--coord；子 --stone-black(-hi/-rim)、--stone-white(-hi/-rim)、--stone-shadow；
//   --vermilion 死子的 ×、劫的 □；--own-black、--own-white（「r g b」三个数）、--own-alpha 地的方块。记号（最后一手、提示、光标、你的选择……）
//   的颜色和画法在 web/marks.js（--cursor、--hint、--mark）。
// 动的：落子（斜着夹下来、碰到盘面滑过去停住，效果层 web/feel-hand.js 的 dropStone）、准备落子的呼吸悬停（hoverHold；两步落子的第一下也是它）、
// 提子飘进侧边栏（web/feel-capture.js 的 goCapture）、点目方块一圈圈出来（0.6 秒）；动完就停。
// 动效「关」（web/motion.js）时直接画成最后的样子（悬停还是那颗半透明虚影）。drop、hand 两个字段同 board-view.js。

const SCORE_MS = 600;
import { LINE_STEP, SHOULD_ALPHA, STRUCK_ALPHA, drawFlash, drawHint, drawLast, drawLineStep, drawPicked, drawShould, drawStrike, markColors } from "./marks.js";
import { coordBand, coordMargin, coordPx, coordsQuiet } from "./coord-label.js";
import { litFor } from "./feel-lighting.js";
import { motion, still } from "./motion.js";
import { drawGood, goodMark } from "./feel-key.js";
import { dropImpact, dropStone } from "./feel-hand.js";
import { goCapture } from "./feel-capture.js";
import { dropSound, goCaptureSound } from "./feel-sound.js";
import { slipEdge } from "./board-edge.js";
import { NUM_FONT, createStoneBoard, matColors } from "./stone-board.js";

/** 落着时影子的软硬、往下偏多少（× 半径）：照 0.36 的样子（以前是 shadowBlur 0.35r、往下 0.12r）；光照见 web/feel-light.js。 */
const REST = { soft: 0.26, drop: 0.09 };
/** 子的半径（× 格距）；坐标带要让开边上的子。 */
const STONE_R = 0.465;
const COLS = "ABCDEFGHJKLMNOPQRST";

/** 星位（和 go-rules.js 的 starPoints 一样，这里只要 x、y）。 */
function stars(n) {
  const a = n >= 13 ? 3 : 2;
  const b = n - 1 - a;
  const m = (n - 1) / 2;
  const pts = [
    [a, a],
    [b, a],
    [a, b],
    [b, b],
    [m, m],
  ];
  if (n >= 13)
    pts.push(
      [a, m],
      [b, m],
      [m, a],
      [m, b],
    );
  return pts;
}

/** @param {HTMLCanvasElement} canvas */
export function createGoBoardView(canvas) {
  let n = 9;
  /** 点目开始的时间。 */
  let scoreAt = 0;
  let scoreKey = "";
  /** 点错的那一点闪一下（启蒙）：{ i, t }。 */
  let flash = null;
  const FLASH_MS = 600;
  /** 数气演示里连着子的那口气画多大（格距的倍数）：比一般的虚线圈（0.42）小，好让那一笔连线看得见。 */
  const LINKED_R = 0.3;

  const { board: B, A, api } = createStoneBoard(canvas, {
    kind: "go",
    stoneR: STONE_R,
    rest: REST,
    hitR: 0.6,
    size: () => n,
    geometry(px) {
      let step = px / (n + 1);
      let margin = step;
      let fs = 0;
      // 坐标：原来格距 < 12 就不标；标的话字 ≥ 12 像素，四边各留一条坐标带（web/coord-label.js），放不下就把棋盘缩一点
      if (step >= 12) {
        fs = coordPx(step, 0.34, 16);
        margin = Math.max(margin, coordMargin(px, n - 1, coordBand(fs, 2), STONE_R));
        step = (px - margin * 2) / (n - 1);
      }
      // 下沿那一条盘边（外框线到画布下沿）留够写按钮的高（web/board-edge.js）；那里不再写下沿的坐标
      const edge = slipEdge();
      if (edge && margin < edge) {
        margin = edge;
        step = (px - margin * 2) / (n - 1);
      }
      return { step, margin, fs };
    },
    colors: (v) => ({
      kind: v("--stone-kind", "glossy"),
      grid: v("--grid", "rgb(40 30 20 / 0.7)"),
      frame: v("--frame", "rgb(30 22 14 / 0.9)"),
      star: v("--star", "rgb(30 22 14 / 0.9)"),
      coord: v("--coord", "rgb(40 30 20 / 0.6)"),
      black: v("--stone-black", "#111"),
      blackHi: v("--stone-black-hi", "#555"),
      blackRim: v("--stone-black-rim", "transparent"),
      white: v("--stone-white", "#eee"),
      whiteHi: v("--stone-white-hi", "#fff"),
      whiteRim: v("--stone-white-rim", "rgb(0 0 0 / 0.3)"),
      shadow: v("--stone-shadow", "rgb(0 0 0 / 0.35)"),
      rim: v("--lift-rim", "transparent"),
      vermilion: v("--vermilion", "#b8371f"),
      good: v("--good", "#2f6f73"),
      // 材质（web/feel-material.js）：榧木盘的木纹、子的柔光；墨晕在木盘上是 0（不洇）
      mat: matColors(v),
      winUnder: v("--win-under", "rgb(246 240 227 / 0.8)"),
      ownBlack: v("--own-black", "20 18 16"),
      ownWhite: v("--own-white", "250 248 240"),
      ownAlpha: Number(v("--own-alpha", "0.85")) || 0.85,
      ownMap: Number(v("--own-map", "0.3")) || 0.3,
      ownMapWhite: Number(v("--own-map-white", v("--own-map", "0.3"))) || 0.3,
      // 记号的颜色（墨蓝你的、石青建议、朱刚发生的；web/marks.js）
      ...markColors(v),
      // 启蒙（docs/primer.md §9）：只亮一块时外面那一层、标点、标一片、点了的点
      dim: v("--primer-dim", "rgb(244 238 226 / 0.62)"),
      // 光照层开着时（窗影、树影已经在盘上）外面那一层换淡罩，不再叠一层压暗
      dimLit: v("--primer-dim-lit", v("--primer-dim", "rgb(244 238 226 / 0.62)")),
      // 外面那一层怎么盖（边不做成一格一格的台阶）：soft 边上糊开多宽（几格）；near 紧挨着那一圈有几成浓、
      // fall 每远一格再浓几成（到 1 为止；0 是一样浓）；blend 怎么叠（source-over 盖上去 / multiply 像落在阴影里）
      dimSoft: Number(v("--primer-dim-soft", "0")) || 0,
      dimNear: Number(v("--primer-dim-near", "1")) || 1,
      dimFall: Number(v("--primer-dim-fall", "0")) || 0,
      dimBlend: v("--primer-dim-blend", "source-over"),
      // 标一片、数气是讲解：石青（主题里 --primer-mark 指 --hint）
      markInk: v("--primer-mark", v("--hint", "#2f6f62")),
      area: v("--primer-area", v("--hint-glow", "rgb(47 111 98 / 0.14)")),
    }),
    surface: (m) => ({ seed: 5, feather: m.surface === "wood" ? 0 : 0.06 }),
    // 盘边宽过写字要的高时（路数少、格子大），这一行往下让，别被最下一路的子压住
    slipLine: (geo, px) => px - geo.margin + Math.max(2, Math.min(geo.step * STONE_R + 3, geo.margin - slipEdge())),
    drawBoard,
    drawCoords,
    // 半透明的子（该下的、演示的、死子）画在记号那一层，不进盘面
    sceneExtra: () => {
      const s = B.state;
      return [[...(s.dead ?? []), ...(s.ghosts ?? []), ...(s.strike != null && s.strike >= 0 ? [s.strike] : []), ...(s.should ?? []).map((m) => m.s)].sort((a, b) => a - b).join(",")];
    },
    prepare: (next) => setSize(next.size),
    onDraw,
    // 大错被拦：你那颗（半透明的）拿到效果层上画
    blockOf: (next) => ({ ...next.block, mine: { cell: next.block.cell, v: next.cells[next.block.cell] } }),
    handOf,
    paintPass,
  });

  function setSize(size) {
    if (size === n) return;
    n = size;
    B.lastMoves = -1;
  }

  /**
   * 外面那一层的软画法（：由近到远渐暗）：离亮的那块越远越浓（near → 1，每格加 fall），
   * 糊开 soft 格叠回来。紧挨着亮那块的边先往外让半格再糊，亮的那块里的子不被带暗；边上那一圈往画布外多盖一截，
   * 盘边不透出一道亮边。画好的那张按（亮哪几格、颜色、大小）缓存，悬停、落子重画时直接贴。
   */
  /** @type {{ key: string, cv: HTMLCanvasElement | null }} */
  let dimCache = { key: "", cv: null };
  function drawDimSoft(on, color) {
    const g = B.g;
    const colors = B.colors;
    const px = B.px;
    const { step } = B.geometry();
    const key = `${n}|${px}|${canvas.width}|${color}|${colors.dimSoft}|${colors.dimNear}|${colors.dimFall}|${[...on].sort((a, b) => a - b).join(",")}`;
    if (key !== dimCache.key || !dimCache.cv) {
      // 每格离亮的那块几格（8 邻接）
      const dist = new Array(n * n).fill(Infinity);
      const q = [];
      for (const i of on) if (i >= 0 && i < n * n) (dist[i] = 0), q.push(i);
      for (let h = 0; h < q.length; h++) {
        const i = q[h];
        const x = i % n;
        const y = (i / n) | 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= n || yy >= n) continue;
            const j = yy * n + xx;
            if (dist[j] > dist[i] + 1) (dist[j] = dist[i] + 1), q.push(j);
          }
      }
      const lit = (x, y) => x >= 0 && y >= 0 && x < n && y < n && on.has(y * n + x);
      const mk = () => {
        const c = document.createElement("canvas");
        c.width = canvas.width;
        c.height = canvas.height;
        return c;
      };
      const oc = mk();
      const og = /** @type {CanvasRenderingContext2D} */ (oc.getContext("2d"));
      og.setTransform(g.getTransform());
      og.fillStyle = color;
      const pad = (colors.dimSoft + 1) * step;
      const inset = colors.dimSoft > 0 ? step / 2 : 0;
      for (let i = 0; i < n * n; i++) {
        if (on.has(i)) continue;
        const [cx, cy] = B.xy(i);
        const x = i % n;
        const y = Math.floor(i / n);
        const x0 = (x === 0 ? -pad : cx - step / 2) + (lit(x - 1, y) ? inset : 0);
        const y0 = (y === 0 ? -pad : cy - step / 2) + (lit(x, y - 1) ? inset : 0);
        const x1 = (x === n - 1 ? px + pad : cx + step / 2) - (lit(x + 1, y) ? inset : 0);
        const y1 = (y === n - 1 ? px + pad : cy + step / 2) - (lit(x, y + 1) ? inset : 0);
        og.globalAlpha = Math.min(1, colors.dimNear + colors.dimFall * (Math.min(dist[i], 9) - 1));
        og.fillRect(x0, y0, x1 - x0, y1 - y0);
      }
      let out = oc;
      if (colors.dimSoft > 0) {
        out = mk();
        const bg = /** @type {CanvasRenderingContext2D} */ (out.getContext("2d"));
        bg.filter = `blur(${((colors.dimSoft * step * canvas.width) / Math.max(1, px)).toFixed(1)}px)`;
        bg.drawImage(oc, 0, 0);
      }
      dimCache = { key, cv: out };
    }
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = /** @type {GlobalCompositeOperation} */ (colors.dimBlend);
    g.drawImage(/** @type {HTMLCanvasElement} */ (dimCache.cv), 0, 0);
    g.restore();
  }

  function drawBoard({ coords = true } = {}) {
    const g = B.g;
    const colors = B.colors;
    const { margin, step } = B.geometry();
    const end = margin + (n - 1) * step;
    B.gridLines(Math.max(0.6, Math.min(1.1, step * 0.04)));
    g.strokeStyle = colors.frame;
    g.lineWidth = Math.max(1, Math.min(2, step * 0.07));
    g.strokeRect(margin, margin, end - margin, end - margin);
    g.fillStyle = colors.star;
    const d = Math.max(1.6, step * 0.1);
    for (const [x, y] of stars(n)) {
      const [cx, cy] = B.at(x, y);
      g.beginPath();
      g.arc(cx, cy, d, 0, Math.PI * 2);
      g.fill();
    }
    if (coords) drawCoords();
  }

  /** 坐标：四边都写（下沿留给盘边的按钮时不写下沿）。 */
  function drawCoords() {
    if (coordsQuiet()) return;
    B.coordLabels(B.colors.coord, { cols: COLS, bottom: !slipEdge(), right: true });
  }

  /**
   * draw(next) 收的局面：{ size, cells, moves, last?, captured?, ko?, hover?, ghost?, cursor?, pending?, owner?, dead?, hints?, strike?, numbers?, own? }。
   *   own：形势图（复盘，每点归属 −1–1，黑为正）；
   *   owner：点目时每个格子归谁（1 黑地、2 白地，有子的格子不画）；dead：判死的子；pending：两步落子点的第一下（格子号）；
   *   captured：这一手刚提掉的子（飘进侧边栏）；fadeColor 它们的颜色；capCount 提完以后提子的那一方一共提了几颗（侧边栏的数一颗颗加）；numbers：每个格子上标的手数（看以前的局时，0 不标）。
   *   启蒙（docs/primer.md §9）：focus 只亮的那几个格子（外面淡一层）；marks 标的点（虚线圈）；area 标的一片（淡方框）；
   *   picked 点了的点（多选）；labels 演示时标的手数 [{ s, n }]（子上写数字，空点上虚线圈加数字）；links 数气演示里每口气连到哪颗子 [{ from, to }]（一笔短线）；ghosts 演示摆上去的子（半透明）。
   *   strike：做错的那一手（子淡下去、朱笔划掉）。
   */
  function onDraw(next, { prev, now, calm }) {
    // 只亮题目那一块时盘边也暗了：盘边上刻的字换成浅色（web/css/slips.css）
    if (canvas.dataset) canvas.toggleAttribute?.("data-dim", !!next.focus?.length);
    const fresh = next.moves > prev && prev >= 0;
    const key = next.owner ? "s" : "";
    if (key !== scoreKey) {
      scoreKey = key;
      scoreAt = key && !calm ? now : 0;
    }
    // 新下了一手：那颗子斜着夹下来、滑过去停住（你从下方来、她从上方来；不过一手、提子不算）
    if (fresh && next.drop !== false && next.last !== undefined && next.last >= 0 && next.cells[next.last]) {
      const c = next.cells[next.last];
      const by = next.drop?.by ?? (next.ghost && c !== next.ghost ? "her" : "you");
      dropStone(A, { kind: "go", cell: next.last, color: c, by, doubt: next.drop?.doubt ?? null });
      // 声音（web/feel-sound.js）：停住那一刻；提子的落进棋盒
      dropSound({ kind: "go", by, doubt: next.drop?.doubt ?? null, cell: next.last });
      // 提子：落子停住那一刻起，被提的子一颗接一颗拿起来飘进侧边栏「提子」那一行（看不见那一行、「少」：拿起来淡掉）
      if (next.captured?.length) {
        const color = next.fadeColor ?? 3 - c;
        const at = dropImpact({ kind: "go", by, doubt: next.drop?.doubt ?? null, cell: next.last });
        goCapture(A, { cells: next.captured, color, slot: `go-${3 - color}`, at, from: next.last, count: next.capCount ?? null });
        goCaptureSound(next.captured.length, at);
      }
      // 指点局里你这一手是好棋：滑过去停住那一刻圆相圈住、字漂起来
      if (next.good === next.last) goodMark(A, { cell: next.last, at: motion() === "normal" ? 390 : 120 });
    }
  }

  /** 悬停在哪一格（两步落子的第一下优先，再是鼠标；空着才挂）。 */
  function handOf(s) {
    let cell = null;
    if ("hand" in s) cell = s.hand ?? null;
    else if (s.pending !== null && s.pending !== undefined && s.pending >= 0) cell = s.pending;
    else if (s.hover && s.ghost) cell = s.hover[1] * n + s.hover[0];
    if (cell !== null && (s.cells[cell] || !s.ghost)) cell = null;
    // 子一直拿在手上：下不了的地方（free：光标在画布上的位置）子跟着光标，换成「下不了」的样子
    const free = cell === null && s.ghost && s.free ? { x: s.free[0], y: s.free[1] } : null;
    return { cell, color: s.ghost ?? 1, free };
  }

  /** 盘面、坐标之后：形势图、点目的地、子（落着的在盘面那一遍，半透明的在记号那一遍）；死子、手数、最后一手、劫、启蒙的那些、提示、两步落子、虚影、光标。 */
  function paintPass({ S, M, now }) {
    const g = B.g;
    const colors = B.colors;
    const state = B.state;
    const px = B.px;
    const xy = B.xy;
    const { step } = B.geometry();
    let busy = false;
    const dead = new Set(state.dead ?? []);
    // 形势图（复盘，G4）：空点上一层淡淡的颜色（黑方墨色、白方米白），透明度 = |归属| × --own-map；|归属| < 0.2 的不画（还在争的地方是空的）；
    // 一格一整块连起来像一片云，子上不盖。不动，没有动画
    if (M && state.own) {
      const { margin } = B.geometry();
      const end = margin + (n - 1) * step;
      g.save();
      for (let i = 0; i < n * n; i++) {
        const o = state.own[i] ?? 0;
        if (Math.abs(o) < 0.2 || state.cells[i]) continue;
        const [cx, cy] = xy(i);
        const x0 = Math.max(margin - step / 2, cx - step / 2);
        const y0 = Math.max(margin - step / 2, cy - step / 2);
        const x1 = Math.min(end + step / 2, cx + step / 2);
        const y1 = Math.min(end + step / 2, cy + step / 2);
        g.fillStyle = `rgb(${o > 0 ? colors.ownBlack : colors.ownWhite} / ${Math.min(1, Math.abs(o)) * (o > 0 ? colors.ownMap : colors.ownMapWhite)})`;
        g.fillRect(x0, y0, x1 - x0, y1 - y0);
      }
      g.restore();
    }
    // 点目：地的小方块，从中间一圈圈出来
    if (M && state.owner) {
      const t = scoreAt ? Math.min(1, (now - scoreAt) / SCORE_MS) : 1;
      if (t < 1) busy = true;
      const maxR = Math.hypot(n, n) / 2;
      const c0 = (n - 1) / 2;
      for (let i = 0; i < n * n; i++) {
        const o = state.owner[i];
        if (!o || (state.cells[i] && !dead.has(i))) continue;
        const r = Math.hypot((i % n) - c0, Math.floor(i / n) - c0) / maxR;
        if (r > t * 1.05) continue;
        const [cx, cy] = xy(i);
        const s = step * 0.34;
        g.save();
        g.fillStyle = `rgb(${o === 1 ? colors.ownBlack : colors.ownWhite} / ${colors.ownAlpha})`;
        g.strokeStyle = o === 1 ? "transparent" : `rgb(${colors.ownBlack} / 0.35)`;
        g.lineWidth = 0.8;
        g.fillRect(cx - s / 2, cy - s / 2, s, s);
        if (o === 2) g.strokeRect(cx - s / 2, cy - s / 2, s, s);
        g.restore();
      }
    }
    // 子（演示摆上去的半透明）
    const ghosts = new Set(state.ghosts ?? []);
    // 复盘里该下的（三种棋一个画法，web/marks.js）
    const should = new Map((state.should ?? []).filter((m) => state.cells[m.s]).map((m) => [m.s, m]));
    for (let i = 0; i < state.cells.length; i++) {
      const c = state.cells[i];
      if (!c || B.lifted.has(i)) continue;
      const [cx, cy] = xy(i);
      const off = should.has(i) || ghosts.has(i) || dead.has(i) || i === state.strike;
      // 光照层开着：落着的子在盘面那一层，半透明的在记号那一层
      if (off ? !M : !S) continue;
      if (should.has(i)) {
        // 带 cur 的是一步步摆的线：子几乎不透明
        B.stone(cx, cy, c, { alpha: typeof should.get(i).cur === "boolean" ? LINE_STEP.alpha : SHOULD_ALPHA, shadow: false });
        continue;
      }
      if (ghosts.has(i)) {
        B.stone(cx, cy, c, { alpha: 0.62, shadow: false });
        continue;
      }
      if (dead.has(i)) {
        B.stone(cx, cy, c, { alpha: 0.42, shadow: false });
        continue;
      }
      if (i === state.strike) {
        B.stone(cx, cy, c, { alpha: STRUCK_ALPHA, shadow: false });
        continue;
      }
      B.stone(cx, cy, c);
    }
    if (!M) return false;
    // 死子打一个 ×
    for (const i of dead) {
      if (!state.cells[i]) continue;
      const [cx, cy] = xy(i);
      const r = step * 0.22;
      g.save();
      g.strokeStyle = colors.vermilion;
      g.lineWidth = Math.max(1.4, step * 0.07);
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(cx - r, cy - r);
      g.lineTo(cx + r, cy + r);
      g.moveTo(cx + r, cy - r);
      g.lineTo(cx - r, cy + r);
      g.stroke();
      g.restore();
    }
    // 手数（看以前的局）
    /** @type {Map<number, string>} */
    const want = new Map();
    if (state.numbers) for (let i = 0; i < state.cells.length; i++) if (state.numbers[i] && state.cells[i]) want.set(i, String(state.numbers[i]));
    if (B.paintNumbers(want, Math.max(7, Math.round(step * (n >= 19 ? 0.36 : 0.42))), now)) busy = true;
    // 标着手数时不点最后一手
    if (!state.numbers && state.last !== undefined && state.last >= 0 && state.cells[state.last] && !state.owner && !B.lifted.has(state.last)) {
      // 最后一手：子中间一点朱红
      const [cx, cy] = xy(state.last);
      drawLast(g, cx, cy, step, colors);
    }
    // 复盘里标着好棋的那一手：石青圆相 + 「好棋」，静态画
    if (state.goodMark !== undefined && state.goodMark !== null && state.goodMark >= 0 && state.cells[state.goodMark]) {
      const [cx, cy] = xy(state.goodMark);
      drawGood(g, cx, cy, step, colors);
    }
    // 劫：被禁住的那一点一个小 □
    if (state.ko !== null && state.ko !== undefined && state.ko >= 0 && !state.cells[state.ko]) {
      const [cx, cy] = xy(state.ko);
      const s = step * 0.42;
      g.save();
      g.strokeStyle = colors.vermilion;
      g.lineWidth = Math.max(1.2, step * 0.06);
      g.strokeRect(cx - s / 2, cy - s / 2, s, s);
      g.restore();
    }
    // 启蒙：只亮一块（外面盖一层纸色 / 压暗），标一片、标点、点了的点、演示的手数
    if (state.focus?.length && (colors.dimSoft > 0 || colors.dimFall > 0 || colors.dimNear < 1 || colors.dimBlend !== "source-over")) {
      drawDimSoft(new Set(state.focus), litFor(canvas) ? colors.dimLit : colors.dim);
    } else if (state.focus?.length) {
      const on = new Set(state.focus);
      g.save();
      g.fillStyle = litFor(canvas) ? colors.dimLit : colors.dim;
      // 一格一格盖（格子是以交叉点为中心的方块；边上那一圈连坐标一起盖）
      for (let i = 0; i < n * n; i++) {
        if (on.has(i)) continue;
        const [cx, cy] = xy(i);
        const x = i % n;
        const y = Math.floor(i / n);
        const x0 = x === 0 ? 0 : cx - step / 2;
        const y0 = y === 0 ? 0 : cy - step / 2;
        const x1 = x === n - 1 ? px : cx + step / 2;
        const y1 = y === n - 1 ? px : cy + step / 2;
        g.fillRect(x0, y0, x1 - x0, y1 - y0);
      }
      g.restore();
    }
    for (const i of state.area ?? []) {
      const [cx, cy] = xy(i);
      g.save();
      g.fillStyle = colors.area;
      g.strokeStyle = colors.markInk;
      g.lineWidth = 1;
      g.setLineDash([2, 2]);
      g.fillRect(cx - step / 2 + 1, cy - step / 2 + 1, step - 2, step - 2);
      g.strokeRect(cx - step / 2 + 1, cy - step / 2 + 1, step - 2, step - 2);
      g.restore();
    }
    // 看这里（第二级提示）：同提示，不标号；在子上的套在子外面
    for (const i of state.marks ?? []) {
      const [cx, cy] = xy(i);
      drawHint(g, { x: cx, y: cy, step, C: colors, onStone: !!state.cells[i] });
    }
    // 点了的点（你的选择）：墨蓝实线圈，空点上再加一颗墨蓝小点（不只靠颜色）
    for (const i of state.picked ?? []) {
      const [cx, cy] = xy(i);
      drawPicked(g, cx, cy, step, colors, !state.cells[i]);
    }
    // 数气的演示：每口气连一笔到挨着它的那颗子（从子边到虚线圈边）
    for (const { from, to } of state.links ?? []) {
      const [ax, ay] = xy(from);
      const [bx, by] = xy(to);
      const len = Math.hypot(bx - ax, by - ay) || 1;
      const ux = (bx - ax) / len;
      const uy = (by - ay) / len;
      g.save();
      g.strokeStyle = colors.markInk;
      g.lineWidth = Math.max(2.5, step * 0.1);
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(ax + ux * step * 0.46, ay + uy * step * 0.46);
      g.lineTo(bx - ux * step * LINKED_R, by - uy * step * LINKED_R);
      g.stroke();
      g.restore();
    }
    const linked = new Set((state.links ?? []).map((l) => l.to));
    for (const { s: i, n: k } of state.labels ?? []) {
      const [cx, cy] = xy(i);
      g.save();
      if (!state.cells[i] && linked.has(i)) {
        // 连着子的那口气：小一圈、淡淡填一层，那一笔连线露得出来
        g.beginPath();
        g.arc(cx, cy, step * LINKED_R, 0, Math.PI * 2);
        g.globalAlpha = 0.16;
        g.fillStyle = colors.markInk;
        g.fill();
        g.globalAlpha = 1;
        g.strokeStyle = colors.markInk;
        g.lineWidth = 1.6;
        g.stroke();
      } else if (!state.cells[i]) {
        g.strokeStyle = colors.markInk;
        g.lineWidth = 1.4;
        g.setLineDash([3, 2.5]);
        g.beginPath();
        g.arc(cx, cy, step * 0.42, 0, Math.PI * 2);
        g.stroke();
        g.setLineDash([]);
      }
      g.fillStyle = !state.cells[i] ? colors.markInk : state.cells[i] === 1 ? colors.whiteHi : colors.black;
      g.font = `600 ${Math.max(9, Math.round(step * 0.46))}px ${NUM_FONT}`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(String(k), cx, cy + 0.5);
      g.restore();
    }
    // 点错了：朱 × 一闪（动效关时标着，下次画时去掉）
    if (flash) {
      const t = Math.min(1, (now - flash.t) / FLASH_MS);
      if (t < 1 || still()) {
        if (t < 1) busy = true;
        drawFlash(g, ...xy(flash.i), step, colors, still() ? 0.9 : 1 - t);
      } else flash = null;
    }
    // 做错的那一手：子淡下去 + 朱色斜划（同五子棋、象棋）
    if (state.strike != null && state.strike >= 0 && state.cells[state.strike]) drawStrike(g, ...xy(state.strike), step, colors);
    for (const [i, m] of should) {
      const [cx, cy] = xy(i);
      if (typeof m.cur === "boolean") drawLineStep(g, { x: cx, y: cy, step, n: m.n, count: m.total ?? should.size, cur: m.cur, hint: colors.hint, font: NUM_FONT, stone: state.cells[i] });
      else drawShould(g, { x: cx, y: cy, step, n: m.n, count: should.size, hint: colors.hint, on: colors.whiteHi, font: NUM_FONT });
    }
    // 推荐点：石青虚线圈 + 淡底，两个以上才在右上角标 1、2
    const hints = (state.hints ?? []).filter((i) => !state.cells[i]);
    hints.forEach((i, k) => {
      const [cx, cy] = xy(i);
      drawHint(g, { x: cx, y: cy, step, C: colors, n: k + 1, count: hints.length, on: colors.whiteHi, font: NUM_FONT });
    });
    // 两步落子的第一下（你的、还没落定）：半透明的子 + 墨蓝虚线圈
    if (state.pending !== null && state.pending !== undefined && state.pending >= 0 && !state.cells[state.pending]) B.pendingAt(state.pending, state.ghost ?? 1);
    // 鼠标下的虚影（动效「关」时；别的时候是效果层上的呼吸悬停）
    B.hoverGhost(0.4, (i) => state.pending === i);
    // 键盘光标：一圈淡光加四个角
    B.cursor();
    return busy;
  }

  return {
    ...api,
    /** 交叉点间距（CSS 像素）：两步落子看它。 */
    step: () => B.geometry().step,
    /** 点错的那一点闪一下（减少动态效果时就标一圈，下次画时去掉）。 */
    flashAt: (i) => {
      flash = { i, t: performance.now() };
      B.repaint();
    },
    clearFlash: () => {
      flash = null;
    },
  };
}
