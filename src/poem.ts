// 她偶尔引一句古诗（docs/board-games/gufeng-refs.md §9.3）：诗句表、挑句、去重在 web/poems.js；这里拼开局那一句的候选。
// 平时对弈：开局时眼前有景（下雨、下雪、起雾，或者黄昏、夜里；web/poems.js 的 sceneOf）、有贴得上的句子，才偶尔（POEM_CHANCE）
// 给模型一句候选，她自己定说不说；叫不了模型时这一句就是开局那句台词后面的兜底（台词「poem」）。
// 一局最多一句（只在开局给），一天最多 POEM_DAY_MAX 回，同一句一阵子不重复（POEM_RECENT）；都只记在内存里。
// 不是每次都引：白天无缘无故引一句会很突兀，所以晴天、阴天的白天不给，句子要贴得上眼前。
// 游历：每层的地名从同一份诗句里摘（web/poems.js 的 placeNames），这一层的那句写进 runFacts（src/journey.ts）。

import type { PluginReactionLine } from "cirra-plugins-kit/api";
import { POEM_CHANCE, POEM_DAY_MAX, POEM_STYLE, nowWords, pickPoem, poemFact, poemsFor, quoted, rememberPoem, seasonOfMonth, timeOfHour, type Poem } from "../web/poems.js";

export interface PoemOpening {
  poem: Poem;
  /** 给模型的事实那一句。 */
  state: string;
  /** 给模型的口气。 */
  style: string;
  /** 叫不了模型时说的那句（台词「poem」）。 */
  fallback: PluginReactionLine;
}

/** 引过的记录：最近引过的 id；day 那一天（本机日期）引了几回。 */
export interface PoemLog {
  recent: string[];
  day: string;
  n: number;
}

export const emptyPoemLog = (): PoemLog => ({ recent: [], day: "", n: 0 });

/** 本机日期（YYYY-M-D），算一天几回用。 */
export const dayKey = (at: number) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

/**
 * 这一局开局给不给一句、给哪句（纯函数）。at：现在（毫秒，本机时区算钟点、月份）；sky：窗外的天（不知道 null）；
 * lat：城市的纬度（没设 null，当北半球）；log：引过的记录。今天引够了、没有景、没抽中、没有贴得上又没引过的回 null。
 */
export function poemOpening(c: { at: number; sky: string | null; lat: number | null; log: PoemLog; rng: () => number; chance?: number }): PoemOpening | null {
  if (c.log.day === dayKey(c.at) && c.log.n >= POEM_DAY_MAX) return null;
  const d = new Date(c.at);
  const time = timeOfHour(d.getHours());
  const season = seasonOfMonth(d.getMonth() + 1, c.lat ?? 35);
  const list = poemsFor({ sky: c.sky, time, season });
  if (!list.length) return null;
  if (c.rng() >= (c.chance ?? POEM_CHANCE)) return null;
  const poem = pickPoem(list, c.log.recent, c.rng);
  if (!poem) return null;
  return { poem, state: poemFact(poem, nowWords(c.sky, time)), style: POEM_STYLE, fallback: { kind: "poem", values: { poem: poem.text } } };
}

/** 她说完了：真引了（模型的话里有这句的一半，或者说的就是兜底那句）才记（最近的 + 今天的回数），回新的一份；没引回原来的。 */
export function afterPoem(log: PoemLog, poem: Poem, text: string | null, at: number): PoemLog {
  if (!quoted(text, poem)) return { ...log, recent: [...log.recent] };
  const day = dayKey(at);
  return { recent: rememberPoem(log.recent, poem.id), day, n: log.day === day ? log.n + 1 : 1 };
}
