// 对主线「让她用模型说话」那几样的调用都在这一个文件里（docs/minigames-ai.md §2，接口 1.25：cirra.games.talk、talkLeft、
// talkLevel / setTalkLevel、setContext、onChat、onOpenRecord，round 的 recordId，pet.react 回 PluginSaid）。别的文件只用这里的 TalkHost。
// 主线 talk 抛错（这一局还没开始、聊天接口没接上）时：说 fallback 那句台词、回 { status: "fallback", reason: "error" }，不让一手棋卡住。
// 主线没有这几样（比 1.25 旧的 Cirra，开发时混用）：同样退回台词，话多话少存在插件自己这边，局面不交给主线。

import type {
  CirraHost,
  PluginGameChat,
  PluginGameContext,
  PluginReaction,
  PluginReactionLine,
  PluginSaid,
  PluginTalkHandle,
  PluginTalkLeft,
  PluginTalkLevel,
  PluginTalkRequest,
  PluginTalkResult,
} from "cirra-plugins-kit/api";
import { PLUGIN_TALK_LEVELS } from "cirra-plugins-kit/api";
import { momentFor } from "./finale.js";

export type { PluginGameChat, PluginGameContext, PluginSaid, PluginTalkHandle, PluginTalkKind, PluginTalkLeft, PluginTalkLevel, PluginTalkRequest, PluginTalkResult } from "cirra-plugins-kit/api";

/** 插件里用的就是这些。 */
export interface TalkHost {
  /** 主线有 games.talk（接口 1.25 以后；开发时混着旧的 Cirra 才会没有）。 */
  readonly available: boolean;
  talk(request: PluginTalkRequest): PluginTalkHandle;
  left(): PluginTalkLeft;
  level(): PluginTalkLevel;
  setLevel(level: PluginTalkLevel): void;
  setContext(ctx: PluginGameContext | null): void;
  onChat(fn: (e: PluginGameChat) => void): () => void;
  onOpenRecord(fn: (recordId: string) => void): () => void;
  /** 她的一下反应，回她实际说了什么（比 1.25 旧的主线不回：当作说了 say）。 */
  react(reaction: PluginReaction): PluginSaid;
  round(result: { summary: string; recordId?: string }): void;
}

export const isTalkLevel = (v: unknown): v is PluginTalkLevel => typeof v === "string" && (PLUGIN_TALK_LEVELS as readonly string[]).includes(v);

let seq = 0;

/** 一句不叫模型、直接退回台词的 talk（主线抛错、没有 talk 时）。 */
function localTalk(request: PluginTalkRequest, reason: "error" | "noProvider", react: (r: PluginReaction) => PluginSaid, say?: (line: PluginReactionLine) => string | undefined): PluginTalkHandle {
  let text: string | undefined;
  const fb = request.fallback;
  if (fb) {
    const said = "kind" in fb ? react({ line: fb, say: say?.(fb), emotion: request.emotion }) : react({ say: fb.say, emotion: request.emotion });
    text = said.said ?? undefined;
  }
  const result: PluginTalkResult = { status: "fallback", reason, ...(text ? { text } : {}) };
  return { id: `local-${++seq}`, done: Promise.resolve(result), cancel() {} };
}

/**
 * opts.level / setLevel：主线没有话多话少时，插件自己存（设置文件里）。
 * opts.say：一种台词默认的那句（主线挑不出来时 pet.react 用 say）。opts.warn：主线抛错时记一行。
 */
export function talkHost(
  cirra: CirraHost,
  opts: {
    level?: () => PluginTalkLevel;
    setLevel?: (l: PluginTalkLevel) => void;
    say?: (line: PluginReactionLine) => string | undefined;
    warn?: (what: string, e: unknown) => void;
  } = {},
): TalkHost {
  const games = cirra.games as Partial<CirraHost["games"]>;
  const available = typeof games.talk === "function";
  const warn = opts.warn ?? (() => {});

  const react = (reaction0: PluginReaction): PluginSaid => {
    // 一局下完的五个时刻（cheer、pout、relieved、stunned、applaud）主线 1.32 起才认：旧主线换成 greet / dizzy / annoyed（finale.ts）
    const reaction = reaction0.moment ? { ...reaction0, moment: momentFor(reaction0.moment, cirra.api) } : reaction0;
    const back = (cirra.pet.react as (r: PluginReaction) => unknown)(reaction);
    if (back && typeof back === "object" && "said" in back) return back as PluginSaid;
    // 比 1.25 旧的主线不回她说了哪句：当作说了 say（你改过台词时小窗里写的可能和气泡不一样）
    return reaction.say ? { said: reaction.say, via: reaction.line ? "line" : "say", shown: true, spoken: false } : { said: null, why: "noLine" };
  };

  if (available) {
    const g = cirra.games;
    return {
      available,
      talk(r) {
        try {
          return g.talk(r);
        } catch (e) {
          warn("叫她说话没叫成，说台词", e);
          return localTalk(r, "error", react, opts.say);
        }
      },
      left: () => g.talkLeft(),
      level: () => g.talkLevel(),
      setLevel: (l) => g.setTalkLevel(l),
      setContext(c) {
        try {
          g.setContext(c);
        } catch (e) {
          warn("局面没交给主线", e);
        }
      },
      onChat: (fn) => g.onChat(fn),
      onOpenRecord: (fn) => g.onOpenRecord(fn),
      react,
      round: (r) => g.round(r),
    };
  }

  const level = () => opts.level?.() ?? "normal";
  return {
    available,
    talk: (r) => localTalk(r, "noProvider", react, opts.say),
    left: () => ({ round: 0, day: 0, dayMax: 0, low: false, ready: false, level: level() }),
    level,
    setLevel: (l) => opts.setLevel?.(l),
    setContext() {},
    onChat: () => () => {},
    onOpenRecord: () => () => {},
    react,
    round: (r) => cirra.games.round({ summary: r.summary }),
  };
}
