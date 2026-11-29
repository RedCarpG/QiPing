// 主动邀约（docs/board-games/bond.md §3.8，Q3 插件那一半）：她什么时候约你下棋。全是纯函数（输入状态、时间、你最近什么时候下的，
// 不碰真时钟），方便单测；真约要主线的 games.invite（§8，还没有：接口版本没定，写 1.NEXT 占位），所以现在只用退路——
// 你自己打开小窗开一局时，满足条件的话她开局那句换成邀约那句（「……正想找你。上次那盘我不服。」）。
//
// 桌面上约（有 games.invite 以后）要全部满足：
//   1. 到了「老对手」；设置「她约你下棋」不是「不约」（常约 / 偶尔（默认）/ 不约）。
//   2. 不全屏、不在打游戏模式、不免打扰、不专注、在电脑前（away === false；不知道也不约）。
//   3. 今天还没下过；离上一局完了 ≥ 2 小时；偶尔：离上一次邀约 ≥ 1 天、这一周 < 3 次；常约：一天最多 2 次、隔 ≥ 4 小时、一周 < 5 次。
//   4. 你平常下棋的钟点：最近 30 局开局的时间按小时数，有 ≥ 2 局的那几个小时；不到 10 局时只在 19:00–22:59；任何时候 23 点以后不约。
//   5. 有个由头（上一盘她输了不服、欠着赌注、新得的一样还没提、第 100 / 500 / 1000 盘、第一盘是一年前的今天）；没由头不约。
//   6. 不在拒绝期：「等会儿」→ 同一天最多再问一次、隔 ≥ 60 分钟；「今天不了」→ 今天不再问；连着拒两次歇三天；连着拒三次不再约，
//      她说一次「……那你想下了叫我。」，直到你自己开一局才恢复。不理（气泡自己散了）算「等会儿」，不算拒；主线挡掉的（dropped）不算约过。
// 打开小窗时的退路只看 1、5、6（不算次数，一天最多提一次）。

import type { PluginReactionLine, PluginStatus } from "cirra-plugins-kit/api";
import { dayOf } from "./json-file.js";

/** 主线 games.invite 的接口版本（docs/board-games/speech-ui-code.md §8）：还没定，占位；定了换成真的版本号，plugin.json 的 cirra.api 跟着升。 */
export const INVITE_API = "1.NEXT";

/** games.invite 的样子（照 §8 写的；主线定了以后以 api/ 为准，这里跟着改）。 */
export interface GameInvite {
  text?: string;
  line?: PluginReactionLine;
  /** 下面灰的一行：「棋枰 · 五子棋 · 她想赌：输的人执白」。 */
  detail?: string;
  expiresAt?: number;
  /** 原样还给 onStart({ by: "invite", payload })，最多 64 字。 */
  payload?: string;
}
export type InviteAnswer = "yes" | "later" | "no" | "dropped";
export type GamesInvite = (invite: GameInvite) => Promise<InviteAnswer>;

/** 主线有没有 games.invite（没有回 null；接口 1.NEXT 以后才有）。 */
export function inviteOf(games: unknown): GamesInvite | null {
  const f = games && typeof games === "object" ? (games as { invite?: unknown }).invite : undefined;
  return typeof f === "function" ? (f.bind(games) as GamesInvite) : null;
}

export type InviteFreq = "often" | "sometimes" | "never";
export const isInviteFreq = (v: unknown): v is InviteFreq => v === "often" || v === "sometimes" || v === "never";

/** 由头（台词 invite-<由头>）。journey：一趟旅途停在半路（棋局之旅 R2 以后才有）。 */
export type InviteReason = "grudge" | "wager" | "journey" | "unlock" | "milestone" | "anniversary";
export const REASON_ORDER: readonly InviteReason[] = ["grudge", "wager", "journey", "unlock", "milestone", "anniversary"];

