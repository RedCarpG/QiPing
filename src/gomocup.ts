// 五子棋引擎的 Gomocup（Piskvork）协议文字和插件里的数互相换（docs/board-games/rapfi.md）：坐标（x,y）、局面（YXBOARD … DONE）、
// 规则（INFO RULE）、Rapfi 搜索时的 INFO 行（SHOW_DETAIL 2 时的 INFO PV … INFO PV DONE 一块）→ 分析用的 raw
// （和 web/gomoku-analysis.js 的 Analysis 结果同一个格子：{ score, ranked: [{ i, score }], depth, note }，从该下的一方看）。
// 只有纯函数，不碰进程（进程在 src/rapfi.ts）。

/** 棋盘 15 路（和 web/gomoku-rules.js 的 SIZE 一样，test/rapfi.test.ts 对一遍）。 */
export const GM_SIZE = 15;
/** 必胜、必败的分（web/gomoku-ai.js 的 WON）。 */
export const GM_WON = 1e9;
/** 局势分的尺度（web/gomoku-analysis.js 的 SCALE：局势分 = 100 × tanh(分 / SCALE)）。 */
export const GM_SCALE = 60000;
/** 胜率最多当成这么多（再往两头走 atanh 会爆；局势分封在 ±98，±100 只给有杀的）。 */
const WR_CAP = 0.98;

/** 格子号（行 × 15 + 列）→ 协议的「x,y」：x 是列、y 是行，都从 0 起。 */
export const toXY = (i: number): string => `${i % GM_SIZE},${Math.floor(i / GM_SIZE)}`;

/** 「x,y」→ 格子号；认不出、出界的回 -1。 */
export function fromXY(text: string): number {
  const m = /^\s*(\d{1,2})\s*,\s*(\d{1,2})\s*$/.exec(text);
  if (!m) return -1;
  const x = Number(m[1]);
  const y = Number(m[2]);
  return x < GM_SIZE && y < GM_SIZE ? y * GM_SIZE + x : -1;
}

/** 引擎下的那一手（BEGIN、BOARD、YXNBEST 想完了回的一行「x,y」）。 */
export const isMoveLine = (line: string): boolean => /^\d{1,2},\d{1,2}$/.test(line.trim());

/** 规则：自由（长连也算赢）0、连珠 4（Rapfi 的 INFO RULE：0 freestyle、1 standard、4 renju）。 */
export const ruleOf = (renju: boolean): number => (renju ? 4 : 0);

/**
 * 局面：着法按下的顺序摆（第一手是黑），每一行「x,y,1」是该下的这一方的子、「x,y,2」是对方的。
 * Rapfi 按顺序落子、第一个子定谁是黑（gomocup.cpp 的 getPosition），所以照顺序写就对得上。
 * 回的是要发的几行：YXBOARD（摆好不想；BOARD 是摆好就想）、每一子、DONE。
 */
export function boardLines(moves: readonly number[]): string[] {
  const toMove = moves.length % 2;
  return ["YXBOARD", ...moves.map((c, j) => `${toXY(c)},${j % 2 === toMove ? 1 : 2}`), "DONE"];
}

/** 着法能不能发：都在盘上、不重复。 */
export function movesOk(moves: readonly unknown[]): moves is number[] {
  const seen = new Set<number>();
  for (const c of moves) {
    if (typeof c !== "number" || !Number.isInteger(c) || c < 0 || c >= GM_SIZE * GM_SIZE || seen.has(c)) return false;
    seen.add(c);
  }
  return true;
}

/** ABOUT 回的一行：name="Rapfi", version="…", author="…" → 名字和版本。 */
export function parseAbout(line: string): { name: string; version: string } | null {
  const name = /name\s*=\s*"([^"]*)"/i.exec(line)?.[1];
  if (!name) return null;
  const version = /version\s*=\s*"([^"]*)"/i.exec(line)?.[1] ?? "";
  return { name: name.slice(0, 40), version: version.slice(0, 40) };
}

/** EVAL 那一格：整数是估值；+M5 / -M3 是几层后连五 / 被连五（+M* 是库里查到的必胜，当 99）。 */
export function parseEval(text: string): { mate: number } | { value: number } | null {
  const t = text.trim();
  const m = /^([+-])M(\d+|\*)$/i.exec(t);
  if (m) return { mate: (m[1] === "-" ? -1 : 1) * (m[2] === "*" ? 99 : Number(m[2])) };
  if (/^-?VAL_INF$/i.test(t)) return { mate: t.startsWith("-") ? -1 : 1 };
  return /^[+-]?\d+$/.test(t) ? { value: Number(t) } : null;
}

