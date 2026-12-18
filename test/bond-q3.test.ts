// 棋缘 Q3（docs/board-games/bond.md §3.4、§3.8）：棋谱本收录规则、副本（对局记录删了还在）、导出读回；
// 不写长期记忆（老 bond.json 的 mem 照读、丢掉）；邀约每一条条件（假的 status、假时钟）。
import { readFileSync, writeFileSync } from "node:fs";
import { tmpDir } from "./tmp-dir.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { PluginStatus } from "cirra-plugins-kit/api";
import { ALBUM, AlbumStore, albumMarkdown, albumReasons, cleanInscription, exportFiles, graceRun, keyTurn, pageView, recordReasons, templateInscription, type AlbumFacts } from "../src/album.js";
import { BondStore, emptyBond } from "../src/bond.js";
import { bondQ3, inviteReasons, roundExtras, roundSummary } from "../src/bond-q3.js";
import {
  INVITE,
  INVITE_API,
  acceptedDone,
  emptyInvite,
  inviteAnswered,
  inviteCheck,
  inviteOf,
  inviteSent,
  inviteTimer,
  openCheck,
  openSaid,
  parseInvite,
  usualHours,
  youPlayed,
  type InviteInput,
  type InviteState,
} from "../src/invite.js";
import { LedgerStore, type LedgerItem } from "../src/ledger.js";
import { Records, type GameRecord } from "../src/records.js";
import { parsePgn } from "../web/xiangqi-export.js";
import { parseSgf } from "../web/go-export.js";
import { parseText as parseGomoku, toText as gomokuText } from "../web/gomoku-export.js";
import { GAME } from "./helpers.js";

const DAY = 86_400_000;
const HOUR = 3_600_000;
/** 本机时间（周二）几点。 */
const at = (h: number, m = 0, day = 17) => new Date(2026, 10, day, h, m).getTime();
const tmp = () => tmpDir("board-games-q3-");

const facts = (o: Partial<AlbumFacts> = {}): AlbumFacts => ({
  game: "gomoku",
  mode: "play",
  level: "normal",
  result: "you",
  counted: true,
  firsts: [],
  comeback: null,
  blunders: 1,
  goods: 0,
  yourMoves: 20,
  scores: [],
  graduated: false,
  bet: null,
  named: null,
  grace: false,
  ...o,
});

/** 一局五子棋的记录（对局记录里那样的）。 */
function gomokuRecord(id = "20261115-210000-abcd", moves = GAME.slice(0, 9), scores?: (number | null)[]): GameRecord {
  return {
    id,
    v: 1,
    meta: { mode: "play", level: "normal", you: "black", result: "you", turns: moves.length, startedAt: new Date(Number(id.slice(0, 4)), Number(id.slice(4, 6)) - 1, Number(id.slice(6, 8)), Number(id.slice(9, 11))).getTime() },
    moves: moves.map((cell, k) => ({ cell, by: k % 2 ? "her" : "you", score: scores?.[k] ?? null, diff: null })),
    talk: [{ turn: 3, at: 0, who: "her", via: "line", text: "嗯。" }],
  };
}

