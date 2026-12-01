// 她每一句的「这一刻」和「怎么说」：关键时刻给模型的 event、style（momentText），你问她时拼的那段话（askText）。

import type { BoardGame } from "./bond.js";
import { GAMES } from "./consts.js";
import type { Moment } from "./moments.js";
import type { Ply } from "./plies.js";

import type { PluginTalkKind } from "./talk-host.js";
import {
  LABEL_TEXT,
  LEVEL_NAME,
  coord,
  grade,
  leaning,
  missedReason,
  moveLine,
  type GameView,
  ADAPT_STYLE,
  LETTING,
  adaptLine,
  helpText,
} from "./talk-text.js";

import type { AskPreset } from "./consts.js";

// ── 每一句的「这一刻」和「怎么说」──────

/** 关键时刻的 event 和 style（§3.1、§3.3）。 */
export function momentText(m: Moment, view: GameView, ply: Ply): { event: string; style: string } {
  const reply = view.plies[ply.turn];
  const replyText =
    reply && reply.by === "her" ? `她下一手 ${coord(reply.cell)} ${LABEL_TEXT[reply.label]}${reply.score <= -100 || reply.note === "win" ? "必胜" : ""}` : "";
  switch (m.id) {
    case "you-blunder": {
      const why = missedReason(ply);
      const best = ply.best[0];
      const head = `局势突变——主人第 ${ply.turn} 手 ${coord(ply.cell)} 大错（差 ${ply.diff ?? 0} 分${why ? `，${why}` : ""}）`;
      return {
        event: `${head}${replyText ? `，${replyText}` : best ? `，该下 ${coord(best.cell)}` : ""}。`,
        // 对弈里不讲为什么；指点局点出是什么错
        style: `一两句。可以得意，也可以心疼他；${why && view.mode === "guide" ? `点出是${why}，` : ""}别报一串坐标（最多提一个）。`,
      };
    }
    case "her-losing":
      return {
        event: ply.score >= 100 ? "她快输了：算法看出主人必胜。" : `她快输了：局势对主人很有利（${ply.score > 0 ? "+" : ""}${ply.score}）。`,
        style: "一两句，有点慌、不服气；别报坐标。",
      };
    case "her-winning":
      return {
        event: ply.score <= -100 || ply.note === "win" ? "她快赢了：算法已经找到必胜的下法。" : `她快赢了：局势对她很有利（−${-ply.score}）。`,
        style: "一两句，得意一下，别说太满；最多提一个坐标。",
      };
    case "you-good":
      return {
        event: `主人第 ${ply.turn} 手 ${coord(ply.cell)} 是好棋：${LABEL_TEXT[ply.label]}（局势 ${ply.before} → ${ply.score}）。`,
        style:
          view.mode === "guide"
            ? "一句，是他自己找到的（没用提示），可以夸，口气像老师看到学生开窍了；最多提一个坐标。"
            : "一句，夸他，或者假装不在意；最多提一个坐标。",
      };
    case "you-followed":
      return {
        event: `主人第 ${ply.turn} 手 ${coord(ply.cell)} ${LABEL_TEXT[ply.label]}：${helpText(view.help, ply.turn) || "这是指点局，主人用了提示"}，下对了（局势 ${ply.before} → ${ply.score}）。`,
        style: "一句，老师的口气（挡得对、就是这里），别惊讶、别夸张；最多提一个坐标。",
      };
    case "swing": {
      const prev = view.plies[ply.turn - 3];
      return {
        event: `这一个来回局势变了：${prev?.score ?? 0} → ${ply.score}，${leaning(ply.score)}。`,
        style: view.mode === "guide" ? "一句，说说局势变了；别报坐标。" : "一句短反应（紧张或者得意），别解释；别报坐标。",
      };
    }
  }
}

/** 你问的：event、style、问得到问不到模型时的那一句（算法拼的，ask-plain / hint-plain 台词的 {why}）。 */
export { LETTING };

