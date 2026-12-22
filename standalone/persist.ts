// 单独运行（docs/standalone.md §5.1）：内存文件系统存回哪里。网页版存 IndexedDB（idbStore）；桌面版（Tauri）存应用数据目录下的
// board-games/ 文件夹（tauriStore，§19）；测试用 memoryStore。
// Saver 听内存文件系统的改动，攒一下（默认 300 毫秒）一次存回去；关页面、切到后台时马上存（flush）。
// 存不了（隐私模式、满了）：改动留在内存里，下一次再试，同时 onError 报一声（页面上出一行小提示）。
// 关页面（pagehide）时 IndexedDB 来不及存完（浏览器拆页面时没写完的就丢了，实测封盘的 seals.json 丢过）：
// 那一刻还没存上的改动同步写进 localStorage 的一条「日记」（Journal），下次开页面先照它补上（replayJournal），存上了再清掉。

import type { Change, FileData, MemFs } from "./memfs.js";

export interface Store {
  /** 存着的所有文件（路径 → 内容）。 */
  loadAll(): Promise<[string, FileData][]>;
  /** 一批改动，一起存（data 是 null 的删掉）。 */
  save(changes: Change[]): Promise<void>;
}

/** 测试用：存在一个 Map 里。fail 设成字符串时 save 抛这个错。 */
export function memoryStore(init: Iterable<[string, FileData]> = []): Store & { map: Map<string, FileData>; fail: string | null; saves: number } {
  const map = new Map(init);
  const s = {
    map,
    fail: null as string | null,
    saves: 0,
    async loadAll() {
      return [...map];
    },
    async save(changes: Change[]) {
      if (s.fail) throw new Error(s.fail);
      s.saves++;
      for (const c of changes) c.data === null ? map.delete(c.path) : map.set(c.path, c.data);
    },
  };
  return s;
}

// IndexedDB 的那几样（tsconfig 不带 DOM 的类型，这里只写用到的）
type Req<T> = { result: T; error: unknown; onsuccess: (() => void) | null; onerror: (() => void) | null };
type ObjStore = { put(v: unknown, k: string): unknown; delete(k: string): unknown; getAll(): Req<unknown[]>; getAllKeys(): Req<string[]> };
type Tx = { objectStore(n: string): ObjStore; oncomplete: (() => void) | null; onerror: (() => void) | null; onabort: (() => void) | null; error: unknown };
type Db = { transaction(n: string, mode: "readonly" | "readwrite"): Tx; objectStoreNames: { contains(n: string): boolean }; createObjectStore(n: string): unknown; close(): void };
type Idb = { open(name: string, version: number): Req<Db> & { onupgradeneeded: (() => void) | null; onblocked: (() => void) | null } };

/** 打网页版时 standalone/build.mjs 换成 "main" 或 "dev"；测试、别的地方没有它，当正式版。 */
declare const QIPING_CHANNEL: string | undefined;
/** 存档的库名：预览版（和正式版在同一个站上）另用一个，两版的存档互不碰。 */
export const idbNameFor = (channel: string | undefined) => (channel === "dev" ? "qiping-standalone-dev" : "qiping-standalone");
export const IDB_NAME = idbNameFor(typeof QIPING_CHANNEL === "string" ? QIPING_CHANNEL : undefined);
const STORE = "files";

