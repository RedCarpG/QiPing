// 给模型的文字（docs/minigames-ai.md §3.1）：文字棋盘、走子、算法的分析、棋风笔记；桌宠输入框用的一行、全文（§2.6）。
// 纯函数：只拼字，判断都是页面的算法算好的（plies.ts）。模型只照这些说，不许说这里没有的判断。

import { HELP_TEXT, type HelpKind, type Label, type Ply, type Suggestion, type Threat } from "./plies.js";
import { LONG } from "./style-parts.js";

export type Mode = "play" | "guide";
/** 五子棋多一档「跟着你」（docs/adaptive-level.md §4；象棋、围棋 9 路后来也接上了）。 */
export type Level = "easy" | "normal" | "hard" | "adaptive";
export const LEVEL_NAME: Record<Level, string> = { easy: "陪你玩", normal: "认真下", hard: "不留手", adaptive: "棋逢对手" };
export const MODE_NAME: Record<Mode, string> = { play: "对弈", guide: "指点" };

/** 这一局现在的样子（插件攒的）。 */
export interface GameView {
  mode: Mode;
  level: Level;
  /** 主人执什么。 */
  you: "black" | "white";
  /** 下过的格子，按先后（黑先）。 */
  moves: number[];
  /** 第 k 手的分析在 plies[k - 1]（还没算完是 undefined）。 */
  plies: (Ply | undefined)[];
  /** 「跟着你」：这局是不是试探局（§4.7）、试探局里她是不是已经往上换过了。 */
  adapt?: { probe: boolean; raised?: boolean };
  /** 指导：第 k 手下之前你用了哪些帮助（help[k - 1]；docs/board-games/coaching.md §3.9）。 */
  help?: string[][];
}

/** 指导局里你这一手用了哪些帮助（一句话；没用回 ""）。象棋的在 xiangqi-talk-text.ts（写「步」）。 */
export function helpText(help: string[][] | undefined, k: number): string {
  const list = (help?.[k - 1] ?? []).map((h) => GOMOKU_HELP[h as HelpKind]).filter(Boolean);
  return list.length ? `这是指点局，主人第 ${k} 手用了提示：${list.join("、")}` : "";
}
/** 五子棋的威胁点一直画着：只有下在画着的点上才算「看了威胁」（§12 第 3 条）。 */
const GOMOKU_HELP: Record<HelpKind, string> = { ...HELP_TEXT, threats: "下在她画出来的威胁点上" };

/**
 * 「跟着你」给模型的那一行（§4.4）：不带数、不说难度 / 档 / 让你；没有故意让。试探局照实说她在看主人怎么下（§4.7）。
 */
export function adaptLine(view: Pick<GameView, "mode" | "level" | "adapt">): string | null {
  if (view.mode !== "play" || view.level !== "adaptive") return null;
  if (view.adapt?.probe)
    return view.adapt.raised
      ? "这是她头几盘和主人下：开头下得松，是在看主人怎么下；刚才看出来了，现在按主人的样子认真下，没有故意让。"
      : "这是她头几盘和主人下：先看看主人怎么下，开头下得松一点，看清了会按主人的样子下；没有故意让。";
  return "这盘她按主人最近的水平下（棋逢对手），一局里不变，没有故意让。";
}

/** 「你是不是让我了」这类问法（五子棋、象棋都照实答，§4.4）。 */
export const LETTING = /让着?我|放水|手下留情|放我一马|故意输/;

/** 「跟着你」时加在 style 后面的（§4.4）。 */
export const ADAPT_STYLE = "别说「难度」「档」「让你」这类词，别报任何数。";

/**
 * 「你是不是让我了」的事实、口气、叫不了模型时那句：按难度分三种，照实说（三种棋一样）。
 * 手下留情确实在让；棋逢对手照主人最近的水平下、没有故意放水；认真、全力以赴没让。口气里不放示例句（模型会照抄）。
 */