export function askText(
  preset: AskPreset | undefined,
  text: string,
  view: GameView,
  opts: { hypo?: Ply } = {},
): { kind: PluginTalkKind; question: string; event: string; style: string; plain: string; recommend: boolean; maxChars: number } {
  const last = [...view.plies].reverse().find((p) => p);
  const lastYou = [...view.plies].reverse().find((p) => p?.by === "you");
  const strict = view.mode === "play" && view.level !== "easy";
  const wantsWhere = /下哪|走哪|该下|怎么下|提示|下在哪/.test(text);
  if (preset === "hint") {
    const next = last?.next ?? [];
    const top = next[0];
    return {
      kind: "hint",
      question: text || "提示",
      event: top
        ? `主人要提示：推荐 ${next.map((s) => `${coord(s.cell)}（${LABEL_TEXT[s.label]}）`).join("、")}。棋盘上已经标出来了。`
        : "主人要提示，算法还没算完这一手。",
      style: "说为什么，提一个坐标就够。",
      plain: top ? `${coord(top.cell)} 这里能${LABEL_TEXT[top.label].replace(/^挡/, "挡住")}` : "我还在看……",
      recommend: true,
      maxChars: 80,
    };
  }
  if (preset === "why" && opts.hypo) {
    const h = opts.hypo;
    const best = h.best.slice(0, 2).map((s) => coord(s.cell));
    return {
      kind: "asked",
      question: text || "为什么这步不好",
      event: `主人想下第 ${h.turn} 手 ${coord(h.cell)}，还没落子：${moveLine(h)}${best.length ? `；该下 ${best.join(" 或 ")}（棋盘上标了 1、2）` : ""}。`,
      style: "说为什么这步不好、该下哪，最多两个坐标。",
      plain: `差 ${h.diff ?? 0} 分，${missedReason(h) || "不太好"}`,
      recommend: true,
      maxChars: 100,
    };
  }
  if (!preset && view.mode === "play" && LETTING.test(text)) {
    // 「你是不是让我了」：照实答（§4.4）。跟着你：按主人最近的水平下的，没有故意让；让着你那一档确实在让
    const fact =
      view.level === "adaptive"
        ? (adaptLine(view) ?? "")
        : view.level === "easy"
          ? "这盘是主人选的「手下留情」：她确实让着主人下。"
          : `这盘是主人选的「${LEVEL_NAME[view.level]}」：她没有让。`;
    return {
      kind: "asked",
      question: text,
      event: `主人问她是不是让着他。照实说：${fact}`,
      style: `一两句，照实说，口气是你自己的（比如「……我要是让你，你看得出来。」）。${view.level === "adaptive" ? ADAPT_STYLE : "别报数。"}`,
      plain: view.level === "easy" ? "嗯，这盘是让着你的" : "没让，我认真下的",
      recommend: !strict,
      maxChars: 60,
    };
  }
  if (preset === "this-move" || /这步|这手/.test(text)) {
    if (!lastYou)
      return {
        kind: "asked",
        question: text || "这步怎么样",
        event: "主人还没下子。",
        style: "一两句，口语。",
        plain: "你还没下呢",
        recommend: !strict,
        maxChars: 60,
      };
    const g = grade(lastYou.diff ?? 0);
    return {
      kind: "asked",
      question: text || "这步怎么样",
      event: `主人问他第 ${lastYou.turn} 手 ${coord(lastYou.cell)} 怎么样。${moveLine(lastYou)}。`,
      style: g === "好" ? "一两句，说好在哪；最多提一个坐标。" : "一两句，照分析说问题在哪；最多提一个坐标。",
      plain: `差 ${lastYou.diff ?? 0} 分，${g === "大错" ? "问题挺大" : g === "缓手" ? "有点缓" : "问题不大"}`,
      recommend: !strict,
      maxChars: 60,
    };
  }
  if (preset === "losing" || /输|赢|局势/.test(text)) {
    const s = last?.score ?? 0;
    return {
      kind: "asked",
      question: text || "我是不是要输了",
      event: `主人问局势：${leaning(s)}（${s > 0 ? "+" : s < 0 ? "−" : ""}${Math.abs(s)}）。`,
      style: "一两句，照局势说，别说分析里没有的胜负。",
      plain: leaning(s).replace(/^局势/, ""),
      recommend: !strict,
      maxChars: 60,
    };
  }
  if (wantsWhere && strict) {
    return {
      kind: "asked",
      question: text,
      event: "主人在对弈里问下哪：对弈里不给提示，算法也不给推荐点。",
      style: "对弈里不给提示，逗他一句；别说任何坐标。",
      plain: "对弈可不给提示哦",
      recommend: false,
      maxChars: 50,
    };
  }
  return {
    kind: "asked",
    question: text,
    event: last ? `主人在下棋时说的话。现在：${leaning(last.score)}。` : "主人在下棋时说的话。",
    style: "一两句，口语；照【游戏给的】回答，不知道的别编。",
    plain: last ? leaning(last.score).replace(/^局势/, "") : "我在想",
    recommend: !strict,
    maxChars: 80,
  };
}

/** 出师那一局终局那句（§3.9）：她说「可以不用我看着了」，提议下次试试对弈。 */
export function graduateTalk(game: BoardGame): { event: string; style: string } {
  return {
    event: `这是主人连着第三盘${GAMES[game]}指点局一次没让她拦过、没下大错：可以出师了。`,
    style: `一两句：先接着刚才那句说完这局，再说一句「……可以不用我看着了」这个意思，提议他下次试试对弈${game === "go" ? "" : "（棋逢对手）"}；别夸张。`,
  };
}

/**
 * 指点局她怎么下（给模型的事实，三种棋查过：不是「让着主人」）：有水平分时她落子用比主人高 2 级的那一级（src/level.ts 的 guideRung），
 * 没有时五子棋用「认真」那档的分析在差不多好的几手里挑、象棋用「手下留情」那档；都不抢着赢（主人连着两步大错除外）。
 */
export const GUIDE_HOW = {
  gomoku: (rung: boolean) =>
    `${rung ? "她照主人的水平下得强一点" : "她用「认真」那档的分析，在差不多好的几手里挑着下"}，不抢着赢；主人要下坏棋时她会拦一下。`,
  xiangqi: (rung: boolean) => `${rung ? "她照主人的水平下得强一点" : "她用「手下留情」那档下"}，不抢着将死主人；主人要走坏棋时她会拦一下。`,
};
