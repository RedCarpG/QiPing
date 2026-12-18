// 她记下的事（docs/board-games/bond.md §3.3「记恩记仇」、§3.6）：插件数据目录的 ledger.json，最多 100 条。
// 哪些事算恩、仇、趣全由这里判（算法判，模板写的字）；开局时挑最多一件给她提（每局 1/3 的机会，最近 5 局提过的不挑），
// 你能删，删了的就没了；「裂缝」（赖账、拒约这类，Q2、Q3 才有）下一盘好好下完就标 settled，不再提。

import { GAME_NAME, LEVEL_TEXT, type BoardGame, type BondGame, type GameOutcome } from "./bond.js";
import { JsonFile, objectOf, type JsonFileOptions } from "./json-file.js";

/** shi：指导局里教和学的事（师徒；X2 起象棋的指导局只记这一种）。 */
export type LedgerKind = "en" | "chou" | "qu" | "shi";
/** 页面上每条后面那一小段。 */
export const KIND_TEXT: Record<LedgerKind, string> = { en: "恩", chou: "仇", qu: "趣", shi: "师" };
/** 给模型的：这件事对她来说是什么。 */
const KIND_HINT: Record<LedgerKind, string> = { en: "主人对她好、或者做得好的事", chou: "她不服的事", qu: "她拿来笑主人的事", shi: "她教主人下棋时的事" };

export const LEDGER = {
  max: 100,
  /** 每局提的机会。 */
  chance: 1 / 3,
  /** 最近这么多局提过的不挑。 */
  gap: 5,
  /** 同一种事这么多天内只记一次（「第一次」本来就只有一次）。 */
  cooldownDays: 7,
  /** 一局悔这么多次算「她笑你」。 */
  undos: 6,
  /** 连赢、连输到这么多盘记一件。 */
  streak: 3,
} as const;

export interface LedgerItem {
  id: string;
  at: number;
  game: BoardGame;
  kind: LedgerKind;
  /** 哪种事（first-win、comeback、undos……），冷却、去重用。 */
  key: string;
  text: string;
  /** 哪一局（对局记录的 id）。 */
  rec?: string;
  /** 提过几次、上次提、上次是第几局提的。 */
  told: number;
  lastTold?: number;
  lastToldGame?: number;
  /** 她记着，嘴上不说（不挑来提）。 */
  quiet?: boolean;
  /** 裂缝：下一盘好好下完就 settled，不再提。 */
  crack?: boolean;
  settled?: boolean;
}

export interface LedgerData {
  v: 1;
  items: LedgerItem[];
  /** 开过几局（「最近 5 局提过的不挑」）。 */
  games: number;
  seq: number;
}

export const emptyLedger = (): LedgerData => ({ v: 1, items: [], games: 0, seq: 0 });

export type LedgerEvent = Pick<LedgerItem, "kind" | "key" | "text"> & { quiet?: boolean; crack?: boolean };

/**
 * 一局完了判哪些事要记（算法判；只看算了的局）。
 * 指导局（docs/board-games/coaching.md §3.9）不记仇、不记「她笑你」：只出恩（本来都要对弈，实际没有）和「她教你」里
 * 和哪种棋无关的两条（扳回来、出师）；页面上才知道的那几条（拦下改对、照提示、第一次自己下出好棋）见 guideEvents。
 */
export function eventsOf(g: BondGame, out: GameOutcome): LedgerEvent[] {
  if (!out.counted) return [];
  if (g.mode === "guide") {
    const ev = playEvents(g, out).filter((e) => e.kind === "en");
    if (out.comeback) ev.push({ kind: "shi", key: "guide-comeback", text: "指点局里你从劣势下回来了" });
    if (out.graduated) ev.push({ kind: "shi", key: "graduate", text: "你连着三盘指点没让她拦过" });
    return ev;
  }
  return playEvents(g, out);
}

