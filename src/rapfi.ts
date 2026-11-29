// 本机的 Rapfi（docs/board-games/rapfi.md，gufeng-refs.md §9.2 第一步）：你自己装的五子棋引擎，插件只起它、不带它、不下载它。
// 标准输入输出走 Gomocup（Piskvork）协议加 Rapfi 的 Yixin 扩展（YXBOARD、YXNBEST、YXSTOP），不开端口、不经过 shell；
// 程序路径是你在设置里填的（或者「找一下」在 PATH 和几个常见位置找到的）。只做分析（复盘、争一手），她落子照旧用自带引擎。
//
// GomocupEngine：一个进程。握手（START 15 → OK、ABOUT、几条 INFO）、一问一答（INFO RULE、INFO TIMEOUT_TURN、YXBOARD … DONE、
//   YXNBEST n → 一串 INFO 行 … 一行「x,y」）、排队（一次只算一个：Rapfi 想的时候别的命令都扔掉）、取消（YXSTOP）、
//   超时（每步的时间加 5 秒没回就杀掉）、退出（END，2 秒不退就杀掉）。
// RapfiManager：插件里只有一个。管设置（路径、开没开）、状态、用到时才起、坏了重起一次、再坏退回自带引擎（回 null）、
//   5 分钟没用就关、关小窗 / 全屏 / 关插件时关。进程管理照 src/pikafish.ts（同一套 spawn、定时器、路径检查）。

import { boardLines, collectPvs, isMoveLine, movesOk, parseAbout, rawOfPvs, ruleOf, type GmRaw } from "./gomocup.js";
import { pathProblem, realTimers, type ChildLike, type SpawnFn, type Timers } from "./pikafish.js";

/** 时间（毫秒）：START 回 OK（要读网络文件，慢的机器几秒）、ABOUT、一步之外多等多久、END 以后多久杀、多久没用就关。 */
export const RAPFI_MS = { start: 30_000, about: 3_000, grace: 5_000, quit: 2_000, idle: 5 * 60_000 };
/** 分析每步多久（默认）；复盘每个局面用它，争一手另给（web/contest.js 的 CONTEST.gomoku.rapfiMs）。 */
export const RAPFI_MOVE_MS = 1000;
/** 页面能要的每步时间（毫秒）的上下限。 */
export const RAPFI_MS_RANGE = [100, 10_000] as const;
/** 要几个候选（YXNBEST n）：复盘「该走的」摆 3 个，多要几个给「这一手在不在候选里」用。 */
export const RAPFI_NBEST = 5;

export class GomocupError extends Error {
  constructor(
    readonly code: "spawn" | "exit" | "timeout" | "error" | "nomove" | "stopped",
    message: string,
  ) {
    super(message);
  }
}

export interface GomocupOptions {
  exe: string;
  cwd?: string;
  threads: number;
  /** 置换表多大（MB）。 */
  hashMb: number;
  spawn: SpawnFn;
  timers?: Timers;
}

export interface GmGoRequest {
  moves: readonly number[];
  renju: boolean;
  ms: number;
  nbest: number;
}

type Waiter = { match: (line: string) => boolean; resolve: (line: string) => void; reject: (e: GomocupError) => void; timer: unknown };
type Job = { req: GmGoRequest; resolve: (lines: string[]) => void; reject: (e: GomocupError) => void; lines: string[]; stopped: boolean; timer: unknown };

/** 一个 Gomocup 进程。 */
export class GomocupEngine {
  private child: ChildLike | null = null;
  private buf = "";
  private waiters: Waiter[] = [];
  private queue: Job[] = [];
  private job: Job | null = null;
  private timers: Timers;
  dead = false;
  id: { name: string; version: string } | null = null;
  /** 最后几行输出（出错时写进日志）。 */
  tail: string[] = [];
  /** 最近一条 ERROR（握手失败时说为什么）。 */
  private lastError = "";

  constructor(private o: GomocupOptions) {
    this.timers = o.timers ?? realTimers;
  }