export const INVITE = {
  stage: 3,
  /** 离上一局完了至少。 */
  afterGame: 2 * 3_600_000,
  /** 偶尔：离上一次邀约至少一天、一周 < 3 次。 */
  gap: { sometimes: 24 * 3_600_000, often: 4 * 3_600_000 },
  perDay: { sometimes: 1, often: 2 },
  perWeek: { sometimes: 3, often: 5 },
  /** 「等会儿」以后再问要隔。 */
  later: 60 * 60_000,
  /** 连着拒两次歇几天。 */
  restDays: 3,
  /** 23 点以后不约（主线 23:30 以后要催你睡觉）。 */
  lastHour: 22,
  /** 不到这么多局时只在 19:00–22:59。 */
  fewGames: 10,
  evening: [19, 22] as const,
  /** 最近几局开局的钟点；一个小时有几局算「平常下棋的钟点」。 */
  hoursOf: 30,
  hourMin: 2,
  /** 隔多久看一次（有 games.invite 时）。 */
  every: 10 * 60_000,
} as const;

const DAY = 86_400_000;

export interface InviteState {
  /** 每一次真约出去的时间（主线挡掉的不算），留最近两周。 */
  sent: number[];
  /** 连着拒（「今天不了」）了几次；接了清零。 */
  declines: number;
  /** 歇到什么时候（连着拒两次）。 */
  restUntil?: number;
  /** 连着拒三次：不再约，你自己开一局才恢复。stopSaid：那句「……那你想下了叫我。」说过了。 */
  stopped: boolean;
  stopSaid?: boolean;
  /** 「今天不了」的那一天。 */
  noDay?: string;
  /** 「等会儿」：哪天、这天几次、上一次什么时候。 */
  laterDay?: string;
  laters: number;
  laterAt?: number;
  /** 打开小窗时提过的那一天（退路，一天一次）。 */
  openDay?: string;
  /** 约了你点了「来一盘」、还没下完的那一盘（下完 +2 默契，一天一次）。 */
  accepted?: { at: number; game?: string };
  /** 接邀约下完算过默契的那一天。 */
  paidDay?: string;
}

export const emptyInvite = (): InviteState => ({ sent: [], declines: 0, stopped: false, laters: 0 });

export interface InviteInput {
  now: number;
  stage: number;
  /** 能不能约（src/access.ts 的 can("invite")；调试模式开着时不看阶段）。没给照 stage 判。 */
  open?: boolean;
  freq: InviteFreq;
  status: PluginStatus | null;
  state: InviteState;
  /** 上一局完了的时间（没有就是没下过）。 */
  lastGameAt?: number;
  /** 最近几局开局的时间（新旧都行）。 */
  starts: number[];
  /** 挑好的由头（按 REASON_ORDER 排，第一个用）。 */
  reasons: InviteReason[];
}

export type InviteWhy =
  | "stage"
  | "off"
  | "fullscreen"
  | "gameMode"
  | "dnd"
  | "focus"
  | "away"
  | "played-today"
  | "just-played"
  | "gap"
  | "day-cap"
  | "week-cap"
  | "late"
  | "hour"
  | "no-reason"
  | "stopped"
  | "rest"
  | "no-today"
  | "later"
  | "said-today";

export type InviteCheck = { ok: true; reason: InviteReason } | { ok: false; why: InviteWhy };

const no = (why: InviteWhy): InviteCheck => ({ ok: false, why });

/** 你平常下棋的那几个小时（0–23）；局数不够回 null（照晚上 19–22 点）。 */
export function usualHours(starts: number[]): Set<number> | null {
  const recent = [...starts].sort((a, b) => b - a).slice(0, INVITE.hoursOf);
  if (recent.length < INVITE.fewGames) return null;
  const n = new Map<number, number>();
  for (const t of recent) {
    const h = new Date(t).getHours();
    n.set(h, (n.get(h) ?? 0) + 1);
  }
  return new Set([...n].filter(([, c]) => c >= INVITE.hourMin).map(([h]) => h));
}

/** 第 6 条：拒绝期（桌面上约和打开小窗都看）。 */
function refused(s: InviteState, now: number, desk: boolean): InviteWhy | null {
  if (s.stopped) return "stopped";
  if (s.restUntil && now < s.restUntil) return "rest";
  if (s.noDay === dayOf(now)) return "no-today";
  if (desk && s.laterDay === dayOf(now)) {
    if (s.laters >= 2) return "later";
    if (s.laterAt && now - s.laterAt < INVITE.later) return "later";
  }
  return null;
}