function playEvents(g: BondGame, out: GameOutcome): LedgerEvent[] {
  const ev: LedgerEvent[] = [];
  const strong = g.mode === "play" && g.level !== "easy";
  // 恩
  for (const k of out.firsts) {
    const m = /^win:[a-z]+:(normal|hard)$/.exec(k);
    if (m) ev.push({ kind: "en", key: `first-win-${m[1]}`, text: `你第一次在「${LEVEL_TEXT[m[1] as "normal"]}」赢她` });
  }
  if (strong && g.result === "you" && g.blunders === 0 && g.yourMoves >= 10 && !ev.length)
    ev.push({ kind: "en", key: "clean", text: `你一局零大错赢了她（${LEVEL_TEXT[g.level]}）` });
  if (strong && out.streakBefore.her >= LEDGER.streak)
    ev.push({ kind: "en", key: "kept-on", text: `你连输了 ${out.streakBefore.her} 盘还接着下`, quiet: true });
  // 仇
  if (out.comeback) ev.push({ kind: "chou", key: "comeback", text: `第 ${out.comeback.turn} ${g.game === "xiangqi" ? "步" : "手"}翻盘，她到现在不服` });
  if (strong && out.streakAfter.you >= LEDGER.streak && out.streakAfter.you > out.streakBefore.you && (out.streakAfter.you === LEDGER.streak || out.streakAfter.you % 5 === 0))
    ev.push({ kind: "chou", key: `streak-you-${out.streakAfter.you}`, text: `你连赢了她 ${out.streakAfter.you} 盘` });
  // 趣
  if (g.undos >= LEDGER.undos) ev.push({ kind: "qu", key: "undos", text: `你一局悔了 ${g.undos} 次棋` });
  const last = [...g.scores].reverse().find((s) => s !== null);
  if (g.resigned && last !== undefined && last !== null && last >= 100) ev.push({ kind: "qu", key: "resign-won", text: "你下了必胜却认输" });
  if (strong && out.streakAfter.her >= LEDGER.streak && out.streakAfter.her > out.streakBefore.her && (out.streakAfter.her === LEDGER.streak || out.streakAfter.her % 5 === 0))
    ev.push({ kind: "qu", key: `streak-her-${out.streakAfter.her}`, text: `她连赢了你 ${out.streakAfter.her} 盘` });
  return ev;
}

/** 指导局里页面那边才知道的几件事（三种棋一样；围棋 G2 做指导时照这个交）。 */
export interface GuideFacts {
  /** 被拦下以后收回、改走的那一手没问题的次数。 */
  fixed: number;
  /** 用了帮助走出了关键的一手：象棋将死、五子棋挡掉了她的必胜、围棋救活或吃掉一块。 */
  hint: boolean;
  /** 没用帮助下出了「你好棋」。 */
  ownGood: boolean;
}

const HINT_EVENT: Record<BoardGame, { key: string; text: string }> = {
  xiangqi: { key: "guide-hint-mate", text: "你照她的提示找到了杀" },
  gomoku: { key: "guide-hint-block", text: "你照她的提示挡住了" },
  go: { key: "guide-hint-save", text: "你照她的提示救活了一块" },
};

/** 「第一次自己下出好棋」每种棋各一次：key 带棋种；老数据里的 guide-own（X2 只有象棋记）当象棋的。 */
export const ownKey = (game: BoardGame) => `guide-own-${game}`;
export const ownBefore = (d: LedgerData, game: BoardGame) =>
  d.items.some((i) => i.key === ownKey(game) || (game === "xiangqi" && i.key === "guide-own"));

/** 指导局里记下的师徒的事（docs/board-games/coaching.md §3.9「她记下的事」）。 */
export function guideEvents(game: BoardGame, x: GuideFacts, d: LedgerData): LedgerEvent[] {
  const ev: LedgerEvent[] = [];
  if (x.fixed > 0) ev.push({ kind: "shi", key: "guide-fixed", text: "她拦下你一步坏棋，你改对了" });
  if (x.hint) ev.push({ kind: "shi", ...HINT_EVENT[game] });
  if (x.ownGood && !ownBefore(d, game)) ev.push({ kind: "shi", key: ownKey(game), text: "你第一次没用提示，自己下出了好棋" });
  return ev;
}

/** 记下几件（同一种事 7 天内只记一次）；满了丢最旧的「趣」，没有趣就丢最旧的。回记下的。 */
export function record(d: LedgerData, events: LedgerEvent[], ctx: { at: number; game: BoardGame; rec?: string }): LedgerItem[] {
  const out: LedgerItem[] = [];
  for (const e of events) {
    const recent = d.items.some((x) => x.key === e.key && x.game === ctx.game && ctx.at - x.at < LEDGER.cooldownDays * 86_400_000);
    if (recent) continue;
    const item: LedgerItem = {
      id: `m${++d.seq}`,
      at: ctx.at,
      game: ctx.game,
      kind: e.kind,
      key: e.key,
      text: e.text.slice(0, 40),
      ...(ctx.rec ? { rec: ctx.rec } : {}),
      told: 0,
      ...(e.quiet ? { quiet: true } : {}),
      ...(e.crack ? { crack: true } : {}),
    };
    d.items.push(item);
    out.push(item);
  }
  while (d.items.length > LEDGER.max) {
    const qu = d.items.findIndex((x) => x.kind === "qu");
    d.items.splice(qu >= 0 ? qu : 0, 1);
  }
  return out;
}