  /** 起进程、握手。失败时进程已经杀掉。 */
  async start(): Promise<{ name: string; version: string }> {
    try {
      this.child = this.o.spawn(this.o.exe, [], { ...(this.o.cwd ? { cwd: this.o.cwd } : {}), windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    } catch (e) {
      this.dead = true;
      throw new GomocupError("spawn", `起不来：${(e as Error).message}`);
    }
    const child = this.child;
    child.on("error", (e) => this.die(new GomocupError("spawn", `起不来：${e.message}`)));
    child.on("exit", (code) => this.die(new GomocupError("exit", `程序退出了（${code ?? "被结束"}）`)));
    child.stdout?.on("data", (c) => this.feed(String(c)));
    child.stderr?.on("data", (c) => this.note(String(c)));
    try {
      const ok = this.wait((l) => l.toUpperCase() === "OK", RAPFI_MS.start, () => (this.lastError ? `没回 OK：${this.lastError}` : "没回 OK（不像 Gomocup 引擎，或者 config.toml、网络文件读不出来）"));
      this.send(`START 15`);
      await ok;
      // 名字、版本：回不来也不要紧
      const about = this.wait((l) => !!parseAbout(l), RAPFI_MS.about, () => "没回 ABOUT").catch(() => null);
      this.send("ABOUT");
      const line = await about;
      if (line) this.id = parseAbout(line);
      this.send(`INFO MAX_MEMORY ${this.o.hashMb * 1024 * 1024}`);
      this.send(`INFO THREAD_NUM ${this.o.threads}`);
      // SHOW_DETAIL 2：每算完一层、每个候选输出一块 INFO PV … INFO PV DONE（不看 config.toml 的 message_mode）
      this.send("INFO SHOW_DETAIL 2");
      this.send("INFO PONDERING 0");
      this.send("INFO TIMEOUT_MATCH 0");
      this.send("INFO TIME_LEFT 2147483647");
    } catch (e) {
      this.kill();
      throw e;
    }
    return this.id ?? { name: "Gomocup 引擎", version: "" };
  }

  /** 算一个局面（排队）：回这一步的 INFO 行。 */
  go(req: GmGoRequest): Promise<string[]> {
    if (this.dead) return Promise.reject(new GomocupError("exit", "程序已经退出了"));
    return new Promise((resolve, reject) => {
      this.queue.push({ req, resolve, reject, lines: [], stopped: false, timer: null });
      this.next();
    });
  }

  /** 停掉正在算的这一个、扔掉排着的（它们回 stopped）。 */
  stopAll() {
    for (const j of this.queue.splice(0)) j.reject(new GomocupError("stopped", "取消了"));
    if (this.job && !this.job.stopped) {
      this.job.stopped = true;
      this.send("YXSTOP");
    }
  }

  /** 发 END，2 秒不退就杀掉。 */
  quit() {
    if (this.dead || !this.child) return;
    this.stopAll();
    this.send("END");
    const t = this.timers.set(() => this.kill(), RAPFI_MS.quit);
    this.child.on("exit", () => this.timers.clear(t));
  }

  kill() {
    if (this.child && !this.dead) {
      try {
        this.child.kill();
      } catch {
        /* 已经没了 */
      }
    }
    this.die(new GomocupError("exit", "结束了"));
  }

  private next() {
    if (this.job || this.dead) return;
    const job = this.queue.shift();
    if (!job) return;
    this.job = job;
    const { req } = job;
    const ms = Math.max(50, Math.round(req.ms));
    this.send(`INFO RULE ${ruleOf(req.renju)}`);
    this.send(`INFO TIMEOUT_TURN ${ms}`);
    for (const l of boardLines(req.moves)) this.send(l);
    this.send(`YXNBEST ${Math.max(1, Math.min(10, Math.round(req.nbest)))}`);
    // 过了 5 秒还没回那一手：卡死了，杀掉
    job.timer = this.timers.set(() => {
      this.note(`超时：${ms} 毫秒的一步过了 ${RAPFI_MS.grace} 毫秒还没回`);
      this.kill();
    }, ms + RAPFI_MS.grace);
  }

  private feed(chunk: string) {
    this.buf += chunk;
    let k: number;
    while ((k = this.buf.indexOf("\n")) >= 0) {
      const line = this.buf.slice(0, k).replace(/\r$/, "").trim();
      this.buf = this.buf.slice(k + 1);
      if (line) this.line(line);
    }
    // Rapfi 可以只回 CR（协议许可）：一大段没有 LF 时按 CR 切
    if (this.buf.includes("\r")) {
      const parts = this.buf.split("\r");
      this.buf = parts.pop() ?? "";
      for (const p of parts) if (p.trim()) this.line(p.trim());
    }
    if (this.buf.length > 64_000) this.buf = "";
  }

  private line(line: string) {
    // INFO 行太多，不进 tail
    if (!line.startsWith("INFO ")) this.note(line);
    const job = this.job;
    if (/^ERROR\b/i.test(line)) {
      this.lastError = line.slice(6, 166);
      // 算着的时候出错（局面不对、读不出网络）：这一步失败，进程收掉（重起时干净）
      if (job) this.die(new GomocupError("error", line.slice(0, 160)));
      return;
    }
    for (const w of [...this.waiters])
      if (w.match(line)) {
        this.timers.clear(w.timer);
        this.waiters = this.waiters.filter((x) => x !== w);
        w.resolve(line);
      }
    if (!job) return;
    if (line.startsWith("INFO ")) {
      job.lines.push(line);
      // 只留最近的（一层一个候选十来行，几千行足够）
      if (job.lines.length > 4000) job.lines.splice(0, 2000);
    } else if (isMoveLine(line) || /^UNKNOWN\b/i.test(line)) {
      this.timers.clear(job.timer);
      this.job = null;
      if (job.stopped) job.reject(new GomocupError("stopped", "取消了"));
      else if (!isMoveLine(line)) job.reject(new GomocupError("nomove", `引擎不认：${line.slice(0, 120)}`));
      else job.resolve(job.lines);
      this.next();
    }
  }

  private wait(match: (l: string) => boolean, ms: number, why: () => string): Promise<string> {
    return new Promise((resolve, reject) => {
      const w: Waiter = { match, resolve, reject, timer: null };
      w.timer = this.timers.set(() => {
        this.waiters = this.waiters.filter((x) => x !== w);
        reject(new GomocupError("timeout", why()));
      }, ms);
      this.waiters.push(w);
    });
  }

  private send(s: string) {
    if (this.dead || !this.child?.stdin) return;
    try {
      this.child.stdin.write(`${s}\n`);
    } catch {
      /* 进程没了：exit 那边会收尾 */
    }
  }

  private note(s: string) {
    for (const l of s.split(/\r?\n/)) if (l.trim()) this.tail.push(l.trim().slice(0, 200));
    if (this.tail.length > 20) this.tail.splice(0, this.tail.length - 20);
  }

  private die(e: GomocupError) {
    if (this.dead) return;
    this.dead = true;
    for (const w of this.waiters.splice(0)) {
      this.timers.clear(w.timer);
      w.reject(e);
    }
    if (this.job) {
      this.timers.clear(this.job.timer);
      this.job.reject(e);
      this.job = null;
    }
    for (const j of this.queue.splice(0)) j.reject(e);
    if (e.code !== "exit") {
      try {
        this.child?.kill();
      } catch {
        /* 已经没了 */
      }
    }
  }
}

// ── 设置和状态 ─────────────────────────────

export interface RapfiConfig {
  /** 开着「用 Rapfi」（关着就跟没装一样）。 */
  on: boolean;
  /** 程序的完整路径（config.toml 和网络文件放在程序旁边，Rapfi 自己找）。 */
  path: string;
}
export const defaultRapfiConfig = (): RapfiConfig => ({ on: true, path: "" });

/** 读设置文件里的那一份（不对的项用默认）。 */
export function cleanRapfiConfig(raw: unknown): RapfiConfig {
  const d = defaultRapfiConfig();
  if (!raw || typeof raw !== "object") return d;
  const r = raw as Record<string, unknown>;
  return {
    on: typeof r.on === "boolean" ? r.on : d.on,
    path: typeof r.path === "string" ? r.path.trim().slice(0, 400) : d.path,
  };
}

/** 状态（给页面），和象棋那边一样：none 没填、off 关着、idle 填了还没起、checking、ok、error。 */
export type RapfiState =
  | { kind: "none" }
  | { kind: "off" }
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "ok"; name: string; version: string }
  | { kind: "error"; note: string; fallback?: boolean };

/** 程序名像不像 Rapfi（发布包里是 pbrain-rapfi-…；自己编的叫 rapfi）。 */
const RAPFI_NAME = /^(pbrain-)?rapfi[\w.-]*?(\.exe)?$/i;

/**
 * 常见位置里找一下（PATH 里的、下载文件夹、C:\Rapfi 这类）；回找到的完整路径（最多 5 个）。
 * 发布包里程序按 CPU 分好几个（avx2、avx512…），名字说不准，所以列目录、按名字认；list 读不了的目录回空。
 */
export function findRapfi(o: {
  platform: string;
  env: Record<string, string | undefined>;
  list: (dir: string) => string[];
  isFile: (p: string) => boolean;
  join: (...p: string[]) => string;
}): string[] {
  const win = o.platform === "win32";
  const dirs: string[] = [];
  const pathVar = o.env.PATH ?? o.env.Path ?? "";
  for (const d of pathVar.split(win ? ";" : ":")) if (d.trim()) dirs.push(d.trim());
  const home = o.env.USERPROFILE ?? o.env.HOME ?? "";
  const bases = win
    ? [home && o.join(home, "Downloads"), home && o.join(home, "Desktop"), "C:\\", "D:\\", o.env.LOCALAPPDATA && o.join(o.env.LOCALAPPDATA, "Programs"), o.env.ProgramFiles].filter(Boolean)
    : [home && o.join(home, "Downloads"), home && o.join(home, "bin"), "/usr/local/bin", "/opt"].filter(Boolean);
  for (const b of bases as string[]) for (const sub of ["Rapfi", "rapfi", "Rapfi-engine"]) dirs.push(o.join(b, sub));
  const out: string[] = [];
  for (const d of dirs) {
    let names: string[];
    try {
      names = o.list(d);
    } catch {
      continue;
    }
    // avx2 的放前面（最常见、快），别的按名字
    const hits = names.filter((n) => RAPFI_NAME.test(n) && (!win || /\.exe$/i.test(n))).sort((a, b) => Number(/avx2/i.test(b)) - Number(/avx2/i.test(a)) || a.localeCompare(b));
    for (const n of hits) {
      const p = o.join(d, n);
      if (!out.includes(p) && o.isFile(p)) out.push(p);
      if (out.length >= 5) return out;
    }
  }
  return out;
}

export interface RapfiRequest {
  /** 这一局的着法（格子号，第一手是黑）：算这之后的局面。 */
  moves: number[];
  renju: boolean;
  ms?: number;
}

export interface RapfiDeps {
  spawn: SpawnFn;
  timers?: Timers;
  platform: string;
  isFile: (p: string) => boolean;
  dirname: (p: string) => string;
  cpus: number;
  log?: (text: string) => void;
  onState?: (s: RapfiState) => void;
}

/** 插件里那一个 Rapfi：用到时起，坏了重起一次，再坏退回自带引擎；没用 5 分钟就关。 */
export class RapfiManager {
  config: RapfiConfig = defaultRapfiConfig();
  state: RapfiState = { kind: "none" };
  private engine: GomocupEngine | null = null;
  private starting: Promise<GomocupEngine> | null = null;
  private idle: unknown = null;
  private timers: Timers;
  private fails = 0;
  private epoch = 0;