export function lettingTalk(level: Level, adapt: string | null): { event: string; style: string; plain: string } {
  if (level === "easy")
    return {
      event: "主人问她是不是让着他。照实说：这盘是主人选的「陪你玩」：她确实让着主人下。",
      style: "一两句。大方承认这盘是让着主人下的，嘴硬一下就过。别报数。",
      plain: "让了。这盘本来就是让着你的",
    };
  if (level === "adaptive")
    return {
      event: `主人问她是不是让着他。照实说：${adapt ?? "这盘她按主人最近的水平下，没有故意让。"}`,
      style: `一两句。直说没有故意放水，是照主人最近的下法在下。${ADAPT_STYLE}`,
      plain: "照你的水平下的，没放水",
    };
  return {
    event: `主人问她是不是让着他。照实说：这盘是主人选的「${LEVEL_NAME[level]}」：她没有让。`,
    style: "一两句。直说没有让，这盘是认真下的。别报数。",
    plain: "没让。我认真下的",
  };
}
/** 让子、让先的局开局她会提一嘴：谁让谁、让什么写在 event 里。 */
export const HANDICAP_STYLE = "这盘是让子局（谁让谁、让了什么前面写了）：可以顺口提一嘴，比如让了什么、谁先走，别讲规则。";
/** 揭棋的开局、终局：子是扣着洗过的，平时象棋的让子、开局谱都用不上。 */
export const JIEQI_STYLE = "这盘是揭棋：别提让子、开局谱（揭棋都没有）。";

/** 水平突变（docs/adaptive-level.md §6，L3）：五个阶段（初识 → 知己）的口气，给 style 用。 */
const SHIFT_TONE: Record<"up" | "down", string[]> = {
  up: [
    "你们刚认识，话少：淡淡地惊讶一下就好。",
    "有点熟了：可以直接问他是不是偷偷练了。",
    "是棋友了：嘴上不服，放句狠话说下盘不让了。",
    "老对手了：最不服，像下战书。",
    "是知己了：直接承认他变强了，不绕弯子。",
  ],
  down: [
    "你们刚认识：淡淡地关心一句。",
    "有点熟了：轻轻问一句是不是累了。",
    "是棋友了：劝他状态不对就别硬下。",
    "老对手了：说这盘不算，改天再来，你等他。",
    "是知己了：像亲近的人那样劝他歇会儿。",
  ],
};

export interface ShiftFacts {
  dir: "up" | "down";
  /** 「和手下留情差不多」这类（level.ts 的 tierWords）：飞跃用。 */
  before: string;
  after: string;
  /** 棋缘的阶段 0–4。 */
  stage: number;
  /** 手动选档的：这盘选的哪一档、提议换成哪一档（没有更高 / 更低的是 null）；「棋逢对手」是 null。 */
  manual: { level: Exclude<Level, "adaptive">; offer: Exclude<Level, "adaptive"> | null } | null;
  /** 下滑的由头（level.ts 的 slumpReasons）。 */
  reasons: string[];
  /** 这盘开局她已经说过「好久没下了」（bond-long-time）：别再说一遍。 */
  awaySaid?: boolean;
}

/**
 * 突变那一局 ending 的事实和口气（§6.2、§6.3）：不带水平分、不说难度 / 档；水平说成和她三档比。
 * 下滑不写和三档比的话（像在说他掉档了），只写由头。叫不了模型时说台词 adapt-up-<阶段>、adapt-down-<阶段>。
 */
export function shiftTalk(f: ShiftFacts): { event: string; style: string; fallback: string } {
  const stage = Math.max(0, Math.min(4, f.stage));
  if (f.dir === "up") {
    const view = f.before === f.after ? `她原来对主人的看法得改了：主人比以前强了一截（现在${f.after}）。` : `她原来觉得主人${f.before}，现在${f.after}。`;
    const next = !f.manual
      ? "下一盘起她会照这个下，这个不用说出来。"
      : f.manual.offer
        ? `主人这几盘自己选的「${LEVEL_NAME[f.manual.level]}」，她不替主人换；可以提一句要不要换成「${LEVEL_NAME[f.manual.offer]}」。`
        : `主人选的已经是「${LEVEL_NAME[f.manual.level]}」了。`;
    return {
      event: `（插件判断）主人最近这几盘下得明显比以前好：${view}${next}`,
      style: `${LONG}她惊讶、有点不服，然后认真起来，一两句；可以问他是不是偷偷练了。${SHIFT_TONE.up[stage]}别报分数，别说「升档」「难度」「档」「水平分」。`,
      fallback: `adapt-up-${stage}`,
    };
  }
  const reasons = f.awaySaid ? f.reasons.filter((r) => !r.includes("没下了")) : f.reasons;
  const next = f.manual?.offer ? `主人这几盘选的是「${LEVEL_NAME[f.manual.level]}」；可以轻轻提一句要不要先换成「${LEVEL_NAME[f.manual.offer]}」，别说成嫌他弱。` : "";
  return {
    event: `（插件判断）主人最近这几盘下得比平常差不少。${reasons.length ? `${reasons.join("；")}。` : ""}${next}`,
    style: `${LONG}温和，问一句是不是累了${reasons.length ? "（照上面的由头说，比如很晚了、连着下了很多盘）" : ""}，一两句。${SHIFT_TONE.down[stage]}${f.awaySaid ? "开局已经说过好久没下了，别再说一遍。" : ""}不要说他变差了、不要笑他、不要说你会让着他；别报分数，别说「难度」「档」「水平分」。`,
    fallback: `adapt-down-${stage}`,
  };
}

