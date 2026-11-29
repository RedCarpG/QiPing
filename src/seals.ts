// 封盘（docs/board-games-ui.md §2、U2）：切到别的棋时留着的那一局，每种棋最多一盘。插件数据目录的 seals.json：
// 页面存的样子（snap：页面摆回来用，web/main.js 的 freezeOf、go-play / xiangqi-play 的 freeze）、对局记录 id、开局那一条（Cirra 重开以后插件照它重建这一局）。
// 关了窗、Cirra 重开都还在；一直留着，在那种棋上点「新局」（确认一次）才作废；一局真下完了删掉。

import { JsonFile, objectOf } from "./json-file.js";

export type SealGame = "gomoku" | "go" | "xiangqi";
export const SEAL_GAMES: SealGame[] = ["gomoku", "go", "xiangqi"];
/** 一份 snap 最多这么大（JSON 字数）：围棋 19 路几百手、她的话 40 条都放得下。 */
export const SNAP_MAX = 48 * 1024;

export interface SealEntry {
  /** 页面摆回来用的（页面自己的格式，插件只存不读）。 */
  snap: Record<string, unknown>;
  recordId: string | null;
  /** 这一局的开局那一条（页面发的 game-start，插件解析过的）：Cirra 重开以后照它重建。 */
  start: Record<string, unknown> | null;
  /** 封的时候。 */
  at: number;
}

interface SealsData {
  v: 1;
  games: Partial<Record<SealGame, SealEntry>>;
}

/** 页面给的 snap：对象、不太大；不然不要。 */
export function cleanSnap(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  try {
    return JSON.stringify(raw).length <= SNAP_MAX ? (raw as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function parseSeals(raw: unknown): SealsData {
  const o = objectOf(raw);
  const games: SealsData["games"] = {};
  const g = typeof o.games === "object" && o.games !== null ? (o.games as Record<string, unknown>) : {};
  for (const k of SEAL_GAMES) {
    const e = g[k];
    if (!e || typeof e !== "object") continue;
    const x = e as Record<string, unknown>;
    const snap = cleanSnap(x.snap);
    if (!snap) continue;
    games[k] = {
      snap,
      recordId: typeof x.recordId === "string" ? x.recordId : null,
      start: x.start && typeof x.start === "object" && !Array.isArray(x.start) ? (x.start as Record<string, unknown>) : null,
      at: typeof x.at === "number" ? x.at : 0,
    };
  }
  return { v: 1, games };
}

export class Seals {
  private readonly file: JsonFile<SealsData>;
  private data: SealsData;

  constructor(path: string, hooks: { report(text: string, hint?: string): void; clear?(): void; now?: () => number }) {
    this.file = new JsonFile({ path, fallback: () => ({ v: 1, games: {} }), parse: parseSeals, what: "封着的局", report: hooks.report, clear: hooks.clear, now: hooks.now });
    this.data = this.file.load();
  }

  get(g: SealGame): SealEntry | null {
    return this.data.games[g] ?? null;
  }

  has(g: SealGame): boolean {
    return !!this.data.games[g];
  }

  set(g: SealGame, e: SealEntry) {
    this.data.games[g] = e;
    this.file.save(this.data);
  }

  delete(g: SealGame) {
    if (!this.data.games[g]) return;
    delete this.data.games[g];
    this.file.save(this.data);
  }

  /** 开窗时给页面的：每种棋的 snap，带上记录 id。 */
  forPage(): Partial<Record<SealGame, Record<string, unknown>>> {
    const out: Partial<Record<SealGame, Record<string, unknown>>> = {};
    for (const k of SEAL_GAMES) {
      const e = this.data.games[k];
      if (e) out[k] = { ...e.snap, recordId: e.recordId };
    }
    return out;
  }
}
