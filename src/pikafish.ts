// 本机的 Pikafish（docs/xiangqi.md §2.5，X4）：你自己装的象棋引擎，插件只起它、不带它、不下载它。
// 标准输入输出走 UCI（一行一行的文字），不开端口、不经过 shell；程序路径是你在设置里填的（或者「找一下」在 PATH 和几个常见位置找到的）。
//
// UciEngine：一个进程。握手（uci → uciok、setoption、isready → readyok）、一问一答（position + go movetime → info … bestmove）、
//   排队（一次只算一个）、取消（stop）、超时（movetime 加 5 秒没回 bestmove 就杀掉）、退出（quit，2 秒不退就杀掉）。
// PikaManager：插件里只有一个。管设置（路径、网络文件、每步多久、开没开）、状态（没装、检查中、能用、出错）、
//   用到时才起、坏了重起一次、再坏就退回自带引擎（回 null，页面自己算）、5 分钟没用就关、关小窗 / 全屏 / 关插件时关。
// spawn、定时器、文件检查都能换（单测用假的引擎、假的钟）。

import { replay, parseId, parseInfo, positionCmd, rawOf, toUci, type UciInfo } from "./uci.js";
import type { Raw } from "../web/xiangqi-analysis.js";

/** 进程里插件用到的那几样（child_process.spawn 回的东西有这些）。 */
export interface ChildLike {
  stdin: { write(s: string): unknown } | null;
  stdout: { on(ev: "data", fn: (chunk: Buffer | string) => void): unknown } | null;
  stderr?: { on(ev: "data", fn: (chunk: Buffer | string) => void): unknown } | null;
  on(ev: "exit", fn: (code: number | null) => void): unknown;
  on(ev: "error", fn: (e: Error) => void): unknown;
  kill(): unknown;
}
export type SpawnFn = (exe: string, args: string[], opts: { cwd?: string; windowsHide: boolean; stdio: ["pipe", "pipe", "pipe"] }) => ChildLike;
export interface Timers {
  set(fn: () => void, ms: number): unknown;
  clear(h: unknown): void;
}
export const realTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

/** 时间（毫秒）：握手、读网络、一步之外多等多久、quit 以后多久杀、多久没用就关。 */
export const PIKA_MS = { uciok: 10_000, readyok: 20_000, grace: 5_000, quit: 2_000, idle: 5 * 60_000 };
/** 每步分析多久（设置里能选），默认 1 秒；「最强」每步 1 秒。 */
export const PIKA_STEPS = [500, 1000, 2000] as const;
export const PIKA_MOVE_MS = 1000;

export class UciError extends Error {
  constructor(
    readonly code: "spawn" | "exit" | "timeout" | "critical" | "noinfo" | "stopped",
    message: string,
  ) {
    super(message);
  }
}

export interface UciOptions {
  exe: string;
  cwd?: string;
  evalFile?: string;
  threads: number;
  hash: number;
  multipv: number;
  spawn: SpawnFn;
  timers?: Timers;
}

export interface GoRequest {
  startFen: string;
  moves: readonly number[];
  ms: number;
  /** 只算这几步（UCI 的 searchmoves）。 */
  searchmoves?: readonly number[];
}
export interface GoResult {
  infos: UciInfo[];
  bestmove: string | null;
}

type Waiter = { match: (line: string) => boolean; resolve: () => void; reject: (e: UciError) => void; timer: unknown };
type Job = { req: GoRequest; resolve: (r: GoResult) => void; reject: (e: UciError) => void; infos: UciInfo[]; stopped: boolean; timer: unknown };

/** 一个 UCI 进程。 */
export class UciEngine {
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

  constructor(private o: UciOptions) {
    this.timers = o.timers ?? realTimers;
  }

