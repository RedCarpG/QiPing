// @ts-check
// 共用场景库（docs/board-games/debug-mode.md §15.4）：调试页「跳到场景」「播一遍」、截图脚本、页面测试都从这里摆局面，
// 不再各写一份着法。只在用到时 import（调试关着时页面不加载它）。
//
// 一个场景：
//   name   名字（页面钩子 __boardGamesScene(name)、截图脚本用）；game 棋种；group 调试窗口里分在哪一排；label 按钮上的字
//   setup  摆法：{ moves（着法，五子棋、围棋是格子号，象棋是 from | to << 7）, opts（照 __boardGamesSetup 的 opts）}
//   pre    摆完替你先走的一步（可无）：「她将你」这种要她走的，先替你走一步、轮到她
//   next   摆好后该谁走："you" | "her"
//   move   建议走的那一步（next 是 you 是你的，her 是她的；终局场景没有）
//   reply  你走完 move 以后她接的那一手（可无；有的话「播一遍」、截图脚本替她马上走这一手）
//   end    终局场景：照 __boardGamesEnd 的参数结束这一局（youResigned / herResigned / agreed）
//   say    留在调试窗口里的一行字：{move} 换成这一步的记法（象棋「车九平五」、五子棋 K8、围棋 D9）
//   effect 走了以后该看到什么（单元测试照它核对）：five 连五、check 将军、capture 吃子 / 提子、flip 翻子、block 被拦、good 好棋、end 终局、
//          drop 平常的一手（落子、走子落定扬起的粒子）
//
// 加新场景：往 SCENES 里加一行（着法用下面的 at15 / xq / g9 写），跑 `npx vitest run test/debug-scenes.test.ts`：
// 它把每个场景按规则摆一遍，核对每一步合法、摆完轮到 next、move 合法而且真有 effect 说的那件事。

import { SIZE as GSIZE, coordName as gomokuName, fiveThrough, legal as gLegal, newGame as gNew, play as gPlay } from "./gomoku-rules.js";
import { Game as XqGame } from "./xiangqi-rules.js";
import { toChinese } from "./xiangqi-notation.js";
import { Game as GoGame, coordName as goName } from "./go-rules.js";

/** 五子棋坐标（H8 这种，和棋盘边上标的一样）→ 格子号。 */
export const at15 = (n) => (GSIZE - Number(n.slice(1))) * GSIZE + "ABCDEFGHIJKLMNO".indexOf(n[0]);
/** 象棋格子（a0 是红方左下角）→ 格子号。 */
export const xqSq = (t) => t.charCodeAt(0) - 97 + Number(t[1]) * 9;
/** 象棋着法（"h2e2"）→ from | to << 7。 */
export const xq = (t) => xqSq(t.slice(0, 2)) | (xqSq(t.slice(2, 4)) << 7);
const xqLine = (s) => s.split(" ").map(xq);
/** 围棋 9 路：第 x 列、第 y 行（左上 0, 0）→ 格子号。 */
export const g9 = (x, y) => y * 9 + x;

// 四种将军：从开局走到「下一步就将」（最后一步你走，红）
const CHECK = {
  che: ["d0e1 a6a5 e3e4 e6e5 e4e5 i6i5 e5d5 a5a4 b2b1 i5i4 a0a2 a9a8", "a2e2"],
  ma: ["g3g4 a6a5 h0g2 i6i5 g2f4 a5a4 f4d5 i5i4 d5f6 a9a8", "f6g8"],
  pao: ["a0a1 a6a5 b2b4 i6i5", "b4e4"],
  bing: ["e3e4 a6a5 e4e5 i6i5 e5e6 a5a4 e6e7 i5i4", "e7e8"],
};
const CHECK_NAME = { che: "车", ma: "马", pao: "炮", bing: "兵" };
const GO_LINE3 = [g9(0, 1), g9(0, 0), g9(1, 1), g9(1, 0), g9(2, 1), g9(2, 0)];
const XQ_QUIET = xqLine("h2e2 h7h3");
const GO_QUIET = [40, 41, 30, 50];
const G_QUIET = ["H8", "H9", "I8", "G9"].map(at15);