/** 好好下完一盘：裂缝都算过去了（before：只算这一盘开局以前记的——这一盘里赖的账，下一盘下完才过去）。 */
export function settle(d: LedgerData, before = Infinity) {
  for (const x of d.items) if (x.crack && x.at < before) x.settled = true;
}

/** 删掉一条（你点的 ×）。 */
export function remove(d: LedgerData, id: string): boolean {
  const n = d.items.length;
  d.items = d.items.filter((x) => x.id !== id);
  return d.items.length !== n;
}

/** 能拿来提的（嘴上不说的、过去了的、最近 5 局提过的不算）。 */
export function recallable(d: LedgerData): LedgerItem[] {
  return d.items.filter((x) => !x.quiet && !x.settled && (x.lastToldGame === undefined || d.games - x.lastToldGame >= LEDGER.gap));
}

/**
 * 开局时挑一件（同一种棋优先、最近的优先）；每局 1/3 的机会。会把「开过几局」加一。
 * 挑中的要等她真的开口了再 markRecalled（这里不改那一件）。
 */
export function pickRecall(d: LedgerData, game: BoardGame, rng: () => number): LedgerItem | null {
  d.games++;
  const can = recallable(d);
  if (!can.length || rng() >= LEDGER.chance) return null;
  const same = can.filter((x) => x.game === game);
  const pool = same.length ? same : can;
  return pool.reduce((a, b) => (b.at > a.at ? b : a));
}

export function markRecalled(d: LedgerData, id: string, at: number) {
  const x = d.items.find((i) => i.id === id);
  if (!x) return;
  x.told++;
  x.lastTold = at;
  x.lastToldGame = d.games;
}