describe("棋谱本：收录规则（§3.4）", () => {
  it("一条都不满足不收；不算的局（开局认输、乱点、重复）不收", () => {
    expect(albumReasons(facts())).toEqual([]);
    expect(albumReasons(facts({ counted: false, firsts: ["win:gomoku:normal"], goods: 3 }))).toEqual([]);
  });
  it("第一次赢她（每一档）、翻盘、零大错的胜局、≥ 2 次好棋、赌注局、出师", () => {
    const keys = (f: Partial<AlbumFacts>) => albumReasons(facts(f)).map((r) => r.key);
    expect(albumReasons(facts({ firsts: ["win:gomoku:hard", "game:gomoku"] }))).toEqual([{ key: "first-win", text: "第一次在「不留手」赢她" }]);
    // 别的棋的「第一次」不算到这一局
    expect(keys({ firsts: ["win:xiangqi:normal"] })).toEqual([]);
    expect(albumReasons(facts({ game: "xiangqi", comeback: { turn: 31 } }))[0].text).toBe("第 31 步翻盘");
    expect(albumReasons(facts({ result: "draw", comeback: { turn: 20 } }))[0].text).toBe("第 20 手翻盘，扳成了和棋");
    expect(keys({ blunders: 0 })).toEqual(["clean"]);
    // 零大错要「认真下」以上、对弈、赢了、你下了 ≥ 10 手
    expect(keys({ blunders: 0, level: "easy" })).toEqual([]);
    expect(keys({ blunders: 0, mode: "guide" })).toEqual([]);
    expect(keys({ blunders: 0, yourMoves: 9 })).toEqual([]);
    expect(keys({ blunders: 0, result: "her" })).toEqual([]);
    expect(keys({ goods: ALBUM.goods - 1 })).toEqual([]);
    expect(keys({ goods: ALBUM.goods, result: "her" })).toEqual(["goods"]);
    expect(albumReasons(facts({ bet: "输的人下一盘执后手", result: "her" }))).toEqual([{ key: "wager", text: "赌注局：输的人下一盘执后手" }]);
    expect(keys({ graduated: true, mode: "guide", result: "draw" })).toEqual(["graduate"]);
  });
  it("用她起名的那路开局赢的第一盘（只收一次）；启蒙结业那一盘（不算默契也收）", () => {
    const named = { key: "gomoku:black:a", name: "天外飞星" };
    expect(albumReasons(facts({ named }))).toEqual([{ key: "named", text: "用「天外飞星」第一次赢她" }]);
    expect(albumReasons(facts({ named }), ["gomoku:black:a"])).toEqual([]);
    expect(albumReasons(facts({ named, result: "her" }))).toEqual([]);
    expect(albumReasons(facts({ primerDone: true, counted: false, game: "xiangqi", mode: "guide" }))).toEqual([{ key: "primer", text: "启蒙结业的那一盘：学完了象棋" }]);
  });
  it("「知己」以后她输得服气：局势对你 ≥ 30 连着 ≥ 30 手", () => {
    const long = Array.from({ length: 40 }, (_, k) => (k < 5 ? 0 : 40));
    expect(graceRun(long)).toBe(35);
    expect(graceRun([40, null, 40, 10, 40])).toBe(2);
    expect(albumReasons(facts({ grace: true, scores: long })).map((r) => r.key)).toEqual(["grace"]);
    expect(albumReasons(facts({ grace: false, scores: long }))).toEqual([]);
    expect(albumReasons(facts({ grace: true, scores: long.map((s, k) => (k === 20 ? 0 : s)) }))).toEqual([]);
  });
  it("关键一手：翻盘那一手；不然局势对你涨得最多的那一手（涨不到 20 没有）", () => {
    expect(keyTurn([0, -80, 10], { turn: 3 })).toBe(3);
    expect(keyTurn([0, 5, 45, 50, null, 60], null)).toBe(3);
    expect(keyTurn([0, 5, 10], null)).toBeNull();
  });
  it("你自己从「以前的」收的：「你自己收的」，记录里看得出的翻盘也写上", () => {
    const r = gomokuRecord("20261115-210000-abcd", GAME.slice(0, 6), [0, -70, -60, -20, 10, 40]);
    expect(recordReasons(r)).toEqual({ reasons: [{ key: "you", text: "你自己收的" }, { key: "comeback", text: "第 5 手翻盘" }], key: 5 });
  });
  it("题记：模型写的收拾成一行最多 20 字；叫不了用模板", () => {
    expect(cleanInscription("「这盘翻得漂亮。」\n")).toBe("这盘翻得漂亮。");
    expect(cleanInscription("一二三四五六七八九十一二三四五六七八九十多出来")).toHaveLength(20);
    expect(cleanInscription("  ")).toBeNull();
    expect(templateInscription([{ key: "comeback", text: "" }], "gomoku")).toBe("这盘翻得……我不服。");
    expect(templateInscription([{ key: "you", text: "" }, { key: "primer", text: "" }], "go")).toBe("围棋，算是学会了。");
  });
});