/** @type {import("./debug-scenes.js").Scene[]} */
export const SCENES = [
  // —— 五子棋 ——
  {
    name: "gomoku-five",
    game: "gomoku",
    group: "五子棋",
    label: "连五",
    setup: { moves: ["G8", "G9", "H8", "H9", "I8", "I10", "J8", "K7"].map(at15), opts: { you: "black" } },
    next: "you",
    move: at15("K8"),
    effect: "five",
    say: "你下 {move} 连五：关键一手、敲一下、大字「胜」。",
  },
  {
    name: "gomoku-lose",
    game: "gomoku",
    group: "五子棋",
    label: "她连五",
    setup: { moves: ["H8", "A1", "I8", "A2", "J8", "A3", "K8", "A5"].map(at15), opts: { you: "white" } },
    next: "her",
    move: at15("G8"),
    effect: "five",
    say: "点「她走」，她下 {move} 连五：大字「负」，棋盘往下一沉。",
  },
  {
    name: "gomoku-block",
    game: "gomoku",
    group: "五子棋",
    label: "大错被拦",
    // 指导局：她 F7 F8 F9 活三（在左边，小笺出在右边不挡），你下 H6（自己成三、不挡她）
    setup: { moves: ["H8", "F8", "H7", "F7", "I6", "F9"].map(at15), opts: { you: "black", mode: "guide" } },
    next: "you",
    move: at15("H6"),
    effect: "block",
    say: "指导局。你下 {move}（不挡她的活三），她拦你：「确定吗？」",
  },
  {
    name: "gomoku-good",
    game: "gomoku",
    group: "五子棋",
    label: "好棋",
    setup: { moves: ["H8", "G8", "H7", "G7", "H6", "G6"].map(at15), opts: { you: "black", mode: "guide" } },
    next: "you",
    move: at15("H5"),
    effect: "good",
    say: "指导局。你下 {move} 成活四：好棋。",
  },
  {
    name: "gomoku-drop",
    game: "gomoku",
    group: "五子棋",
    label: "落子",
    setup: { moves: G_QUIET, opts: { you: "black" } },
    next: "you",
    move: at15("J9"),
    effect: "drop",
    say: "你下 {move}：平常的一手。",
  },
  {
    name: "gomoku-resign",
    game: "gomoku",
    group: "五子棋",
    label: "认输",
    setup: { moves: G_QUIET, opts: { you: "black" } },
    next: "you",
    end: { youResigned: true },
    effect: "end",
    say: "播一遍时你认输：大字「负」。",
  },
  // —— 象棋 ——
  ...Object.entries(CHECK).map(([k, [line, last]]) => /** @type {import("./debug-scenes.js").Scene} */ ({
    name: `xq-check-${k}`,
    game: "xiangqi",
    group: "象棋",
    label: `${CHECK_NAME[k]}将`,
    setup: { moves: xqLine(line), opts: { game: "xiangqi" } },
    next: "you",
    move: xq(last),
    effect: "check",
    say: `你走 {move} 看${CHECK_NAME[k]}将军。`,
  })),
  {
    // 将军时她出将（修「两个将」那一处，test/screens/shoot-check.mjs）：她的士先让开，炮一将她就出将
    name: "xq-check-dodge",
    game: "xiangqi",
    group: "象棋",
    label: "她出将",
    setup: { moves: xqLine("a0a1 f9e8 i0i1 e8d7 b2b4 a6a5"), opts: { game: "xiangqi" } },
    next: "you",
    move: xq("b4e4"),
    reply: xq("e9f9"),
    effect: "check",
    say: "你走 {move} 将军，她出将。",
  },
  {
    name: "xq-her-check",
    game: "xiangqi",
    group: "象棋",
    label: "她将你",
    setup: { moves: xqLine("a0a1 b7b5"), opts: { game: "xiangqi" } },
    pre: xq("i0i1"),
    next: "her",
    move: xq("b5e5"),
    effect: "check",
    say: "点「她走」，她 {move} 将你。",
  },
  {
    name: "xq-capture",
    game: "xiangqi",
    group: "象棋",
    label: "吃子",
    setup: { moves: xqLine("h2e2 h7h3 i0i1 a6a5 i1h1 a5a4"), opts: { game: "xiangqi" } },
    next: "you",
    move: xq("h1h3"),
    effect: "capture",
    say: "你走 {move}，车吃炮：碎块、尘。",
  },
  {
    name: "xq-jieqi",
    game: "xiangqi",
    group: "象棋",
    label: "揭棋翻子",
    setup: { moves: [], opts: { game: "xiangqi", mode: "jieqi", seed: 7 } },
    next: "you",
    move: xq("h0g2"),
    effect: "flip",
    say: "揭棋。你把右边马位那颗暗子跳到马该去的地方（h0 → g2），走完翻开。",
  },
  {
    name: "xq-move",
    game: "xiangqi",
    group: "象棋",
    label: "走子",
    setup: { moves: XQ_QUIET, opts: { game: "xiangqi" } },
    next: "you",
    move: xq("b0c2"),
    effect: "drop",
    say: "你走 {move}：平常的一步。",
  },
  {
    name: "xq-win",
    game: "xiangqi",
    group: "象棋",
    label: "胜",
    setup: { moves: XQ_QUIET, opts: { game: "xiangqi" } },
    next: "you",
    end: { herResigned: true },
    effect: "end",
    say: "播一遍时她认输：大字「胜」。",
  },
  {
    name: "xq-lose",
    game: "xiangqi",
    group: "象棋",
    label: "认输",
    setup: { moves: XQ_QUIET, opts: { game: "xiangqi" } },
    next: "you",
    end: { youResigned: true },
    effect: "end",
    say: "播一遍时你认输：大字「负」。",
  },
  {
    name: "xq-draw",
    game: "xiangqi",
    group: "象棋",
    label: "和",
    setup: { moves: XQ_QUIET, opts: { game: "xiangqi" } },
    next: "you",
    end: { agreed: true },
    effect: "end",
    say: "播一遍时议和：大字「和」。",
  },
  // —— 围棋（9 路）——
  {
    name: "go-drop",
    game: "go",
    group: "围棋",
    label: "落子",
    setup: { moves: GO_QUIET, opts: { game: "go", size: 9 } },
    next: "you",
    move: g9(3, 5),
    effect: "drop",
    say: "你下 {move}：平常的一手。",
  },
  {
    name: "go-capture",
    game: "go",
    group: "围棋",
    label: "提子",
    setup: { moves: GO_LINE3, opts: { game: "go", size: 9 } },
    next: "you",
    move: g9(3, 0),
    effect: "capture",
    say: "你下 {move}，提她三子。",
  },
  {
    name: "go-win",
    game: "go",
    group: "围棋",
    label: "她认输",
    setup: { moves: GO_QUIET, opts: { game: "go", size: 9 } },
    next: "you",
    end: { herResigned: true },
    effect: "end",
    say: "播一遍时她认输：大字「胜」。",
  },
  {
    name: "go-lose",
    game: "go",
    group: "围棋",
    label: "认输",
    setup: { moves: GO_QUIET, opts: { game: "go", size: 9 } },
    next: "you",
    end: { youResigned: true },
    effect: "end",
    say: "播一遍时你认输：大字「负」。",
  },
];