const COLS = "ABCDEFGHIJKLMNO";
/** 格子号 → 坐标：列 A–O（不跳 I），行从下往上 1–15，天元 H8。 */
export const coord = (i: number) => `${COLS[i % 15]}${15 - Math.floor(i / 15)}`;
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");
const sure = (n: number) => (n >= 100 ? "（主人必胜）" : n <= -100 ? "（她必胜）" : "");

export const LABEL_TEXT: Record<Label, string> = {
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
/** 最好的那一手是什么、你没下它就是「没……」。 */
const MISSED: Partial<Record<Label, string>> = {
  five: "没连五",
  "block-four": "没挡冲四",
  "block-three": "没挡活三",
  open4: "错过了成活四",
  "four-three": "错过了四三",
  "double-three": "错过了双活三",
};

/** 一手好不好：差 ≥ 35 大错、≥ 15 缓手、> 3 还行、≤ 3 好（和最好的差不多）。 */
export function grade(diff: number): "大错" | "缓手" | "还行" | "好" {
  return diff >= 35 ? "大错" : diff >= 15 ? "缓手" : diff > 3 ? "还行" : "好";
}

/** 这一手大错在哪（最好的一手的标签）；没有可说的回 ""。 */
export function missedReason(ply: Ply): string {
  const best = ply.best[0];
  if (best && best.cell !== ply.cell && MISSED[best.label]) return MISSED[best.label]!;
  if (ply.score <= -100 && ply.before > -100) return "下了以后她必胜";
  return "";
}

/** 局面的格子（0 空、1 黑、2 白），下到第 turn 手。 */
export function cellsAt(moves: number[], turn = moves.length): Int8Array {
  const cells = new Int8Array(225);
  moves.slice(0, turn).forEach((c, k) => (cells[c] = k % 2 === 0 ? 1 : 2));
  return cells;
}

/** 15 行的文字棋盘：X 黑、O 白、. 空；最后一手不在格子里标。 */
export function boardText(moves: number[], turn = moves.length): string {
  const cells = cellsAt(moves, turn);
  const rows = [`   ${[...COLS].join(" ")}`];
  for (let y = 0; y < 15; y++) {
    const row = [];
    for (let x = 0; x < 15; x++) row.push(".XO"[cells[y * 15 + x]]);
    rows.push(`${String(15 - y).padStart(2)} ${row.join(" ")}`);
  }
  return rows.join("\n");
}

export const movesText = (moves: number[], turn = moves.length) =>
  `走子：${
    moves
      .slice(0, turn)
      .map((c, k) => `${k + 1}.${coord(c)}`)
      .join(" ") || "（还没下）"
  }`;

/** 第 k 手（从 1 起）是谁下的。 */
const byOf = (view: GameView, k: number): "you" | "her" => ((k % 2 === 1) === (view.you === "black") ? "you" : "her");
const who = (by: "you" | "her") => (by === "you" ? "主人" : "她");

function stoneLine(stones: number[]) {
  return stones.map(coord).join("-");
}
const orList = (cells: number[]) => cells.map(coord).join(" 或 ");

/** 一条威胁：「G9-H9-I9 活三（两头空）；下 F9 或 J9 成活四，下 E9 或 K9 成冲四」。 */
export function threatText(t: Threat): string {
  const s = stoneLine(t.stones);
  switch (t.shape) {
    case "open4":
      return `${s} 活四；下 ${orList(t.five)} 都能连五`;
    case "four":
      return `${s} 冲四；下 ${orList(t.five)} 连五`;
    case "open3":
      return `${s} 活三（两头空）；下 ${orList(t.open4)} 成活四${t.four.length ? `，下 ${orList(t.four)} 成冲四` : ""}`;
    case "three":
      return `${s} 眠三；下 ${orList(t.four)} 成冲四`;
  }
}

function threatsLine(ply: Ply, whose: "you" | "her"): string {
  const list = ply.threats.filter((t) => t.who === whose);
  const head = whose === "her" ? "她的威胁：" : "主人的机会：";
  if (list.length) return head + list.map(threatText).join("。");
  if (whose === "you" && ply.threes.length) return `${head}没有能马上成四的；下 ${ply.threes.map(coord).join("、")} 能做成活三`;
  return `${head}没有能马上成四的`;
}

const suggestText = (list: Suggestion[]) => list.map((s, k) => `${k ? "其次 " : ""}${coord(s.cell)}（${LABEL_TEXT[s.label]}）`).join("，");

/** 「这一手」那一行。 */
export function moveLine(ply: Ply): string {
  if (ply.by === "her")
    return `这一手：她 ${coord(ply.cell)}，${LABEL_TEXT[ply.label]}${ply.note === "win" ? "（算法看出她必胜）" : ply.note === "lose" ? "（算法看出她必败）" : ""}`;
  const diff = ply.diff ?? 0;
  const best = ply.best[0];
  const g = grade(diff);
  if (!best || best.cell === ply.cell) return `这一手：${coord(ply.cell)}，${LABEL_TEXT[ply.label]}，就是最好的一手`;
  const reason = g === "大错" ? missedReason(ply) : "";
  return `这一手：${coord(ply.cell)}，比最好的一手（${coord(best.cell)}）差 ${diff} 分 → ${g}${reason ? `（${reason}）` : ""}`;
}

export interface StateOptions {
  /** 写到第几手（默认下到的最后一手）：讲某一步时用；后面已经下了的写成「她接下来」。 */
  at?: number;
  /** 带不带推荐点（对弈里你问「我下哪」时不带）。 */
  recommend?: boolean;
  /** 棋风笔记的几行（桌面输入框的全文不带）。 */
  notes?: string[];
  /** 一局完了：谁赢的。 */
  result?: "you" | "her" | "draw";
  resigned?: boolean;
}

/** 给 talk 的 state（最多 4000 字）：§3.1 那一段。 */
export function stateText(view: GameView, opts: StateOptions = {}): string {
  const at = Math.min(opts.at ?? view.moves.length, view.moves.length);
  const youX = view.you === "black";
  const modeName = view.mode === "guide" ? "指点（她教主人：不抢着赢，坏棋会拦）" : `对弈（${LEVEL_NAME[view.level]}）`;
  const adapt = adaptLine(view);
  const next = at === 0 ? (youX ? "主人先下" : "她先下") : byOf(view, at + 1) === "you" ? "轮到主人" : "轮到她";
  const where = opts.result
    ? `一共 ${at} 手，${opts.result === "draw" ? "和棋" : opts.result === "you" ? "主人赢了" : opts.resigned ? "主人认输，她赢了" : "她赢了"}`
    : at === 0
      ? `还没下，${next}`
      : `第 ${at} 手刚下完，${next}`;
  const lines = [
    `棋枰 · 五子棋 · ${modeName} · 主人执${youX ? "黑（X），她执白（O）" : "白（O），她执黑（X）"} · ${where}`,
    "",
    boardText(view.moves, at),
    "",
    movesText(view.moves, at),
  ];
  if (adapt) lines.splice(1, 0, adapt);
  if (at > 0) lines.push(`最后一手：${who(byOf(view, at))} ${coord(view.moves[at - 1])}`);
  const ply = at > 0 ? view.plies[at - 1] : undefined;
  if (at > 0 && !ply) lines.push("", "（这一手的分析还在算）");
  if (ply) {
    lines.push("");
    lines.push(`局势（正数对主人有利）：${ply.by === "her" ? "她" : ""}下第 ${at} 手前 ${signed(ply.before)}，下了以后 ${signed(ply.score)}${sure(ply.score)}`);
    lines.push(threatsLine(ply, "her"));
    lines.push(threatsLine(ply, "you"));
    lines.push(moveLine(ply));
    if (view.mode === "guide") {
      // 你最近一手（这一手是你的就是这一手）用没用帮助：靠帮助拿到的好处别当惊喜
      const k = ply.by === "you" ? at : at - 1;
      if (k > 0 && byOf(view, k) === "you") {
        const h = helpText(view.help, k);
        lines.push(h ? `${h}（靠这些拿到的好处是正常的，别当惊喜）` : `这是指点局，主人第 ${k} 手没用提示，是自己下的`);
      }
    }
    const rec = opts.recommend !== false;
    if (rec && ply.by === "you" && ply.best.length && ply.diff !== null && ply.diff > 3) lines.push(`推荐（下之前）：${suggestText(ply.best)}`);
    const reply = view.moves[at];
    const replyPly = view.plies[at];
    if (reply !== undefined && byOf(view, at + 1) === "her" && !opts.result) {
      const how = replyPly ? LABEL_TEXT[replyPly.label] : "";
      const win = replyPly && (replyPly.note === "win" || replyPly.score <= -100) ? "，她必胜" : "";
      lines.push(`她接下来：${coord(reply)}${how ? ` ${how}` : ""}（算法已经落子${win}）`);
    } else if (rec && !opts.result && ply.next.length && byOf(view, at + 1) === "you") {
      lines.push(`推荐（现在主人下）：${suggestText(ply.next)}`);
    }
  }
  if (opts.notes?.length) lines.push("", `棋风笔记（插件本机记的，最近 10 局）：${opts.notes.join("；")}。`);
  return lines.join("\n").slice(0, 4000);
}

/** 局势一句话（给一行的那个）。 */
export function leaning(score: number): string {
  if (score >= 100) return "局势对主人有利（主人必胜）";
  if (score <= -100) return "局势对她有利（她必胜）";
  if (score >= 60) return "局势对主人很有利";
  if (score >= 20) return "局势对主人有利";
  if (score > -20) return "局势差不多";
  if (score > -60) return "局势对她有利";
  return "局势对她很有利";
}

/** 叫不了模型时她直接说给主人听的局势（第一人称、不报分；leaning 是给模型看的）。 */
export function leaningSaid(score: number): string {
  if (score >= 100) return "你有必胜了";
  if (score <= -100) return "我有必胜了";
  if (score >= 60) return "你占大优";
  if (score >= 20) return "你占优";
  if (score > -20) return "差不多";
  if (score > -60) return "我占优";
  return "我占大优";
}

/** 叫不了模型时这一手怎么样（不报分）。 */
export const GRADE_SAID: Record<ReturnType<typeof grade>, string> = { 大错: "这手亏大了", 缓手: "有点缓", 还行: "还行，差一点", 好: "没什么问题" };

/** 「为什么？」马上说的那一句里，最好的那一手是什么（她的口气：「我」是她）。 */
const WHY_NOW: Partial<Record<Label, string>> = {
  five: "你这里能连五",
  "block-four": "我冲四了，不挡就输",
  "block-three": "我有活三，得先挡",
  open4: "你能成活四",
  "four-three": "你能做四三",
  "double-three": "你能做双活三",
};

/** 「为什么？」（指点里被拦下以后）：算法马上说的一句——要紧的威胁或机会、该下哪（棋盘上标的 1）。 */
export function whyNow(ply: Ply): string {
  const best = ply.best.find((s) => s.cell !== ply.cell);
  const lost = ply.score <= -100 && ply.before > -100;
  const head = (best && WHY_NOW[best.label]) ?? (lost ? "下这里我就赢定了" : GRADE_SAID[grade(ply.diff ?? 0)]);
  return best ? `${head}，下 ${coord(best.cell)}（标了 1）。` : `${head}。`;
}

/** 「提示」：算法马上说的一句——下哪、为什么，第二个推荐带一句。 */
export function hintNow(next: Ply["best"]): string {
  const [a, b] = next;
  if (!a) return "我还在看……";
  return `下 ${coord(a.cell)}，${LABEL_TEXT[a.label]}${b ? `；${coord(b.cell)} 也行` : ""}。`;
}

/** 叫不了模型时「为什么这手不好」：好坏 + 错过了什么（她换成「我」）。 */
export function whySaid(ply: Ply): string {
  const why = missedReason(ply).replace(/她/g, "我");
  return `${GRADE_SAID[grade(ply.diff ?? 0)]}${why ? `，${why}` : ""}`;
}

/** 桌宠输入框只带一行时（最多 80 字）。 */
export function contextLine(view: GameView): string {
  const at = view.moves.length;
  const mode = view.mode === "guide" ? "指点" : `对弈·${LEVEL_NAME[view.level]}`;
  const next = at === 0 ? (view.you === "black" ? "主人先下" : "她先下") : byOf(view, at + 1) === "you" ? "轮到主人" : "轮到她";
  const ply = view.plies[at - 1];
  return `在和主人下五子棋（${mode}），第 ${at} 手，${next}${ply ? `，${leaning(ply.score)}` : ""}`.slice(0, 80);
}

/** 桌宠输入框带全文时（最多 3000 字）：和 state 一样，不带棋风笔记。 */
export function contextFull(view: GameView): string {
  return stateText(view, { recommend: view.mode === "guide" || view.level === "easy" }).slice(0, 3000);
}