describe("棋谱本：存副本、对局记录删了还在、导出读回", () => {
  it("收一页：整局复制一份；对局记录清掉以后那一页还在，「看这局」能放回对局记录", () => {
    const dir = tmp();
    const records = new Records(join(dir, "records"));
    const rec = records.begin({ mode: "play", level: "normal", you: "black" });
    for (const [k, cell] of GAME.slice(0, 9).entries()) records.addMove({ cell, by: k % 2 ? "her" : "you", score: k * 10, diff: null });
    records.end("you", false);
    records.flush(true);
    const album = new AlbumStore(join(dir, "album.json"), join(dir, "album"), { report: () => {} });
    const r = album.add({ record: records.load(rec.id)!, reasons: [{ key: "first-win", text: "第一次在「认真下」赢她" }], key: 9, stage: 1 });
    expect(r.ok).toBe(true);
    expect(album.add({ record: records.load(rec.id)!, reasons: [], key: null, stage: 1 })).toEqual({ ok: false, why: "have" });
    // 清掉对局记录（开着的插件里这一局已经下完，换一个新的 Records 当作下次打开）
    const later = new Records(join(dir, "records"));
    later.clear();
    expect(later.load(rec.id)).toBeNull();
    // 重新读一遍（关了插件再开）
    const again = new AlbumStore(join(dir, "album.json"), join(dir, "album"), { report: () => {} });
    const page = again.page(rec.id)!;
    expect(page.record.moves.map((m) => m.cell)).toEqual(GAME.slice(0, 9));
    expect(pageView(page, false)).toMatchObject({ head: "五子棋 · 对弈 · 认真下 · 执黑", result: "你赢", moves: 9, unit: "手", reasons: ["第一次在「认真下」赢她"], key: 9, there: false });
    // 放回对局记录
    const back = new Records(join(dir, "records"));
    expect(back.restore(page.record)).toBe(true);
    expect(back.load(rec.id)!.moves).toHaveLength(9);
    expect(back.list().rows.map((x) => x.id)).toEqual([rec.id]);
    // 已经有了不重复放
    expect(back.restore(page.record)).toBe(true);
    expect(back.list().rows).toHaveLength(1);
  });
  it("没下完的局收不了；每种棋最多 30 页，满了要挑一页换掉", () => {
    const dir = tmp();
    const album = new AlbumStore(join(dir, "album.json"), join(dir, "album"), { report: () => {} });
    const open = gomokuRecord("20261101-100000-0000");
    open.meta.result = null;
    expect(album.add({ record: open, reasons: [], key: null, stage: 0 })).toEqual({ ok: false, why: "bad" });
    for (let k = 0; k < ALBUM.perGame; k++) expect(album.add({ record: gomokuRecord(`202611${String(k + 1).padStart(2, "0")}-100000-0000`), reasons: [], key: null, stage: 0 }).ok).toBe(true);
    expect(album.full("gomoku")).toBe(true);
    const next = gomokuRecord("20261201-100000-0000");
    expect(album.add({ record: next, reasons: [], key: null, stage: 0 })).toEqual({ ok: false, why: "full" });
    // 换掉的只能是同一种棋的页
    expect(album.add({ record: next, reasons: [], key: null, stage: 0, replace: "nope" })).toEqual({ ok: false, why: "full" });
    expect(album.add({ record: next, reasons: [], key: null, stage: 0, replace: "20261101-100000-0000" }).ok).toBe(true);
    expect(album.count("gomoku")).toBe(30);
    expect(album.has("20261101-100000-0000")).toBe(false);
    // 你自己收的没给理由：写「你自己收的」
    expect(album.page("20261201-100000-0000")!.reasons).toEqual([{ key: "you", text: "你自己收的" }]);
    // 新的在前
    expect(album.data.pages[0].id).toBe("20261201-100000-0000");
    album.clear();
    expect(album.data.pages).toEqual([]);
    expect(album.page("20261201-100000-0000")).toBeNull();
  });
  it("目录读不出来：放到一边、⚠，照页文件补回来", () => {
    const dir = tmp();
    const album = new AlbumStore(join(dir, "album.json"), join(dir, "album"), { report: () => {} });
    album.add({ record: gomokuRecord(), reasons: [], key: null, stage: 0 });
    require("node:fs").writeFileSync(join(dir, "album.json"), "{坏的");
    const reports: string[] = [];
    const again = new AlbumStore(join(dir, "album.json"), join(dir, "album"), { report: (t) => void reports.push(t), now: () => 1 });
    expect(reports[0]).toContain("棋谱本（album.json）读不出来");
    expect(again.data.pages.map((p) => p.id)).toEqual(["20261115-210000-abcd"]);
  });
  it("一天最多提议一次", () => {
    const album = new AlbumStore(join(tmp(), "album.json"), join(tmp(), "album"), { report: () => {} });
    expect(album.offeredToday(at(20))).toBe(false);
    album.markOffered(at(20));
    expect(album.offeredToday(at(23, 59))).toBe(true);
    expect(album.offeredToday(at(0, 1, 18))).toBe(false);
  });
  it("导出读回：五子棋文本、围棋 SGF、象棋 PGN 和原来的着法一样；整本 Markdown 有题记、为什么收", () => {
    const g = gomokuRecord();
    const page = { v: 1 as const, id: g.id, record: g, reasons: [{ key: "comeback" as const, text: "第 5 手翻盘" }], key: 5, inscription: { text: "这盘翻得……我不服。", by: "tpl" as const, at: 0 }, stage: 2, savedAt: 0 };
    const [txt] = exportFiles(page);
    expect(txt.name).toBe("album-gomoku-20261115-210000-abcd.txt");
    expect(parseGomoku(txt.text)).toEqual({ moves: GAME.slice(0, 9), result: "黑胜" });
    expect(gomokuText(g.meta, GAME.slice(0, 3))).toContain("1. H8");
    expect(() => parseGomoku("1. H8 2. H8")).toThrow("已经有子");
    // 围棋
    const goMoves = [20, 60, 30, 50, 40];
    const goRec: GameRecord = { id: "20261116-200000-0001", v: 1, meta: { game: "go", size: 9, komi: 7.5, mode: "play", level: "normal", you: "black", result: "her", resigned: true, turns: 5, startedAt: at(20, 0, 16) }, moves: goMoves.map((cell, k) => ({ cell, by: k % 2 ? "her" : "you", score: null, diff: null })), talk: [] };
    const [sgf] = exportFiles({ ...page, id: goRec.id, record: goRec, inscription: { text: "下一盘再说。", by: "her", at: 0 } });
    const back = parseSgf(sgf.text);
    expect(back.moves).toEqual(goMoves);
    expect(back.comments[0]).toContain("题记：下一盘再说。");
    // 象棋：随便走几步合法的（中炮、跳马）
    const xq = parsePgn("1. H2-E2 H9-G7 2. H0-G2 B9-C7");
    const xqRec: GameRecord = { id: "20261117-200000-0002", v: 1, meta: { game: "xiangqi", mode: "play", level: "hard", you: "red", result: "draw", reason: "agreed", turns: 4, startedAt: at(20) }, moves: xq.moves.map((cell, k) => ({ cell, by: k % 2 ? "her" : "you", score: null, diff: null })), talk: [] };
    const files = exportFiles({ ...page, id: xqRec.id, record: xqRec });
    expect(files.map((f) => f.name)).toEqual(["album-xiangqi-20261117-200000-0002.pgn", "album-xiangqi-20261117-200000-0002.txt"]);
    expect(parsePgn(files[0].text).moves).toEqual(xq.moves);
    expect(files[1].text).toContain("炮二平五");
    const md = albumMarkdown([page, { ...page, id: xqRec.id, record: xqRec, inscription: null }], at(21));
    expect(md).toContain("# 棋谱本");
    expect(md).toContain("> 这盘翻得……我不服。");
    expect(md).toContain("- 第 5 手翻盘");
    expect(md).toContain("- 关键一手：第 5 手");
    expect(md).toContain("1. H8");
    expect(md).toContain("炮二平五");
    expect(md).not.toContain("[Format");
  });
});