  constructor(private d: RapfiDeps) {
    this.timers = d.timers ?? realTimers;
  }

  /** 填了路径还没检查过（开五子棋局、进复盘时检查一遍）。 */
  wake(): void {
    if (this.state.kind === "idle") void this.check();
  }

  get usable(): boolean {
    return this.state.kind === "ok";
  }

  private set(s: RapfiState) {
    this.state = s;
    this.d.onState?.(s);
  }

  /** 换设置；check 为 true 时马上起一次看看。 */
  async configure(c: RapfiConfig, check = true): Promise<RapfiState> {
    const changed = c.path !== this.config.path;
    this.config = c;
    if (changed || !c.on) this.shutdown();
    if (!c.path) {
      this.set({ kind: "none" });
      return this.state;
    }
    if (!c.on) {
      this.set({ kind: "off" });
      return this.state;
    }
    if (!check) {
      if (changed || (this.state.kind !== "ok" && this.state.kind !== "checking")) this.set({ kind: "idle" });
      return this.state;
    }
    return this.check();
  }

  /** 检查一遍：路径、起得来、握手、版本。成功了进程留着，5 分钟没用再关。 */
  async check(): Promise<RapfiState> {
    const bad = pathProblem(this.config.path, { platform: this.d.platform, isFile: this.d.isFile });
    if (bad) {
      this.set({ kind: "error", note: bad });
      return this.state;
    }
    this.shutdown();
    this.fails = 0;
    this.set({ kind: "checking" });
    const ep = this.epoch;
    try {
      const e = await this.ensure();
      if (ep !== this.epoch) return this.state;
      this.set({ kind: "ok", name: e.id?.name ?? "Gomocup 引擎", version: e.id?.version ?? "" });
    } catch (e) {
      if (ep !== this.epoch) return this.state;
      this.set({ kind: "error", note: (e as Error).message });
    }
    return this.state;
  }