  /** 起进程、握手。失败时进程已经杀掉。 */
  async start(): Promise<{ name: string; version: string }> {
    try {
      this.child = this.o.spawn(this.o.exe, [], { ...(this.o.cwd ? { cwd: this.o.cwd } : {}), windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    } catch (e) {
      this.dead = true;
      throw new UciError("spawn", `起不来：${(e as Error).message}`);
    }
    const child = this.child;
    child.on("error", (e) => this.die(new UciError("spawn", `起不来：${e.message}`)));
    child.on("exit", (code) => this.die(new UciError("exit", `程序退出了（${code ?? "被结束"}）`)));
    child.stdout?.on("data", (c) => this.feed(String(c)));
    child.stderr?.on("data", (c) => this.note(String(c)));
    try {
      const ok = this.wait((l) => l === "uciok", PIKA_MS.uciok, "没回 uciok（不像 UCI 引擎）");
      this.send("uci");
      await ok;
      const set = (name: string, value: string | number) => this.send(`setoption name ${name} value ${value}`);
      if (this.o.evalFile) set("EvalFile", this.o.evalFile);
      set("Threads", this.o.threads);
      set("Hash", this.o.hash);
      set("MultiPV", this.o.multipv);
      set("UCI_ShowWDL", "true");
      const ready = this.wait((l) => l === "readyok", PIKA_MS.readyok, "没回 readyok（网络文件读不出来？）");
      this.send("isready");
      await ready;
    } catch (e) {
      this.kill();
      throw e;
    }
    return this.id ?? { name: "UCI 引擎", version: "" };
  }

  /** 算一个局面（排队）。 */
  go(req: GoRequest): Promise<GoResult> {
    if (this.dead) return Promise.reject(new UciError("exit", "程序已经退出了"));
    return new Promise((resolve, reject) => {
      this.queue.push({ req, resolve, reject, infos: [], stopped: false, timer: null });
      this.next();
    });
  }

  /** 停掉正在算的这一个、扔掉排着的（它们回 stopped）。 */
  stopAll() {
    for (const j of this.queue.splice(0)) j.reject(new UciError("stopped", "取消了"));
    if (this.job && !this.job.stopped) {
      this.job.stopped = true;
      this.send("stop");
    }
  }

  /** 发 quit，2 秒不退就杀掉。 */
  quit() {
    if (this.dead || !this.child) return;
    this.stopAll();
    this.send("quit");
    const t = this.timers.set(() => this.kill(), PIKA_MS.quit);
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
    this.die(new UciError("exit", "结束了"));
  }

  private next() {
    if (this.job || this.dead) return;
    const job = this.queue.shift();
    if (!job) return;
    this.job = job;
    const { req } = job;
    this.send(positionCmd(req.startFen, req.moves));
    this.send(`go movetime ${Math.max(50, Math.round(req.ms))}${req.searchmoves?.length ? ` searchmoves ${req.searchmoves.map(toUci).join(" ")}` : ""}`);
    // movetime 过了 5 秒还没回 bestmove：卡死了，杀掉
    job.timer = this.timers.set(() => {
      this.note(`超时：${req.ms} 毫秒的一步过了 ${PIKA_MS.grace} 毫秒还没回`);
      this.kill();
    }, req.ms + PIKA_MS.grace);
  }

  private feed(chunk: string) {
    this.buf += chunk;
    let k: number;
    while ((k = this.buf.indexOf("\n")) >= 0) {
      const line = this.buf.slice(0, k).replace(/\r$/, "").trim();
      this.buf = this.buf.slice(k + 1);
      if (line) this.line(line);
    }
    // 不换行的一大段（不像引擎）：别一直攒
    if (this.buf.length > 64_000) this.buf = "";
  }

  private line(line: string) {
    this.note(line);
    // 新版 Pikafish 起：FEN、UCI 有错就输出 CRITICAL ERROR 退出；读不出网络也写 ERROR
    if (/CRITICAL ERROR|^info string ERROR|^ERROR/i.test(line)) {
      this.die(new UciError("critical", line.slice(0, 160)));
      return;
    }
    const id = parseId(line);
    if (id) this.id = id;
    for (const w of [...this.waiters])
      if (w.match(line)) {
        this.timers.clear(w.timer);
        this.waiters = this.waiters.filter((x) => x !== w);
        w.resolve();
      }
    const job = this.job;
    if (!job) return;
    if (line.startsWith("info ")) {
      const i = parseInfo(line);
      if (i && i.pv?.length) job.infos.push(i);
      // 只留最近的一些（每层每条一行，几百行就够）
      if (job.infos.length > 600) job.infos.splice(0, 300);
    } else if (line.startsWith("bestmove")) {
      this.timers.clear(job.timer);
      this.job = null;
      const bm = line.split(/\s+/)[1] ?? null;
      if (job.stopped) job.reject(new UciError("stopped", "取消了"));
      else job.resolve({ infos: job.infos, bestmove: bm && bm !== "(none)" ? bm : null });
      this.next();
    }
  }

  private wait(match: (l: string) => boolean, ms: number, why: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const w: Waiter = { match, resolve, reject, timer: null };
      w.timer = this.timers.set(() => {
        this.waiters = this.waiters.filter((x) => x !== w);
        reject(new UciError("timeout", why));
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

  private die(e: UciError) {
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
    // 出错了（不是自己退的）：把进程收掉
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

export interface PikaConfig {
  /** 开着「用 Pikafish」（关着就跟没装一样）。 */
  on: boolean;
  /** 程序的完整路径。 */
  path: string;
  /** 网络文件（.nnue）；空的是用程序旁边那个（Pikafish 默认在程序所在的文件夹找 pikafish.nnue）。 */
  evalFile: string;
  /** 分析每步多久（毫秒）。 */
  ms: number;
}
export const defaultPikaConfig = (): PikaConfig => ({ on: true, path: "", evalFile: "", ms: PIKA_MOVE_MS });

/** 读设置文件里的那一份（不对的项用默认）。 */
export function cleanPikaConfig(raw: unknown): PikaConfig {
  const d = defaultPikaConfig();
  if (!raw || typeof raw !== "object") return d;
  const r = raw as Record<string, unknown>;
  return {
    on: typeof r.on === "boolean" ? r.on : d.on,
    path: typeof r.path === "string" ? r.path.trim().slice(0, 400) : d.path,
    evalFile: typeof r.evalFile === "string" ? r.evalFile.trim().slice(0, 400) : d.evalFile,
    ms: (PIKA_STEPS as readonly number[]).includes(r.ms as number) ? (r.ms as number) : d.ms,
  };
}

/** 状态（给页面）：none 没填路径、off 填了但关着、idle 填了还没起（开象棋局时检查）、checking 在检查、ok 能用、error 用不了（note 说为什么）。 */
export type PikaState =
  | { kind: "none" }
  | { kind: "off" }
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "ok"; name: string; version: string }
  | { kind: "error"; note: string; fallback?: boolean };

/** 路径看着像不像能起的程序：完整路径、在、Windows 上是 .exe（不经过 shell，.bat、.cmd 起不了也不该起）。 */
export function pathProblem(p: string, o: { platform: string; isFile: (p: string) => boolean }): string | null {
  if (!p) return "还没填程序在哪";
  const abs = o.platform === "win32" ? /^[a-zA-Z]:[\\/]|^\\\\/.test(p) : p.startsWith("/");
  if (!abs) return "要写完整的路径（从盘符或者 / 开始）";
  if (o.platform === "win32" && !/\.exe$/i.test(p)) return "Windows 上要选 .exe 文件";
  if (!o.isFile(p)) return "这个位置没有文件";
  return null;
}

/** 常见位置里找一下（PATH 里的、下载文件夹、C:\Pikafish 这类）；回找到的完整路径（最多 5 个）。 */
export function findPikafish(o: { platform: string; env: Record<string, string | undefined>; isFile: (p: string) => boolean; join: (...p: string[]) => string }): string[] {
  const win = o.platform === "win32";
  const names = win
    ? ["pikafish.exe", "pikafish-avx2.exe", "pikafish-bmi2.exe", "pikafish-avx512.exe", "pikafish-sse41-popcnt.exe"]
    : ["pikafish", "pikafish-avx2", "pikafish-bmi2", "pikafish-avx512"];
  const dirs: string[] = [];
  const pathVar = o.env.PATH ?? o.env.Path ?? "";
  for (const d of pathVar.split(win ? ";" : ":")) if (d.trim()) dirs.push(d.trim());
  const home = o.env.USERPROFILE ?? o.env.HOME ?? "";
  const bases = win
    ? [home && o.join(home, "Downloads"), home && o.join(home, "Desktop"), "C:\\", "D:\\", o.env.LOCALAPPDATA && o.join(o.env.LOCALAPPDATA, "Programs"), o.env.ProgramFiles].filter(Boolean)
    : [home && o.join(home, "Downloads"), home && o.join(home, "bin"), "/usr/local/bin", "/opt"].filter(Boolean);
  for (const b of bases as string[]) for (const sub of ["Pikafish", "pikafish"]) dirs.push(o.join(b, sub), o.join(b, sub, win ? "Windows" : "Linux"));
  const out: string[] = [];
  for (const d of dirs)
    for (const n of names) {
      const p = o.join(d, n);
      if (!out.includes(p) && o.isFile(p)) out.push(p);
      if (out.length >= 5) return out;
    }
  return out;
}

export interface PikaRequest {
  startFen: string;
  moves: number[];
  ms?: number;
  /** 「最强」落子：只要能走的最好的一步（还是回 raw，best[0] 就是）。 */
  purpose?: "analyze" | "move";
}

export interface ManagerDeps {
  spawn: SpawnFn;
  timers?: Timers;
  platform: string;
  isFile: (p: string) => boolean;
  dirname: (p: string) => string;
  cpus: number;
  log?: (text: string) => void;
  onState?: (s: PikaState) => void;
}

/** 插件里那一个 Pikafish：用到时起，坏了重起一次，再坏退回自带引擎；没用 5 分钟就关。 */
export class PikaManager {
  config: PikaConfig = defaultPikaConfig();
  state: PikaState = { kind: "none" };
  private engine: UciEngine | null = null;
  private starting: Promise<UciEngine> | null = null;
  private idle: unknown = null;
  private timers: Timers;
  /** 连着出错几次（成功一次清零）；到 2 就不再起，等你在设置里点「检查」。 */
  private fails = 0;
  /** 每次换设置、关掉都加一，晚到的结果对不上就扔掉。 */
  private epoch = 0;

  constructor(private d: ManagerDeps) {
    this.timers = d.timers ?? realTimers;
  }

  /** 填了路径还没检查过（开象棋局时检查一遍）。 */
  wake(): void {
    if (this.state.kind === "idle") void this.check();
  }

  /** 能不能用（页面问分析、「最强」时看这个）。 */
  get usable(): boolean {
    return this.state.kind === "ok";
  }

  private set(s: PikaState) {
    this.state = s;
    this.d.onState?.(s);
  }

  /** 换设置（读文件时、页面改了时）；check 为 true 时马上起一次看看。 */
  async configure(c: PikaConfig, check = true): Promise<PikaState> {
    const changed = c.path !== this.config.path || c.evalFile !== this.config.evalFile;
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

  /** 检查一遍：路径、起得来、握手、版本。成功了进程留着（马上就要用），5 分钟没用再关。 */
  async check(): Promise<PikaState> {
    const bad = pathProblem(this.config.path, { platform: this.d.platform, isFile: this.d.isFile });
    if (bad) {
      this.set({ kind: "error", note: bad });
      return this.state;
    }
    if (this.config.evalFile && !this.d.isFile(this.config.evalFile)) {
      this.set({ kind: "error", note: "网络文件那个位置没有文件" });
      return this.state;
    }
    this.shutdown();
    this.fails = 0;
    this.set({ kind: "checking" });
    const ep = this.epoch;
    try {
      const e = await this.ensure();
      if (ep !== this.epoch) return this.state;
      this.set({ kind: "ok", name: e.id?.name ?? "UCI 引擎", version: e.id?.version ?? "" });
    } catch (e) {
      if (ep !== this.epoch) return this.state;
      this.set({ kind: "error", note: (e as Error).message });
    }
    return this.state;
  }

  /** 算一个局面；用不了、出错了回 null（页面用自带引擎）。legal 是规则许可的着法（§1.3）。 */
  async analyze(req: PikaRequest): Promise<{ raw: Raw; engine: string } | null> {
    if (!this.usable) return null;
    const g = replay(req.startFen, req.moves);
    if (!g) return null;
    const legal = new Set(g.legalMoves());
    if (!legal.size) return null;
    const ms = req.ms ?? this.config.ms;
    for (let attempt = 0; attempt < 2; attempt++) {
      const ep = this.epoch;
      try {
        const e = await this.ensure();
        const res = await e.go({ startFen: g.startFen, moves: req.moves, ms });
        if (ep !== this.epoch) return null;
        this.touch();
        const raw = rawOf(res.infos, legal);
        if (!raw) {
          this.d.log?.(`Pikafish 这一步没给出能用的分析（bestmove ${res.bestmove ?? "无"}），这一步用自带的`);
          return null;
        }
        this.fails = 0;
        return { raw, engine: this.engineName() };
      } catch (err) {
        const ue = err as UciError;
        if (ue.code === "stopped" || ep !== this.epoch) return null;
        this.fails++;
        this.d.log?.(`Pikafish 出错了：${ue.message}${this.engine?.tail.length ? `；最后几行：${this.engine.tail.slice(-3).join(" | ")}` : ""}`);
        this.drop();
        // 坏了重起一次；连着两次就退回自带的，等你在设置里点「检查」
        if (this.fails >= 2) {
          this.set({ kind: "error", note: `Pikafish 出错了（${ue.message}），先用自带的`, fallback: true });
          return null;
        }
      }
    }
    return null;
  }

  /** 页面取消了（悔棋、新局）：停掉正在算的。 */
  cancel() {
    this.engine?.stopAll();
  }

  /** 关小窗、全屏、关插件时：结束进程（quit，2 秒不退就杀）。 */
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
    return s.kind === "ok" ? s.name : "Pikafish";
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
    }, PIKA_MS.idle);
  }

  private ensure(): Promise<UciEngine> {
    if (this.engine && !this.engine.dead) return Promise.resolve(this.engine);
    if (this.starting) return this.starting;
    const e = new UciEngine({
      exe: this.config.path,
      cwd: this.d.dirname(this.config.path),
      ...(this.config.evalFile ? { evalFile: this.config.evalFile } : {}),
      threads: Math.max(1, Math.min(4, this.d.cpus - 2)),
      hash: 128,
      multipv: 3,
      spawn: this.d.spawn,
      timers: this.timers,
    });
    const ep = this.epoch;
    this.starting = e
      .start()
      .then(() => {
        if (ep !== this.epoch) {
          e.quit();
          throw new UciError("stopped", "取消了");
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