describe("不再自己写长期记忆", () => {
  it("0.23.0–0.28.0 的 bond.json 带着 mem：照读，存的时候丢掉；清掉棋缘也不留", () => {
    const dir = tmp();
    const file = join(dir, "bond.json");
    const old = { ...emptyBond(), stage: 2, mem: { written: [{ topic: "stage", id: "mem1", text: "和主人下棋的交情到了「棋友」（2026-11）", at: at(20) }], month: "2026-11", n: 1, pending: [] } };
    writeFileSync(file, JSON.stringify(old));
    const bond = new BondStore(file, { report: () => {} });
    expect(bond.data.stage).toBe(2);
    expect("mem" in bond.data).toBe(false);
    bond.save();
    expect(JSON.parse(readFileSync(file, "utf8"))).not.toHaveProperty("mem");
    bond.reset();
    expect("mem" in bond.data).toBe(false);
  });
});

describe("一局完了的小结带棋缘的事（§3.7 round）", () => {
  const item = (kind: LedgerItem["kind"], text: string, quiet = false): LedgerItem => ({ id: "m1", at: 0, game: "gomoku", kind, key: kind, text, told: 0, ...(quiet ? { quiet } : {}) });
  it("她记下的一件（仇先）、赌的什么、到了新的一段；放不下 80 字的不带", () => {
    const ex = roundExtras({ kept: [item("en", "你第一次在「认真下」赢她"), item("chou", "第 31 手翻盘，她到现在不服")], bet: "输的人下一盘执后手", out: { stageUp: 2 } as never });
    expect(ex).toEqual(["她记下了：第 31 手翻盘，她到现在不服", "这局赌的是输的人下一盘执后手", "交情到了「棋友」"]);
    expect(roundExtras({ kept: [item("en", "你连输了 4 盘还接着下", true)], bet: null, out: null })).toEqual([]);
    expect(roundSummary("五子棋（认真下）：主人执黑，下到第 41 手连五，赢了你", ex)).toBe("五子棋（认真下）：主人执黑，下到第 41 手连五，赢了你；她记下了：第 31 手翻盘，她到现在不服；这局赌的是输的人下一盘执后手；交情到了「棋友」");
    // 放不下的那一段跳过，后面短的照带
    expect(roundSummary("一".repeat(45), ex)).toBe(`${"一".repeat(45)}；她记下了：第 31 手翻盘，她到现在不服；交情到了「棋友」`);
    expect([...roundSummary("一".repeat(70), ex)].length).toBeLessThanOrEqual(80);
  });
});