/** 桌面上约（要 games.invite）：全部满足才约，不约的回第一条不满足的。 */
export function inviteCheck(i: InviteInput): InviteCheck {
  const { now, state: s } = i;
  // 1
  if (!(i.open ?? i.stage >= INVITE.stage)) return no("stage");
  if (i.freq === "never") return no("off");
  // 2
  const st = i.status;
  if (!st) return no("away");
  if (st.fullscreen) return no("fullscreen");
  if (st.gameMode) return no("gameMode");
  if (st.dnd) return no("dnd");
  if (st.focus) return no("focus");
  if (st.away !== false) return no("away");
  // 6（先看：拒绝期里别的都不用算）
  const r = refused(s, now, true);
  if (r) return no(r);
  // 3
  const today = dayOf(now);
  if (i.lastGameAt && dayOf(i.lastGameAt) === today) return no("played-today");
  if (i.lastGameAt && now - i.lastGameAt < INVITE.afterGame) return no("just-played");
  const sent = s.sent.filter((t) => t <= now);
  const last = sent.length ? Math.max(...sent) : 0;
  // 「等会儿」以后同一天能再问一次：不看间隔和一天的次数
  const reask = s.laterDay === today && s.laters === 1;
  if (!reask) {
    if (last && now - last < INVITE.gap[i.freq]) return no("gap");
    if (sent.filter((t) => dayOf(t) === today).length >= INVITE.perDay[i.freq]) return no("day-cap");
  }
  if (new Set(sent.filter((t) => now - t < 7 * DAY).map(dayOf)).size >= INVITE.perWeek[i.freq] && !reask) return no("week-cap");
  // 4
  const h = new Date(now).getHours();
  if (h > INVITE.lastHour) return no("late");
  const usual = usualHours(i.starts);
  if (usual ? !usual.has(h) : h < INVITE.evening[0] || h > INVITE.evening[1]) return no("hour");
  // 5
  const reason = REASON_ORDER.find((x) => i.reasons.includes(x));
  if (!reason) return no("no-reason");
  return { ok: true, reason };
}

/** 退路：你自己打开小窗开一局时，她开局那句要不要换成邀约那句（只看 1、5、6；一天最多一次）。 */
export function openCheck(i: Pick<InviteInput, "now" | "stage" | "open" | "freq" | "state" | "reasons">): InviteCheck {
  if (!(i.open ?? i.stage >= INVITE.stage)) return no("stage");
  if (i.freq === "never") return no("off");
  const r = refused(i.state, i.now, false);
  if (r) return no(r);
  if (i.state.openDay === dayOf(i.now)) return no("said-today");
  const reason = REASON_ORDER.find((x) => i.reasons.includes(x));
  if (!reason) return no("no-reason");
  return { ok: true, reason };
}

/** 约出去了（主线还没回）。 */
export function inviteSent(s: InviteState, now: number): InviteState {
  return { ...s, sent: [...s.sent.filter((t) => now - t < 14 * DAY), now] };
}

/** 退路那一句说了。 */
export function openSaid(s: InviteState, now: number): InviteState {
  return { ...s, openDay: dayOf(now) };
}

/**
 * 你怎么回的。yes：来一盘（拒的次数清零，记下这一盘，下完 +2 默契）；later：等会儿（不理也算）；no：今天不了（连着第二次歇三天、
 * 第三次不再约，say 回 true 时她说一次「……那你想下了叫我。」）；dropped：主线挡掉了，当没约过。
 */