  /** 算一个局面；用不了、出错了回 null（页面用自带引擎）。 */
  async analyze(req: RapfiRequest): Promise<{ raw: GmRaw; engine: string } | null> {
    if (!this.usable || !movesOk(req.moves) || req.moves.length >= 225) return null;
    const taken = new Set(req.moves);
    const ms = req.ms ?? RAPFI_MOVE_MS;
    for (let attempt = 0; attempt < 2; attempt++) {
      const ep = this.epoch;
      try {
        const e = await this.ensure();
        const lines = await e.go({ moves: req.moves, renju: req.renju, ms, nbest: RAPFI_NBEST });
        if (ep !== this.epoch) return null;
        this.touch();
        const raw = rawOfPvs(collectPvs(lines), (i) => !taken.has(i));
        if (!raw) {
          this.d.log?.("Rapfi 这一步没给出能用的分析，这一步用自带的");
          return null;
        }
        this.fails = 0;
        return { raw, engine: this.engineName() };
      } catch (err) {
        const ge = err as GomocupError;
        if (ge.code === "stopped" || ep !== this.epoch) return null;
        this.fails++;
        this.d.log?.(`Rapfi 出错了：${ge.message}${this.engine?.tail.length ? `；最后几行：${this.engine.tail.slice(-3).join(" | ")}` : ""}`);
        this.drop();
        if (this.fails >= 2) {
          this.set({ kind: "error", note: `Rapfi 出错了（${ge.message}），先用自带的`, fallback: true });
          return null;
        }
      }
    }
    return null;
  }

