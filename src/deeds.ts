// 报给她的事（接口 1.37 的 cirra.deeds，docs/board-games/deeds.md「报给她的事」）：
// 「什么事 → kind / 轻重 / 句子 / 去重用的 ref」都在下面这张表里，别散到下棋的逻辑里。句子由插件写死，模型不判断。
// 一局下完、破纪录已经走 games.round / games.record，不在这里重复报。
// 插件不再自己写长期记忆（去掉了「棋缘的大事写进她的长期记忆」）：出师、满百盘也改成在这里报，大的由主线写进长期记忆。
// 老 Cirra（没有 cirra.deeds）：不报，不出错。

import type { CirraHost, PluginDeedOutcome, PluginDeedWeight } from "cirra-plugins-kit/api";
import { GAME_NAME, LEVEL_TEXT, STAGES, type BondData, type BondLevel, type BoardGame } from "./bond.js";
import { GAME_TEXT, type PrimerGame } from "./primer-banks.js";

/** 没有 cirra.deeds 的老 Cirra 也能传进来。 */
export type DeedHost = { deeds?: CirraHost["deeds"]; log?: CirraHost["log"] };

export type DeedId = "stage" | "first-win" | "primer-done" | "graduate" | "games" | "album";

interface DeedArg {
  /** stage：阶段的序号（STAGES 的下标，从 1 起）。 */
  stage?: number;
  game?: BoardGame;
  level?: BondLevel;
  /** games：满了多少盘（MILESTONES 里的）。 */
  games?: number;
  /** album：那一页的 id、为什么收（album.ts 算法写的第一条；「你自己收的」不写）。 */
  page?: string;
  why?: string;
}

interface DeedSpec {
  kind: string;
  weight: PluginDeedWeight;
  ref: (a: DeedArg) => string;
  text: (a: DeedArg) => string;
}

export const DEEDS: Record<DeedId, DeedSpec> = {
  stage: { kind: "stage", weight: "big", ref: (a) => String(a.stage ?? 0), text: (a) => `和你下棋的棋缘到了「${STAGES[a.stage ?? 0]?.name ?? ""}」。` },
  "first-win": {
    kind: "first-win",
    weight: "medium",
    ref: (a) => `${a.game}:${a.level}`,
    text: (a) => `第一次在${GAME_NAME[a.game ?? "gomoku"]}里赢了她「${LEVEL_TEXT[a.level ?? "normal"]}」那一档。`,
  },
  "primer-done": {
    kind: "primer-done",
    weight: "medium",
    ref: (a) => a.game ?? "",
    text: (a) => `学完了${GAME_TEXT[(a.game ?? "go") as PrimerGame]}启蒙的全部课。`,
  },
  graduate: {
    kind: "graduate",
    weight: "big",
    ref: (a) => a.game ?? "",
    text: (a) => `下${GAME_NAME[a.game ?? "gomoku"]}出师了：连着三盘指点没让她拦过。`,
  },
  games: {
    kind: "games",
    weight: "medium",
    ref: (a) => String(a.games ?? 0),
    text: (a) => `和她下棋满 ${a.games ?? 0} 盘了（三种棋一起算）。`,
  },
  album: {
    kind: "album",
    weight: "small",
    ref: (a) => a.page ?? "",
    text: (a) => `把一盘${GAME_NAME[a.game ?? "gomoku"]}收进了棋谱本${a.why ? `（${a.why}）` : ""}。`,
  },
};

/** 收进棋谱本的一页：报一件小事。为什么收取第一条算法写的（「你自己收的」那条不算理由，不写）。 */
export function reportAlbum(cirra: DeedHost, page: { id: string; game: BoardGame; reasons: readonly { key: string; text: string }[] }): void {
  // 句子上限 80 字：理由（赌注、开局名可能长）截到 40 字
  const why = page.reasons.find((r) => r.key !== "you")?.text.slice(0, 40);
  reportDeed(cirra, "album", { page: page.id, game: page.game, ...(why ? { why } : {}) });
}

/** 报一件事。没有 cirra.deeds（老 Cirra）、没写权限、被主线拒了都不抛错：回 null。 */
export function reportDeed(cirra: DeedHost, id: DeedId, arg: DeedArg = {}): PluginDeedOutcome | null {
  if (!cirra.deeds || typeof cirra.deeds.report !== "function") return null;
  const spec = DEEDS[id];
  try {
    return cirra.deeds.report({ kind: spec.kind, weight: spec.weight, text: spec.text(arg), ref: spec.ref(arg) });
  } catch (err) {
    cirra.log?.warn("报不了事迹", err);
    return null;
  }
}

/** 第一次赢她：认真和全力以赴这两档才报（手下留情不报）。key 是棋缘记的 `win:<棋种>:<档>`。 */
export function reportFirstWins(cirra: DeedHost, firsts: readonly string[]): void {
  for (const key of firsts) {
    const m = /^win:(gomoku|go|xiangqi):(normal|hard)$/.exec(key);
    if (m) reportDeed(cirra, "first-win", { game: m[1] as BoardGame, level: m[2] as BondLevel });
  }
}

/** 一局交给棋缘以后：第一次赢她、出师、满 100 / 500 / 1000 盘（bond.ts 的 addGame 返回的 firsts、graduated）。 */
export function reportSettled(cirra: DeedHost, game: BoardGame, out: { firsts: readonly string[]; graduated?: boolean }): void {
  reportFirstWins(cirra, out.firsts);
  if (out.graduated) reportDeed(cirra, "graduate", { game });
  for (const key of out.firsts) {
    const m = /^games:(\d+)$/.exec(key);
    if (m) reportDeed(cirra, "games", { games: Number(m[1]) });
  }
}

/**
 * 棋缘到了新阶段：只报开着以后新到的（开始时已经到过的不补报）。返回一个检查函数，每次存棋缘以后叫一下。
 * 超量被丢的下次存的时候再报。
 */
export function stageWatcher(cirra: DeedHost, data: () => Pick<BondData, "stages">): () => void {
  const seen = new Set(data().stages.map((s) => s.stage));
  return () => {
    for (const s of data().stages) {
      if (seen.has(s.stage)) continue;
      const out = reportDeed(cirra, "stage", { stage: s.stage });
      if (out !== "over-limit") seen.add(s.stage);
    }
  };
}
