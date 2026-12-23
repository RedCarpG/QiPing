// 游历的编排（docs/board-games/journey-design.md §4、speech-ui-code.md §5，R2）：src/journey.ts 的 handle() 回的事 → 她说什么、默契加多少、存、推给页面。
// §5「没有 nextLeg 之前」：一趟在主线看来是一局，硬上限 16 句——模型只给开头一句、每一盘结束一句、关主开局一句、这一趟结束一句
// （大约 8 句）；题的开头、过没过、捉弄的坑、急性子催你都是台词。「她话少」卡：只在关主那关叫模型。
// 主线以后有 games.nextLeg（§8）：一关开头调一次（每局的上限从这里重算，对话不收）；现在没有就不调（NEXT_LEG_API 占位，不改 api/）。

import type { CirraHost, PluginTalkRequest } from "cirra-plugins-kit/api";
import { cardById } from "../web/journey/cards.js";
import type { JourneyGame } from "../web/journey/cards.js";
import { nodeById } from "../web/journey/map.js";
import { isV2, runBoss, type GoGrudge, type Run } from "../web/journey/run.js";
import { addJourney, type BondData } from "./bond.js";
import type { Access } from "./access.js";
import { JourneyStore, handle, journeyView, kitOf, levelText, parseJourneyMsg, runFacts, type JourneyEntry, type JourneyMsg } from "./journey.js";
import type { ToPage } from "./protocol.js";

/** 主线的 games.nextLeg（§8）要哪一版：还没有，写 1.NEXT；有了改成那一版的号。 */
export const NEXT_LEG_API = "1.NEXT";

/** 主线有没有 nextLeg（有了就是一个函数）。 */
export function nextLegOf(games: unknown): (() => void) | null {
  const f = (games as { nextLeg?: unknown } | null)?.nextLeg;
  return typeof f === "function" ? (f as () => void).bind(games) : null;
}

export interface JourneyDeps {
  cirra: Pick<CirraHost, "log" | "games">;
  store: JourneyStore;
  /** 哪种棋（一种棋一个 host，一份存档）；没写是五子棋。 */
  game?: JourneyGame;
  post(m: ToPage): void;
  now(): number;
  seed(): number;
  /** 棋缘那一头（src/access.ts）：游历入口、关主、奇遇格、记仇按它开；调试模式也在这里。 */
  access(): Access;
  bond(): BondData;
  saveBond(): void;
  sendBond(): void;
  /** 说一句台词（不记进对局记录）。 */
  line(id: string, values?: Record<string, string | number>): string | null;
  /** 叫她用模型说一句。 */
  speak(req: Omit<PluginTalkRequest, "onText">, onEnd?: (text: string | null) => void): void;
  round(summary: string): void;
  setContext(line: string | null): void;
  /** 进游历：别的棋收起来。 */
  leave(): void;
  /** 围棋「记仇」：从旧事里找一盘「仇」摆好的局面（找不到 null）。 */
  grudge?: () => GoGrudge | null;
}

/** 给页面的游历（整份）：这一趟、局外的、刚完的那一趟。 */
export type JourneyPageView = ReturnType<typeof journeyView> & { last: (JourneyEntry & { unlocked: string[] }) | null };