describe("邀约（§3.8）：每一条条件，假的 status、假时钟", () => {
  const OK: PluginStatus = { fullscreen: false, gameMode: false, dnd: false, focus: false, away: false };
  /** 一个都满足的：老对手、偶尔、周二晚上 8 点、昨天下过、上一盘她输了。 */
  const base = (o: Partial<InviteInput> = {}): InviteInput => ({ now: at(20), stage: 3, freq: "sometimes", status: OK, state: emptyInvite(), lastGameAt: at(21, 0, 16), starts: [], reasons: ["grudge"], ...o });
  const why = (o: Partial<InviteInput>) => {
    const r = inviteCheck(base(o));
    return r.ok ? r.reason : r.why;
  };
  it("都满足才约；由头按顺序挑第一个", () => {
    expect(inviteCheck(base())).toEqual({ ok: true, reason: "grudge" });
    expect(why({ reasons: ["anniversary", "wager"] })).toBe("wager");
  });
  it("1. 「老对手」以前不约；设置「不约」不约", () => {
    expect(why({ stage: 2 })).toBe("stage");
    expect(why({ freq: "never" })).toBe("off");
  });
  it("2. 全屏、打游戏、免打扰、专注、不在电脑前（不知道也算）不约", () => {
    expect(why({ status: { ...OK, fullscreen: true } })).toBe("fullscreen");
    expect(why({ status: { ...OK, gameMode: true } })).toBe("gameMode");
    expect(why({ status: { ...OK, dnd: true } })).toBe("dnd");
    expect(why({ status: { ...OK, focus: true } })).toBe("focus");
    expect(why({ status: { ...OK, away: true } })).toBe("away");
    expect(why({ status: { ...OK, away: null } })).toBe("away");
    expect(why({ status: null })).toBe("away");
  });
  it("3. 今天下过不约；离上一局 < 2 小时不约；偶尔一天一次、一周 < 3 次；常约一天两次、隔 4 小时、一周 < 5 次", () => {
    expect(why({ lastGameAt: at(9) })).toBe("played-today");
    expect(why({ now: at(0, 30), lastGameAt: at(23, 30, 16) })).toBe("just-played");
    const once = inviteSent(emptyInvite(), at(19));
    expect(why({ state: once })).toBe("gap");
    expect(why({ state: inviteSent(emptyInvite(), at(19, 0, 16)), now: at(20) })).toBe("grudge");
    const week = [14, 15, 16].reduce((s, d) => inviteSent(s, at(19, 30, d)), emptyInvite());
    expect(why({ state: week })).toBe("week-cap");
    // 常约
    expect(why({ freq: "often", state: inviteSent(emptyInvite(), at(17, 30)) })).toBe("gap");
    expect(why({ freq: "often", state: inviteSent(emptyInvite(), at(15)), now: at(20) })).toBe("grudge");
    const two = [at(10), at(15)].reduce((s, t) => inviteSent(s, t), emptyInvite());
    expect(why({ freq: "often", state: two, now: at(20) })).toBe("day-cap");
    expect(why({ freq: "often", state: week })).toBe("grudge");
  });
  it("4. 23 点以后不约；局数不够只在 19–22 点；够了按你平常下棋的钟点（≥ 2 局的那几个小时）", () => {
    expect(why({ now: at(23, 5) })).toBe("late");
    expect(why({ now: at(18, 59) })).toBe("hour");
    expect(why({ now: at(22, 59) })).toBe("grudge");
    const starts = [...Array(8).fill(at(12, 10, 10)), ...Array(4).fill(at(21, 0, 11))].map((t, k) => t + k * DAY);
    expect(usualHours(starts)).toEqual(new Set([12, 21]));
    expect(usualHours(starts.slice(0, 9))).toBeNull();
    expect(why({ now: at(12, 30), starts })).toBe("grudge");
    expect(why({ now: at(20), starts })).toBe("hour");
    // 平常 23 点下的也不约
    expect(why({ now: at(23, 10), starts: Array(12).fill(at(23, 0, 1)) })).toBe("late");
  });
  it("5. 没由头不约", () => {
    expect(why({ reasons: [] })).toBe("no-reason");
  });
  it("6. 等会儿：同一天再问一次、隔 ≥ 60 分钟；再等会儿今天不问了；不理算等会儿", () => {
    let s = inviteSent(emptyInvite(), at(19));
    s = inviteAnswered(s, "later", at(19)).state;
    expect(why({ state: s, now: at(19, 30) })).toBe("later");
    expect(why({ state: s, now: at(20, 1) })).toBe("grudge");
    s = inviteSent(s, at(20, 1));
    s = inviteAnswered(s, "later", at(20, 1)).state;
    expect(why({ state: s, now: at(22) })).toBe("later");
    // 第二天照常（离上一次 ≥ 一天）
    expect(why({ state: s, now: at(20, 30, 18), lastGameAt: at(20, 0, 16) })).toBe("grudge");
  });
  it("6. 今天不了：今天不问；连着拒两次歇三天；连着拒三次不再约（说一次「那你想下了叫我」），你自己开一局才恢复", () => {
    let s: InviteState = inviteAnswered(emptyInvite(), "no", at(20)).state;
    expect(why({ state: s, now: at(21) })).toBe("no-today");
    expect(why({ state: s, now: at(20, 0, 18), lastGameAt: at(20, 0, 16) })).toBe("grudge");
    s = inviteAnswered(s, "no", at(20, 0, 18)).state;
    expect(s.restUntil).toBe(at(20, 0, 18) + 3 * DAY);
    expect(why({ state: s, now: at(20, 0, 20), lastGameAt: at(20, 0, 16) })).toBe("rest");
    expect(why({ state: s, now: at(20, 1, 21), lastGameAt: at(20, 0, 16) })).toBe("grudge");
    const third = inviteAnswered(s, "no", at(20, 1, 21));
    expect(third.sayStop).toBe(true);
    s = third.state;
    expect(why({ state: s, now: at(20, 0, 28), lastGameAt: at(20, 0, 16) })).toBe("stopped");
    // 停了以后又被（主线）约到——不会，但再拒也只说一次
    expect(inviteAnswered(s, "no", at(20, 0, 29)).sayStop).toBe(false);
    s = youPlayed(s);
    expect(why({ state: s, now: at(20, 0, 28), lastGameAt: at(20, 0, 16) })).toBe("grudge");
    // 接了：拒的次数清零
    const yes = inviteAnswered(inviteAnswered(emptyInvite(), "no", at(20)).state, "yes", at(20, 0, 18), "gomoku").state;
    expect(yes.declines).toBe(0);
    expect(yes.accepted).toEqual({ at: at(20, 0, 18), game: "gomoku" });
  });
  it("主线挡掉的（dropped）当没约过", () => {
    const s = inviteAnswered(inviteSent(emptyInvite(), at(19)), "dropped", at(19)).state;
    expect(s.sent).toEqual([]);
    expect(why({ state: s })).toBe("grudge");
  });
  it("接了邀约下完：一天一次 +2；隔太久的不算", () => {
    const s: InviteState = { ...emptyInvite(), accepted: { at: at(20) } };
    const r = acceptedDone(s, at(20, 30));
    expect(r.pay).toBe(true);
    expect(acceptedDone({ ...r.state, accepted: { at: at(21) } }, at(21, 30)).pay).toBe(false);
    expect(acceptedDone({ ...emptyInvite(), accepted: { at: at(8) } }, at(20)).pay).toBe(false);
  });
  it("打开小窗时（退路）：只看阶段、开关、由头、拒绝期；一天最多一次", () => {
    const o = { now: at(23, 30), stage: 3, freq: "sometimes" as const, state: emptyInvite(), reasons: ["wager" as const] };
    expect(openCheck(o)).toEqual({ ok: true, reason: "wager" });
    expect(openCheck({ ...o, stage: 2 })).toEqual({ ok: false, why: "stage" });
    expect(openCheck({ ...o, freq: "never" })).toEqual({ ok: false, why: "off" });
    expect(openCheck({ ...o, reasons: [] })).toEqual({ ok: false, why: "no-reason" });
    expect(openCheck({ ...o, state: { ...emptyInvite(), stopped: true } })).toEqual({ ok: false, why: "stopped" });
    expect(openCheck({ ...o, state: openSaid(emptyInvite(), at(9)) })).toEqual({ ok: false, why: "said-today" });
  });
  it("由头：上一盘她输了、欠着赌注、新得的还没提、下一盘是第 100 盘、第一盘是一年前的今天", () => {
    const c = { last: null, owe: false, unlock: false, played: 10, firstDay: "2026-01-01", now: at(20) };
    expect(inviteReasons(c)).toEqual([]);
    expect(inviteReasons({ ...c, last: { result: "you", mode: "play" }, owe: true, unlock: true, played: 99, firstDay: "2025-11-17" })).toEqual(["grudge", "wager", "unlock", "milestone", "anniversary"]);
    expect(inviteReasons({ ...c, last: { result: "you", mode: "guide" } })).toEqual([]);
  });
  it("存着的状态读得回来；坏的补默认", () => {
    const s = inviteAnswered(inviteSent(emptyInvite(), at(19)), "later", at(19)).state;
    expect(parseInvite(JSON.parse(JSON.stringify(s)))).toEqual(s);
    expect(parseInvite({ declines: 9, sent: ["x", 1], noDay: "昨天" })).toEqual({ ...emptyInvite(), declines: 3, sent: [1] });
    const b = emptyBond();
    expect(b.invite).toEqual(emptyInvite());
  });
});