  /** 页面取消了（离开复盘、换一手）：停掉正在算的。 */
  cancel() {
    this.engine?.stopAll();
  }

  /** 关小窗、全屏、关插件时：结束进程（END，2 秒不退就杀）。 */
  shutdown() {
    this.epoch++;
    if (this.idle) this.timers.clear(this.idle);
    this.idle = null;
    this.engine?.quit();
    this.engine = null;
    this.starting = null;
  }

  private engineName(): string {
    const s = this.state;
    return s.kind === "ok" ? s.name : "Rapfi";
  }

  private drop() {
    this.engine?.kill();
    this.engine = null;
    this.starting = null;
  }

  private touch() {
    if (this.idle) this.timers.clear(this.idle);
    this.idle = this.timers.set(() => {
      this.idle = null;
      this.engine?.quit();
      this.engine = null;
      this.starting = null;
    }, RAPFI_MS.idle);
  }

  private ensure(): Promise<GomocupEngine> {
    if (this.engine && !this.engine.dead) return Promise.resolve(this.engine);
    if (this.starting) return this.starting;
    const e = new GomocupEngine({
      exe: this.config.path,
      cwd: this.d.dirname(this.config.path),
      threads: Math.max(1, Math.min(4, this.d.cpus - 2)),
      hashMb: 128,
      spawn: this.d.spawn,
      timers: this.timers,
    });
    const ep = this.epoch;
    this.starting = e
      .start()
      .then(() => {
        if (ep !== this.epoch) {
          e.quit();
          throw new GomocupError("stopped", "取消了");
        }
        this.engine = e;
        this.starting = null;
        this.touch();
        return e;
      })
      .catch((err) => {
        if (ep === this.epoch) this.starting = null;
        throw err;
      });
    return this.starting;
  }
}