export function createJourneyHost(o: JourneyDeps) {
  const store = o.store;
  const kit = kitOf(o.game ?? "gomoku");
  const gameName = kit.name;
  /** 刚完的那一趟（页面「游历」页写一下；下一趟开了就不写）。 */
  let last: (JourneyEntry & { unlocked: string[] }) | null = null;
  /** 这一趟里已经算过默契的关（「再来一次」再过不重复算）。 */
  const counted = new Set<string>();

  const view = (): JourneyPageView => ({ ...journeyView(store.data, o.access(), kit), last });
  const send = () => o.post({ type: "journey", game: kit.game, view: view() });
  const hush = (run: Run) => run.cards.includes("hush");
  /** 这一关不是头一回打：新规矩是吃了一份干粮重来，旧一趟是「再来一次」。 */
  const again = (run: Run) => (isV2(run) ? "吃了一份干粮，重来" : "再来一次");
  const bossOf = (run: Run) => runBoss(run);
  /** 现在这一格往上一层就是关主（茶歇多半在关主前一层）。 */
  const nextIsBoss = (run: Run) => (run.at ? (nodeById(run.map, run.at)?.next ?? []).some((id) => nodeById(run.map, id)?.type === "boss") : false);

  function context(run: Run | null) {
    if (!run || run.end) return o.setContext(null);
    const lv = run.level ? levelText(run, run.level.node) : "";
    o.setContext(`游历（${gameName}）：关主「${bossOf(run).name}」${lv ? `，在${lv}` : ""}`);
  }

  function bondAdd(kind: "level" | "boss" | "clear") {
    addJourney(o.bond(), { at: o.now(), kind });
    o.saveBond();
    o.sendBond();
  }

  function onMessage(m: JourneyMsg) {
    if (m.type === "journey-open") {
      o.leave();
      const run = store.data.active;
      // 关了再开回到同一关（§4.7）：她说一句「接着来」
      if (run?.phase === "level" && run.level && run.level.log.length) o.line("journey-resume", { level: levelText(run, run.level.node) });
      context(run);
      return send();
    }
    const events = handle(store.data, m, { at: o.now(), stage: o.access(), seed: o.seed, ...(o.grudge ? { grudge: o.grudge } : {}) });
    for (const e of events) {
      switch (e.kind) {
        case "error":
          o.post({ type: "journey-error", game: kit.game, why: e.why });
          break;
        case "warn":
          o.cirra.log.warn(e.text);
          break;
        case "start": {
          last = null;
          counted.clear();
          const boss = bossOf(e.run);
          const rules = e.run.boss.rules.map((id) => cardById(id)?.name).filter(Boolean);
          o.speak({
            kind: "opening",
            turn: 0,
            weight: "must",
            state: runFacts(e.run),
            event: `主人开了一趟游历（${gameName}，「险途」${e.run.serious} 档）。地图顶上是她当关主，这一趟是「${boss.name}」的她${rules.length ? `，带着「${rules.join("」「")}」` : ""}。`,
            style: `一两句出发前的话，提一下顶上的关主是她。${boss.style}`,
            filler: false,
            maxChars: 50,
            fallback: { kind: "journey-start", values: { boss: boss.name } },
          });
          context(e.run);
          break;
        }
        case "level": {
          nextLegOf(o.cirra.games)?.();
          const node = nodeById(e.run.map, e.node)!;
          context(e.run);
          if (e.boss) {
            const boss = bossOf(e.run);
            o.speak({
              kind: "moment",
              weight: "must",
              turn: 0,
              state: runFacts(e.run),
              event: `到了顶上，关主那一关开始${e.attempt > 1 ? `（${again(e.run)}）` : ""}：她是「${boss.name}」——${boss.plain}${boss.id === "grudge" && e.run.grudge ? `那一盘：${e.run.grudge.text}。` : ""}`,
              style: `一句关主开场。${boss.style}`,
              filler: false,
              maxChars: 40,
              fallback: { kind: `journey-boss-${boss.id}` },
            });
          } else if (e.run.level?.spec.type === "game" && !hush(e.run)) {
            // 一盘开打（局、守、精英的局、奇遇）：她说一句，路上的天、地名在 runFacts 里；题只说台词（普通的题不叫模型）
            const level = `${e.attempt > 1 ? "再来一次，" : ""}${levelText(e.run, node.id)}`;
            const wager = e.run.level.wager ? cardById(e.run.level.wager)?.name : null;
            o.speak({
              kind: "moment",
              weight: "must",
              turn: 0,
              state: runFacts(e.run),
              event: `主人走到${levelText(e.run, node.id)}，这一盘要开始了${e.attempt > 1 ? `（${again(e.run)}）` : ""}${wager ? `。他下了赌注，多背一张诅咒「${wager}」` : ""}。对面坐的是她。`,
              style: `一句开打前的话，像一路同行的人随口说的；可以带一句路上的天或这一层的地名，不报规则、不念第几层。${wager ? "他敢下赌注，可以接这个茬。" : ""}`,
              filler: false,
              maxChars: 30,
              fallback: wager && e.attempt === 1 ? { kind: "journey-wager" } : { kind: "journey-game", values: { level } },
            });
          } else o.line("journey-level", { level: `${e.attempt > 1 ? "再来一次，" : ""}${levelText(e.run, node.id)}` });
          break;
        }
        case "passed": {
          const key = `${e.run.seed}:${e.node}`;
          if (!counted.has(key)) {
            counted.add(key);
            bondAdd(e.boss ? "boss" : "level");
          }
          if (e.boss) break; // 这一趟打通了：下面 end 那一句
          // 一盘下完（局、守、精英的局、奇遇）她用模型说一句；题只说台词（§5：普通的题不叫模型）
          const isGame = e.game;
          // 卡池里能拿的都拿完了：别说「挑一张」
          const bare = e.run.offer?.kind === "pick" && !e.run.offer.cards.length;
          const pass = bare ? "journey-pass-bare" : "journey-pass";
          if (isGame && !hush(e.run)) {
            o.speak({
              kind: "moment",
              weight: "must",
              turn: e.moves * 2,
              state: runFacts(e.run),
              event: `主人过了${levelText(e.run, e.node)}（${e.moves} 手）${e.first ? "" : isV2(e.run) ? "，中间输过、吃了干粮重来的" : "，用了「再来一次」"}。${bare ? "卡池里没有新的卡可拿了，他接着往上走" : `接下来他${e.run.offer?.kind === "pick" && e.run.offer.wager ? "四选一（下了赌注）" : "三选一"}拿一张卡`}。`,
              style: "一句。过关的话，别夸太满。",
              filler: false,
              maxChars: 30,
              fallback: { kind: pass },
            });
          } else o.line(pass);
          break;
        }
        case "failed": {
          // 这一趟到头了（干粮吃完）：下面 end 那一句
          if (e.retries <= 0) break;
          if (hush(e.run)) {
            o.line("journey-fail");
            break;
          }
          const lostWager = !!e.run.level?.wager;
          o.speak({
            kind: "moment",
            weight: "must",
            turn: 0,
            state: runFacts(e.run),
            event: `主人没过${levelText(e.run, e.node)}${e.why ? `：${e.why}` : ""}。${isV2(e.run) ? `吃了一份干粮，还剩 ${e.retries} 份` : `还有 ${e.retries} 次再来一次`}${lostWager ? "；这一关的赌注还背着" : ""}。`,
            style: "一句。可以挤兑他一下，也可以让他再来，别说教、别讲棋。",
            filler: false,
            maxChars: 30,
            fallback: { kind: "journey-fail" },
          });
          break;
        }
        case "tea":
          if (hush(e.run)) break;
          o.speak({
            kind: "moment",
            weight: "must",
            turn: 0,
            state: runFacts(e.run),
            event: `主人走到茶歇，这一格不下棋，坐下歇脚、挑一样带走（补干粮、讨一次悔棋、磨一张卡、去一张卡）。再往上${nextIsBoss(e.run) ? "就是顶上当关主的她" : "还有几关"}。`,
            style: "一两句歇脚时的闲话，像和他一起坐下喝茶：路上的天、这一层的地名、刚才那几关都可以聊，不催他、不讲规则。",
            filler: false,
            maxChars: 50,
            fallback: { kind: nextIsBoss(e.run) ? "journey-tea-top" : "journey-tea" },
          });
          break;
        case "tight":
          o.line("journey-tight");
          break;
        case "stone":
          o.line("journey-stone");
          break;
        case "end": {
          const r = e.run;
          last = { ...e.entry, unlocked: e.unlocked };
          if (r.end?.why === "clear") bondAdd("clear");
          const boss = bossOf(r);
          const how = r.end?.why === "clear" ? "打通了" : r.end?.why === "quit" ? "放弃了" : "输在了这一关";
          // 卡池多了哪几张先说，这一趟的结语留在最后：她只留最新一句，终局画面上该是结语
          for (const id of e.unlocked) {
            const c = cardById(id);
            if (c) o.line("journey-unlock", { card: c.name });
          }
          o.speak(
            {
              kind: "ending",
              state: runFacts(r),
              event: `这一趟游历${how}：走到第 ${(r.end?.layer ?? 0) + 1} 层，过了 ${r.end?.levels ?? 0} 关，用了 ${e.entry.minutes} 分钟。关主是「${boss.name}」的她。${e.firstClear ? "这是主人第一次打通。" : ""}`,
              style: r.end?.why === "clear" ? `一两句，服气但不肉麻。${boss.style}` : "一两句，可以挤兑他一下，别说教。",
              filler: false,
              maxChars: 50,
              ...(r.end?.why === "clear" ? { emotion: "surprised" as const } : {}),
              fallback: r.end?.why === "clear" ? { kind: "journey-clear" } : { kind: "journey-out", values: { layer: (r.end?.layer ?? 0) + 1 } },
            },
          );
          o.round(`游历（${gameName}）${how}：第 ${(r.end?.layer ?? 0) + 1} 层，关主「${boss.name}」，${e.entry.minutes} 分钟`);
          context(null);
          break;
        }
        case "trap":
          o.line("journey-trap");
          break;
        case "hurry":
          o.line("journey-hurry");
          break;
        case "guard":
          o.line("journey-guard");
          break;
        case "reveal":
          o.line("journey-reveal");
          break;
        case "review": {
          const lb = e.run.lastBoard!;
          o.speak({
            kind: "review",
            windowOnly: true,
            state: runFacts(e.run),
            event: `主人用了「复盘券」，请她讲刚过的那一关（${levelText(e.run, lb.node)}，${lb.result === "win" ? "过了" : "没过"}，主人下了 ${lb.moves} 手）。`,
            // 只留着最后的棋盘、没有着法：算不出转折点，不让她点名哪一手
            style: "一两句。只就过没过、用了几手、带的卡说说；手上没有这一关的着法，不点名哪一手、不教怎么走。",
            filler: false,
            maxChars: 60,
            fallback: { kind: "journey-review", values: { how: lb.result === "win" ? "过了" : "没过", moves: lb.moves } },
          });
          break;
        }
        case "picked":
          if (e.way) o.line("journey-way", { way: e.way });
          break;
      }
    }
    store.save();
    send();
  }

  return {
    send,
    onMessage,
    /** 页面来的这一条是不是游历的（是的话解析好）。 */
    parse: (m: Record<string, unknown>) => (typeof m.type === "string" && m.type.startsWith("journey-") ? parseJourneyMsg(m) : undefined),
    game: kit.game,
    open: () => o.access().can("journey"),
  };
}