/** 按名字找（没有回 null）。 */
export const sceneOf = (name) => SCENES.find((s) => s.name === name) ?? null;

/**
 * 「播一遍」那一块（调试窗口）：[按钮上的字, 场景名]，按看什么分排。
 * @type {[string, [string, string][]][]}
 */
export const REPLAYS = [
  ["将军", [["车", "xq-check-che"], ["马", "xq-check-ma"], ["炮", "xq-check-pao"], ["兵", "xq-check-bing"], ["她出将", "xq-check-dodge"], ["她将你", "xq-her-check"]]],
  ["吃子", [["车吃炮", "xq-capture"], ["提子", "go-capture"], ["翻子", "xq-jieqi"]]],
  ["终局", [["胜", "xq-win"], ["负", "gomoku-lose"], ["和", "xq-draw"], ["认输", "xq-lose"], ["连五", "gomoku-five"]]],
  ["指导", [["好棋", "gomoku-good"], ["被拦", "gomoku-block"]]],
];

/**
 * 照规则把场景摆一遍（摆法 + pre）：回轮到谁走、该走的那一步合不合法、走了以后有没有 effect 说的事。
 * 单元测试、调试窗口那一行字都用它（页面上不靠它摆，页面走 __boardGamesSetup）。
 * @param {import("./debug-scenes.js").Scene} s
 */