/** 一条主变（一个候选点）：SHOW_DETAIL 2 时每算完一层、每个候选一块。 */
export interface GmPv {
  /** 第几条（从 0 起，0 是最好的）。 */
  idx: number;
  depth: number;
  eval: { mate: number } | { value: number } | null;
  /** 该下的一方赢的概率（0–1），Rapfi 自己从估值换算的。 */
  winrate: number | null;
  /** 着法（格子号），第一个是这一条的候选点。 */
  line: number[];
}

/**
 * Rapfi 的 INFO 行（searchoutput.cpp 的 printPvCompletes：INFO PV k、INFO NUMPV、INFO DEPTH、INFO EVAL、INFO WINRATE、
 * INFO BESTLINE x,y x,y …、INFO PV DONE）→ 每一条主变取最后（最深）的一块。别的行（MESSAGE、DEBUG、REALTIME）不管。
 */
export function collectPvs(lines: readonly string[]): GmPv[] {
  const out = new Map<number, GmPv>();
  let cur: GmPv | null = null;
  for (const raw of lines) {
    const t = raw.trim().split(/\s+/);
    if (t[0]?.toUpperCase() !== "INFO" || t.length < 3) continue;
    const key = t[1]!.toUpperCase();
    const rest = t.slice(2);
    if (key === "PV") {
      if (rest[0]?.toUpperCase() === "DONE") {
        // 一块完了：深度比原来的浅不要（一般不会，多线程时偶尔先后不一）
        if (cur && cur.line.length) {
          const had = out.get(cur.idx);
          if (!had || had.depth <= cur.depth) out.set(cur.idx, cur);
        }
        cur = null;
      } else {
        const idx = Number(rest[0]);
        cur = Number.isInteger(idx) && idx >= 0 && idx < 64 ? { idx, depth: 0, eval: null, winrate: null, line: [] } : null;
      }
      continue;
    }
    if (!cur) continue;
    if (key === "DEPTH") cur.depth = Number(rest[0]) || 0;
    else if (key === "EVAL") cur.eval = parseEval(rest[0] ?? "");
    else if (key === "WINRATE") {
      const w = Number(rest[0]);
      cur.winrate = Number.isFinite(w) ? Math.max(0, Math.min(1, w)) : null;
    } else if (key === "BESTLINE") {
      const cells = rest.map(fromXY);
      const k = cells.indexOf(-1);
      cur.line = k < 0 ? cells : cells.slice(0, k);
    }
  }
  return [...out.values()].sort((a, b) => a.idx - b.idx);
}

/** 一条主变的分（自带分析的尺度）：有杀 ±GM_WON；不然胜率 w → GM_SCALE × atanh(2w − 1)，局势分就是 100 × (2w − 1)。 */
export function scoreOf(pv: Pick<GmPv, "eval" | "winrate">): number | null {
  const e = pv.eval;
  if (e && "mate" in e) return e.mate > 0 ? GM_WON : -GM_WON;
  let w = pv.winrate;
  // 没有胜率（老版本）：照 Rapfi 的换算（估值 / 200 的 logistic）大约换一个
  if (w === null && e && "value" in e) w = 1 / (1 + Math.exp(-e.value / 200));
  if (w === null) return null;
  const x = Math.max(-WR_CAP, Math.min(WR_CAP, 2 * w - 1));
  return Math.round(GM_SCALE * Math.atanh(x));
}

/** 分析的 raw（web/gomoku-analysis.js 的 Analysis 结果），多一个 pv（最好那一条的着法）。 */
export interface GmRaw {
  score: number;
  ranked: { i: number; score: number }[];
  depth: number;
  note: "win" | "lose" | "search";
  pv: number[];
}

/**
 * 几条主变 → raw。empty(i) 说这一格空不空（引擎回了占着的格子就扔掉）；按分排（分一样的照引擎的顺序）。
 * 一条能用的都没有回 null（这一步用自带的）。
 */
export function rawOfPvs(pvs: readonly GmPv[], empty: (i: number) => boolean): GmRaw | null {
  const ranked: { i: number; score: number; k: number }[] = [];
  let depth = 0;
  for (const p of pvs) {
    const i = p.line[0];
    const s = scoreOf(p);
    if (i === undefined || s === null || !empty(i) || ranked.some((r) => r.i === i)) continue;
    ranked.push({ i, score: s, k: ranked.length });
    depth = Math.max(depth, p.depth);
  }
  if (!ranked.length) return null;
  ranked.sort((a, b) => b.score - a.score || a.k - b.k);
  const top = ranked[0]!;
  const best = pvs.find((p) => p.line[0] === top.i);
  return {
    score: top.score,
    ranked: ranked.map(({ i, score }) => ({ i, score })),
    depth,
    note: top.score >= GM_WON / 2 ? "win" : top.score <= -GM_WON / 2 ? "lose" : "search",
    pv: (best?.line ?? [top.i]).slice(0, 12),
  };
}