const md = (t: number) => {
  const d = new Date(t);
  return `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const CN = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];
const cn = (n: number) => (n <= 10 ? CN[n] : n < 20 ? `十${CN[n - 10]}` : `${CN[Math.floor(n / 10)]}十${CN[n % 10]}`);
/** 说出口的日子：「十一月十五」。 */
export const spokenDate = (t: number) => {
  const d = new Date(t);
  return `${cn(d.getMonth() + 1)}月${cn(d.getDate())}`;
};

/** 账本里的字是记给模型、页面看的（她、你）；叫不了模型时她自己说出口的短话（我、你），按哪种事另写，没写的把「她」换成「我」。 */
const SPOKEN: [RegExp, (x: LedgerItem) => string][] = [
  [/^first-win-/, () => "你头一回赢我"],
  [/^clean$/, () => "你一个大错没有，赢了我"],
  [/^comeback$/, () => "你翻了盘，我到现在不服"],
  [/^streak-you-/, () => "你连着赢了我好几盘"],
  [/^streak-her-/, () => "我连着赢了你好几盘"],
  [/^undos$/, () => "你一盘悔了好多回"],
  [/^resign-won$/, () => "你明明赢定了，却认了输"],
  [/^guide-comeback$/, () => "你从劣势下回来了"],
  [/^graduate$/, () => "你出师了"],
  [/^guide-fixed$/, () => "我拦过你一手，你改对了"],
  [/^guide-hint-mate$/, () => "你照我的提示找到了杀"],
  [/^guide-hint-block$/, () => "你照我的提示挡住了"],
  [/^guide-hint-save$/, () => "你照我的提示救活了一块"],
  [/^guide-own/, () => "你头一回自己下出了好棋"],
  [/^wager-grip$/, (x) => (x.kind === "chou" ? "我赌输了，把柄在你手里" : "你赌输了，把柄在我手里")],
  [/^wager-paid$/, () => "你认了赌注"],
  [/^wager-welch$/, () => "你赖过一回账"],
  [/^shift-up$/, () => "你突然下得好多了"],
  [/^pin-/, (x) => x.text.replace(/^她/, "我")],
  [/^primer-start-/, () => "我教你下的头一课"],
  [/^primer-hard-/, () => "有一道题我摆了一遍你才会"],
  [/^primer-done-/, () => "你学完了启蒙"],
];
export function spokenText(x: LedgerItem): string {
  const hit = SPOKEN.find(([re]) => re.test(x.key));
  return hit ? hit[1](x) : x.text.replace(/她/g, "我");
}

/** 给模型 state 的一行、台词 bond-recall 的 {date}、{what}（台词用的是她说出口的短话）。 */
export function recallText(x: LedgerItem, game: BoardGame): { state: string; date: string; what: string } {
  const where = x.game !== game ? `（${GAME_NAME[x.game]}）` : "";
  return { state: `可以提的一件旧事${where}：${md(x.at)} ${x.text}（${KIND_HINT[x.kind]}）`, date: spokenDate(x.at), what: spokenText(x) };
}

/** 「她和你」页：新的在前。stageOf：那时走到哪一段（手卷上挂在哪一段下面）。 */
export function ledgerView(d: LedgerData, stageOf?: (at: number) => number) {
  return [...d.items]
    .sort((a, b) => b.at - a.at)
    .map((x) => ({ id: x.id, date: md(x.at), text: x.text, kind: x.kind, tag: KIND_TEXT[x.kind], game: x.game, ...(x.rec ? { rec: x.rec } : {}), ...(stageOf ? { stage: stageOf(x.at) } : {}) }));
}

// ── 读、存 ─────────────────────────────

const KINDS: LedgerKind[] = ["en", "chou", "qu", "shi"];

/**
 * 改名（docs/wording.md「棋枰」那张表）以前记下的事存的是拼好的字：读的时候把旧名字换成新的
 * （键名 en / chou / qu / shi 没变，不用迁移）。
 */
export function renameOld(text: string): string {
  return text
    .replace("指导局里你从劣势下回来了", "指点局里你从劣势下回来了")
    .replace("你连着三盘指导没让她拦过", "你连着三盘指点没让她拦过")
    .replace(/([「（])(?:全力|全力以赴)([」）])/, "$1不留手$2")
    .replace(/([「（])(?:让着你|手下留情)([」）])/, "$1陪你玩$2")
    .replace(/([「（])认真([」）])/, "$1认真下$2");
}

export function parseLedger(raw: unknown): LedgerData {
  const o = objectOf(raw);
  if (o.v !== 1) throw new Error(`不认得的版本 ${String(o.v)}`);
  if (!Array.isArray(o.items)) throw new Error("没有 items");
  const d = emptyLedger();
  d.games = typeof o.games === "number" && o.games >= 0 ? Math.floor(o.games) : 0;
  d.seq = typeof o.seq === "number" && o.seq >= 0 ? Math.floor(o.seq) : 0;
  for (const r of o.items) {
    if (!r || typeof r !== "object") continue;
    const x = r as Record<string, unknown>;
    if (typeof x.id !== "string" || typeof x.at !== "number" || typeof x.text !== "string" || !KINDS.includes(x.kind as LedgerKind)) continue;
    if (x.game !== "gomoku" && x.game !== "go" && x.game !== "xiangqi") continue;
    d.items.push({
      id: x.id,
      at: x.at,
      game: x.game,
      kind: x.kind as LedgerKind,
      key: typeof x.key === "string" ? x.key : "",
      text: renameOld(x.text).slice(0, 40),
      ...(typeof x.rec === "string" ? { rec: x.rec } : {}),
      told: typeof x.told === "number" ? x.told : 0,
      ...(typeof x.lastTold === "number" ? { lastTold: x.lastTold } : {}),
      ...(typeof x.lastToldGame === "number" ? { lastToldGame: x.lastToldGame } : {}),
      ...(x.quiet === true ? { quiet: true } : {}),
      ...(x.crack === true ? { crack: true } : {}),
      ...(x.settled === true ? { settled: true } : {}),
    });
  }
  d.items = d.items.slice(-LEDGER.max);
  for (const x of d.items) {
    const n = Number(x.id.slice(1));
    if (Number.isInteger(n) && n > d.seq) d.seq = n;
  }
  return d;
}

export class LedgerStore {
  data: LedgerData;
  private readonly file: JsonFile<LedgerData>;

  constructor(path: string, hooks: Pick<JsonFileOptions<LedgerData>, "report" | "clear" | "now">) {
    this.file = new JsonFile({ path, fallback: emptyLedger, parse: parseLedger, what: "旧事", ...hooks });
    this.data = this.file.load();
  }

  save() {
    return this.file.save(this.data);
  }

  reset() {
    this.data = emptyLedger();
    this.save();
  }
}