describe("games.invite（主线还没有，接口 1.NEXT 占位）", () => {
  it("没有 games.invite 不开钟；有了才开", () => {
    expect(INVITE_API).toBe("1.NEXT");
    expect(inviteOf({ onStart() {} })).toBeNull();
    expect(inviteOf(null)).toBeNull();
    expect(typeof inviteOf({ invite: async () => "yes" })).toBe("function");
  });
  it("每 10 分钟看一次、从「不在」回到「在」那一刻看一次；约着的时候不重复约；回答交回去", async () => {
    let tick: () => void = () => {};
    let statusFn: (s: PluginStatus) => void = () => {};
    let ms = 0;
    let can = false;
    const asked: unknown[] = [];
    const answers: string[] = [];
    let sent = 0;
    let reply: (a: "yes" | "later" | "no" | "dropped") => void = () => {};
    const stop = inviteTimer({
      invite: (inv) => (asked.push(inv), new Promise((r) => (reply = r))),
      setInterval: (fn, every) => ((tick = fn), (ms = every), 1),
      clearInterval: () => (tick = () => {}),
      onStatus: (fn) => ((statusFn = fn), () => (statusFn = () => {})),
      ask: () => (can ? { invite: { text: "来一盘？" }, game: "gomoku" } : null),
      sent: () => void sent++,
      answered: (a, g) => void answers.push(`${a}:${g}`),
    });
    expect(ms).toBe(INVITE.every);
    tick();
    expect(asked).toEqual([]);
    can = true;
    statusFn({ fullscreen: false, gameMode: false, dnd: false, focus: false, away: true });
    statusFn({ fullscreen: false, gameMode: false, dnd: false, focus: false, away: false });
    expect(asked).toHaveLength(1);
    tick();
    expect(asked).toHaveLength(1);
    reply("later");
    await Promise.resolve();
    await Promise.resolve();
    expect(answers).toEqual(["later:gomoku"]);
    expect(sent).toBe(1);
    stop();
    tick();
    expect(asked).toHaveLength(1);
  });
});