export function replay(s) {
  const { moves, opts = {} } = s.setup;
  if (s.game === "gomoku") {
    const g = gNew();
    const ok = moves.every((c) => gPlay(g, c % GSIZE, Math.floor(c / GSIZE)));
    // 页面：摆完你执什么（opts.you），没给就是轮到的那一方
    const you = opts.you ? (opts.you === "black" ? 1 : 2) : g.turn;
    const toMove = g.over ? null : g.turn;
    const out = { ok, over: g.over, next: toMove === null ? null : toMove === you ? "you" : "her", text: s.move === undefined ? "" : gomokuName(s.move), legal: false, did: /** @type {string[]} */ ([]) };
    if (s.move !== undefined && toMove !== null) {
      const x = s.move % GSIZE;
      const y = Math.floor(s.move / GSIZE);
      out.legal = gLegal(g, x, y);
      if (out.legal) {
        gPlay(g, x, y);
        if (fiveThrough(g.cells, x, y, toMove)) out.did.push("five");
      }
    }
    return out;
  }
  if (s.game === "xiangqi") {
    const g = new XqGame();
    let ok = moves.every((m) => g.play(m) !== false);
    // 页面：摆完轮到的一方是你（xiangqi-play.js 的 setup），pre 替你走一步以后轮到她
    const you = g.turn;
    if (s.pre !== undefined) ok = ok && g.play(s.pre) !== false;
    const out = { ok, over: g.over, next: g.turn === you ? "you" : "her", text: "", legal: false, did: /** @type {string[]} */ ([]) };
    if (s.move !== undefined && s.next === "you" && s.reply !== undefined) {
      // 她接的那一手：走完不再被将
      const h = new XqGame();
      for (const m of [...moves, s.move]) h.play(m);
      if (h.play(s.reply) && !h.pos.inCheck(/** @type {import("./xiangqi-rules.js").Color} */ (h.pos.side ^ 1))) out.did.push("reply");
    }
    if (s.move !== undefined) {
      out.legal = g.legalMoves().includes(s.move);
      out.text = toChinese(g.pos.cells, s.move);
      if (out.legal) {
        const before = g.pos.cells[s.move >> 7];
        g.play(s.move);
        if (g.pos.inCheck()) out.did.push("check");
        if (before) out.did.push("capture");
        // 揭棋：马位的暗子走出去就翻开（这里按明子摆，走的是开局一个子；页面上它是暗子）
        if (opts.mode === "jieqi" && moves.length === 0) out.did.push("flip");
      }
    }
    return out;
  }
  const size = /** @type {number} */ (opts.size ?? 9);
  const g = new GoGame({ size });
  const ok = moves.every((c) => g.play(c) !== false);
  const you = g.turn;
  const out = { ok, over: g.over, next: g.turn === you ? "you" : "her", text: s.move === undefined ? "" : goName(s.move, size), legal: false, did: /** @type {string[]} */ ([]) };
  if (s.move !== undefined) {
    out.legal = g.legal(s.move);
    if (out.legal) {
      g.play(s.move);
      if (g.moves[g.moves.length - 1].captured.length) out.did.push("capture");
    }
  }
  return out;
}

/** 调试窗口里留的那一行字（{move} 换成记法）。 */
export const sayOf = (s) => s.say.replace("{move}", replay(s).text);

/**
 * 在页面上摆一个场景（main.js 的 __boardGamesScene 叫）：api 是页面那几个钩子。摆完她不接着想。
 * act 为真时接着走 move（或结束这一局）：调试窗口「播一遍」、截图脚本录动作用。
 * @param {import("./debug-scenes.js").Scene} s
 * @param {import("./debug-scenes.js").SceneApi} api
 */
export function setScene(s, api) {
  // 没写 mode 的都按对弈摆（不然跟着上一个场景留下的「指导」「揭棋」）
  api.setup(s.setup.moves, { mode: "play", game: s.game, ...(s.setup.opts ?? {}) });
  api.hush();
  if (s.pre !== undefined) {
    api.xqTry(s.pre & 127, s.pre >> 7);
    api.hush();
  }
  // 不在这里把效果跳到最后：调试窗口点按钮时页面本来就先跳（bindFinish），截图脚本、测试自己等、自己跳（和以前摆局面一样）
}

/** 走场景的那一步（或者结束这一局）。她走的那一步不想、马上落（think: 0）。 @param {import("./debug-scenes.js").Scene} s @param {import("./debug-scenes.js").SceneApi} api */
export function actScene(s, api) {
  if (s.end) return void api.end(s.end);
  if (s.move === undefined) return;
  if (s.next === "her") {
    // 不另叫 hush：她这一手要等效果层放她落（herLands），叫了就落不下来；hush: true 是落完停分析
    api.her(s.move, { think: 0, hush: true });
    return;
  }
  if (s.game === "xiangqi") api.xqTry(s.move & 127, s.move >> 7);
  else if (s.game === "go") api.goTry(s.move);
  else api.tryCell(s.move);
  // 她先别接着下（效果看得干净）。指导局的「被拦」「好棋」要等页面把这一手算完才知道，这时不能叫停：叫的人等到小笺、效果出来再 hush
  if (s.effect !== "block" && s.effect !== "good") api.hush();
  // 她接的那一手：马上落（效果层放她落时才落到盘上）
  if (s.reply !== undefined) api.her(s.reply, { think: 0, hush: true });
}