export function inviteAnswered(s0: InviteState, answer: InviteAnswer, now: number, game?: string): { state: InviteState; sayStop: boolean } {
  const today = dayOf(now);
  let s: InviteState = { ...s0 };
  if (answer === "dropped") {
    const at = s.sent.lastIndexOf(Math.max(...s.sent, -1));
    if (at >= 0) s.sent = s.sent.filter((_, k) => k !== at);
    return { state: s, sayStop: false };
  }
  if (answer === "yes") {
    s = { ...s, declines: 0, accepted: { at: now, ...(game ? { game } : {}) } };
    delete s.restUntil;
    return { state: s, sayStop: false };
  }
  if (answer === "later") {
    const laters = s.laterDay === today ? s.laters + 1 : 1;
    return { state: { ...s, laterDay: today, laters, laterAt: now }, sayStop: false };
  }
  const declines = s.declines + 1;
  s = { ...s, declines, noDay: today };
  if (declines >= 3) {
    const sayStop = !s.stopSaid;
    return { state: { ...s, stopped: true, stopSaid: true }, sayStop };
  }
  if (declines === 2) s.restUntil = now + INVITE.restDays * DAY;
  return { state: s, sayStop: false };
}

/** 你自己开了一局：不再约的恢复（拒的次数清零）。 */
export function youPlayed(s: InviteState): InviteState {
  if (!s.stopped && !s.declines) return s;
  const out: InviteState = { ...s, stopped: false, declines: 0 };
  delete out.stopSaid;
  return out;
}

/** 接了邀约的那一盘下完了（算了的局）：一天一次 +2 默契（bond.ts 的 POINTS.invite）。回要不要加。 */
export function acceptedDone(s: InviteState, now: number): { state: InviteState; pay: boolean } {
  if (!s.accepted) return { state: s, pay: false };
  const out: InviteState = { ...s };
  delete out.accepted;
  // 接了以后 6 小时内下完的才算是这一盘
  if (now - s.accepted.at > 6 * 3_600_000 || s.paidDay === dayOf(now)) return { state: out, pay: false };
  return { state: { ...out, paidDay: dayOf(now) }, pay: true };
}

export function parseInvite(raw: unknown): InviteState {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const s = emptyInvite();
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
  if (Array.isArray(o.sent)) s.sent = o.sent.filter((t): t is number => typeof t === "number" && Number.isFinite(t)).slice(-30);
  s.declines = Math.max(0, Math.min(3, Math.round(num(o.declines) ?? 0)));
  s.laters = Math.max(0, Math.min(2, Math.round(num(o.laters) ?? 0)));
  s.stopped = o.stopped === true;
  if (o.stopSaid === true) s.stopSaid = true;
  const restUntil = num(o.restUntil);
  if (restUntil) s.restUntil = restUntil;
  const laterAt = num(o.laterAt);
  if (laterAt) s.laterAt = laterAt;
  for (const k of ["noDay", "laterDay", "openDay", "paidDay"] as const) {
    const d = day(o[k]);
    if (d) s[k] = d;
  }
  const acc = o.accepted as { at?: unknown; game?: unknown } | undefined;
  if (acc && typeof acc.at === "number") s.accepted = { at: acc.at, ...(typeof acc.game === "string" ? { game: acc.game } : {}) };
  return s;
}

/**
 * 桌面上约的那个钟（有 games.invite 才开）：每 10 分钟看一次，加上「不在」变成「在」的那一刻。
 * 时钟、状态、约的动作都从外面给（单测用假的）。回停掉的。
 */
export interface InviteTimerDeps {
  invite: GamesInvite;
  every?: number;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(h: unknown): void;
  onStatus(fn: (s: PluginStatus) => void): () => void;
  /** 现在能不能约（拼好 InviteInput 跑 inviteCheck）；能约给出要发的邀约。 */
  ask(): { invite: GameInvite; game?: string } | null;
  /** 约出去了（记 sent）。 */
  sent(): void;
  answered(answer: InviteAnswer, game?: string): void;
}

export function inviteTimer(d: InviteTimerDeps): () => void {
  let busy = false;
  let away: boolean | null = null;
  const tick = () => {
    if (busy) return;
    const a = d.ask();
    if (!a) return;
    busy = true;
    d.sent();
    d.invite(a.invite).then(
      (answer) => {
        busy = false;
        d.answered(answer, a.game);
      },
      () => {
        busy = false;
        d.answered("dropped", a.game);
      },
    );
  };
  const h = d.setInterval(tick, d.every ?? INVITE.every);
  const off = d.onStatus((s) => {
    const was = away;
    away = s.away;
    if (was === true && s.away === false) tick();
  });
  return () => {
    d.clearInterval(h);
    off();
  };
}