/** 网页版：IndexedDB 里一个库（qiping-standalone）、一张表（files），键是路径。 */
export function idbStore(name = IDB_NAME, idb: Idb | undefined = (globalThis as { indexedDB?: Idb }).indexedDB): Store {
  let db: Promise<Db> | null = null;
  const open = () =>
    (db ??= new Promise<Db>((resolve, reject) => {
      if (!idb) return reject(new Error("这个浏览器没有 IndexedDB"));
      const req = idb.open(name, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error("IndexedDB 打不开"));
      req.onblocked = () => reject(new Error("IndexedDB 被别的页面占着"));
    }).catch((e) => {
      db = null;
      throw e;
    }));
  const done = (tx: Tx) =>
    new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error ?? new Error("IndexedDB 没存上"));
    });
  const ask = <T>(r: Req<T>) =>
    new Promise<T>((resolve, reject) => {
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  return {
    async loadAll() {
      const d = await open();
      const s = d.transaction(STORE, "readonly").objectStore(STORE);
      const [keys, values] = await Promise.all([ask(s.getAllKeys()), ask(s.getAll())]);
      return keys.map((k, i) => [String(k), values[i] as FileData]);
    },
    async save(changes) {
      if (!changes.length) return;
      const d = await open();
      const tx = d.transaction(STORE, "readwrite");
      const s = tx.objectStore(STORE);
      for (const c of changes) c.data === null ? s.delete(c.path) : s.put(c.data, c.path);
      await done(tx);
    },
  };
}

// ── 桌面版（Tauri，docs/standalone.md §19）：存进应用数据目录下的 board-games/ ──
// 壳（standalone/tauri/src/saves.rs）给两个命令：saves_load 整个读出来、saves_write 一批写进去（先写临时文件再换过去）。
// 文件夹里的路径、文件名、格式和 Cirra 的 plugin-data\qiping\ 里一样：内存文件系统里的 /board-games/x.json
// 就是文件夹里的 x.json，两边能直接拷来拷去。/board-games/ 以外的路径（不该有）不存。

/** Tauri 的 invoke（页面上是 window.__TAURI__.core.invoke；测试换成假的）。 */
export type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
type TauriFile = { path: string; text?: string; bytes?: number[] };

export const TAURI_ROOT = "/board-games/";

/** 在 Tauri 的窗口里（壳打开的页面）吗。页面上 withGlobalTauri 给了 window.__TAURI__。 */
export function isTauri(g: unknown = globalThis): boolean {
  return typeof (g as { __TAURI__?: { core?: { invoke?: unknown } } }).__TAURI__?.core?.invoke === "function";
}

function tauriInvoke(): Invoke {
  const inv = (globalThis as { __TAURI__?: { core?: { invoke?: Invoke } } }).__TAURI__?.core?.invoke;
  if (!inv) throw new Error("不在桌面版里（没有 window.__TAURI__）");
  return inv;
}

/** 桌面版：存档文件夹（应用数据目录下的 board-games/）。dir 是读过一次以后那个文件夹在哪（出错时告诉你）。 */
export function tauriStore(invoke: Invoke = (cmd, args) => tauriInvoke()(cmd, args)): Store & { dir: string | null } {
  const s = {
    dir: null as string | null,
    async loadAll(): Promise<[string, FileData][]> {
      const r = (await invoke("saves_load")) as { dir?: string; files?: TauriFile[] };
      s.dir = r?.dir ?? null;
      return (r?.files ?? []).map((f) => [TAURI_ROOT + f.path, f.text ?? Uint8Array.from(f.bytes ?? [])]);
    },
    async save(changes: Change[]) {
      const out = changes
        .filter((c) => c.path.startsWith(TAURI_ROOT) && c.path.length > TAURI_ROOT.length)
        .map((c) => {
          const path = c.path.slice(TAURI_ROOT.length);
          if (c.data === null) return { path };
          return typeof c.data === "string" ? { path, text: c.data } : { path, bytes: [...c.data] };
        });
      if (!out.length) return;
      await invoke("saves_write", { changes: out });
    },
  };
  return s;
}

/**
 * 桌面版的「另存为」（src/hand-out.ts 的 SaveAs）：壳的 export_save 弹系统对话框（一个文件选文件，几个文件选文件夹），
 * 写到选的地方；取消了是 null。对话框在壳那边弹，页面给不了路径（docs/standalone.md §19）。
 */
export function tauriSaveAs(invoke: Invoke = (cmd, args) => tauriInvoke()(cmd, args)) {
  return async (files: [string, string][]): Promise<{ dir: string; names: string[] } | null> => {
    const r = (await invoke("export_save", { files: files.map(([name, text]) => ({ name, text })) })) as { dir?: string; names?: string[] } | null;
    return r ? { dir: String(r.dir ?? ""), names: (r.names ?? []).map(String) } : null;
  };
}

/** 关页面那一刻没存上的改动（同步写，下次开页面补上）。 */
export interface Journal {
  read(): Change[];
  write(changes: Change[]): void;
  clear(): void;
}

type Ls = { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void };
/** 日记在 localStorage 里的键：和库名一样，预览版另用一个（同一个站上 localStorage 也是共用的）。 */
export const JOURNAL_KEY = `${IDB_NAME}-journal`;

/** localStorage 里的一条（只记文字的文件；棋枰的存档都是 JSON）。写不进去（满了、没有 localStorage）就算了。 */
export function localJournal(key = JOURNAL_KEY, ls: Ls | undefined = (globalThis as { localStorage?: Ls }).localStorage): Journal {
  return {
    read() {
      try {
        const v = JSON.parse(ls?.getItem(key) ?? "[]") as unknown;
        return Array.isArray(v) ? v.filter((c): c is Change => !!c && typeof c.path === "string" && (c.data === null || typeof c.data === "string")) : [];
      } catch {
        return [];
      }
    },
    write(changes) {
      try {
        const text = changes.filter((c) => c.data === null || typeof c.data === "string");
        if (text.length) ls?.setItem(key, JSON.stringify(text));
        else ls?.removeItem(key);
      } catch {
        // 满了：只能指望 IndexedDB 那一下来得及
      }
    },
    clear() {
      try {
        ls?.removeItem(key);
      } catch {
        // 没有就没有
      }
    },
  };
}

/** 开页面时：日记里的改动照着补进内存文件系统（Saver 听着，会存回去）。回补了几条。 */
export function replayJournal(fs: Pick<MemFs, "mkdirSync" | "writeFileSync" | "rmSync">, journal: Journal): number {
  const changes = journal.read();
  for (const c of changes) {
    if (c.data === null) fs.rmSync(c.path, { force: true });
    else {
      fs.mkdirSync(c.path.replace(/\/[^/]*$/, "") || "/", { recursive: true });
      fs.writeFileSync(c.path, c.data);
    }
  }
  return changes.length;
}

type StorageManagerLike = { persisted?(): Promise<boolean>; persist?(): Promise<boolean> };
/** 胜负存在这里：它写了一次，就是下完过一局、有东西可丢了。 */
const STATS_FILE = "/board-games/stats.json";

/**
 * 网页版：下完过一局以后请浏览器别自动清存档（不请的话，磁盘紧张、很久没打开时浏览器可以整个清掉）。
 * 不在一打开时就请：有的浏览器会弹框问。每次打开最多请一次；已经答应过的、浏览器没有这个接口的不请；不答应也不出提示。
 */
export function keepStorage(storage: StorageManagerLike | undefined = (globalThis as { navigator?: { storage?: StorageManagerLike } }).navigator?.storage) {
  let asked = false;
  return async (batch: Change[]): Promise<void> => {
    if (asked || !batch.some((c) => c.path === STATS_FILE && c.data !== null)) return;
    asked = true;
    try {
      if (!(await storage?.persisted?.())) await storage?.persist?.();
    } catch {
      // 请不了：照旧存着
    }
  };
}

export class Saver {
  private pending = new Map<string, FileData | null>();
  private inflight: Change[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<void> | null = null;
  private off: () => void;
  private failed = false;

  constructor(
    fs: Pick<MemFs, "onChange">,
    private store: Store,
    private o: { delay?: number; onError?: (e: unknown) => void; onOk?: () => void; onSaved?: (batch: Change[]) => void } = {},
  ) {
    this.off = fs.onChange((c) => {
      this.pending.set(c.path, c.data);
      this.schedule();
    });
  }

  /** 上一次存成了（还没存过也算）。 */
  get ok(): boolean {
    return !this.failed;
  }

  /** 还有没存回去的改动。 */
  get dirty(): boolean {
    return this.pending.size > 0 || this.running !== null;
  }

  private schedule() {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, this.o.delay ?? 300);
  }

  /** 马上存（关页面、切到后台时）。正在存的那一批存完再存这一批。 */
  async flush(): Promise<void> {
    if (this.timer) (clearTimeout(this.timer), (this.timer = null));
    while (this.running) await this.running;
    if (!this.pending.size) return;
    const batch = [...this.pending].map(([path, data]) => ({ path, data }));
    this.pending.clear();
    this.inflight = batch;
    this.running = this.store.save(batch).then(
      () => {
        this.inflight = [];
        if (this.failed) (this.failed = false), this.o.onOk?.();
        this.o.onSaved?.(batch);
      },
      (e) => {
        this.inflight = [];
        // 没存上的放回去（这期间又改了的以新的为准），过一会儿再试
        for (const c of batch) if (!this.pending.has(c.path)) this.pending.set(c.path, c.data);
        this.failed = true;
        this.o.onError?.(e);
        this.timer = setTimeout(() => {
          this.timer = null;
          void this.flush();
        }, 5000);
      },
    );
    try {
      await this.running;
    } finally {
      this.running = null;
    }
  }

  /** 还没确定存上的改动（正在存的那一批在前，后改的在后）。 */
  unsaved(): Change[] {
    const m = new Map<string, FileData | null>(this.inflight.map((c) => [c.path, c.data]));
    for (const [p, d] of this.pending) m.set(p, d);
    return [...m].map(([path, data]) => ({ path, data }));
  }

  dispose(): void {
    this.off();
    if (this.timer) clearTimeout(this.timer);
  }
}
