// 单独运行（docs/standalone.md §5.1）：一个同步的内存文件系统。插件后台（src/）用 node:fs 的同步读写存档，
// 打包时 node:fs 换成 shims/fs.ts（就是这里的 vfs）。开页面时从 IndexedDB 整个读进来（load），写的时候先改内存，
// 改了哪些路径交给 onChange（persist.ts 攒一下再存回 IndexedDB）。
//
// 只做棋枰用到的那几样（existsSync、readFileSync、writeFileSync、renameSync、rmSync、mkdirSync、readdirSync、statSync），
// 出错和 Node 一样抛带 code 的错（ENOENT、EEXIST、ENOTDIR、EISDIR、ENOTEMPTY），json-file.ts 那套「读不出来放到一边」才走得对。
// 路径一律是 / 分隔的绝对路径（反斜杠也认，当成 /）。目录不单独存：存回去的只有文件，读进来时按文件的路径补出目录。

export type FileData = string | Uint8Array;
/** 存回去的一条：data 是 null 就是删掉了。 */
export type Change = { path: string; data: FileData | null };

export function fsError(code: string, op: string, path: string): Error & { code: string; path: string; syscall: string } {
  const e = new Error(`${code}: ${op} '${path}'`) as Error & { code: string; path: string; syscall: string; errno: number };
  e.code = code;
  e.path = path;
  e.syscall = op;
  e.errno = -1;
  return e;
}

/** 规整成 /a/b 的样子：反斜杠当 /，去掉 . 和多余的 /，.. 往上一层（到根就停）。 */
export function normalize(p: string): string {
  const parts: string[] = [];
  for (const seg of String(p).replace(/\\/g, "/").split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return "/" + parts.join("/");
}

const parentOf = (p: string) => {
  const i = p.lastIndexOf("/");
  return i <= 0 ? "/" : p.slice(0, i);
};
const nameOf = (p: string) => p.slice(p.lastIndexOf("/") + 1);

export interface Dirent {
  name: string;
  isFile(): boolean;
  isDirectory(): boolean;
}
export interface Stats {
  size: number;
  mtimeMs: number;
  mtime: Date;
  isFile(): boolean;
  isDirectory(): boolean;
}

type Entry = { data: FileData; mtime: number };

export class MemFs {
  private files = new Map<string, Entry>();
  private dirs = new Set<string>(["/"]);
  private listeners = new Set<(c: Change) => void>();
  /** 修改时间用的钟（测试换）。 */
  now: () => number = () => Date.now();

  /** 整个换成这些文件（开页面时从 IndexedDB 读进来的）；不叫 onChange。 */
  load(entries: Iterable<[string, FileData]>): void {
    this.files.clear();
    this.dirs = new Set(["/"]);
    for (const [path, data] of entries) {
      const p = normalize(path);
      if (p === "/") continue;
      this.addParents(p);
      this.files.set(p, { data, mtime: this.now() });
    }
  }

  /** 现在的所有文件（路径 → 内容）。 */
  snapshot(): [string, FileData][] {
    return [...this.files].map(([p, e]) => [p, e.data]);
  }

  /** 改了一个文件（写了、删了、挪走了、挪来了）就叫一次。回取消的。 */
  onChange(fn: (c: Change) => void): () => void {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  private emit(path: string, data: FileData | null) {
    for (const fn of this.listeners) fn({ path, data });
  }

  private addParents(p: string) {
    for (let d = parentOf(p); !this.dirs.has(d); d = parentOf(d)) this.dirs.add(d);
  }

  existsSync(path: string): boolean {
    const p = normalize(path);
    return this.files.has(p) || this.dirs.has(p);
  }

  readFileSync(path: string, enc?: string | { encoding?: string | null } | null): FileData {
    const p = normalize(path);
    const f = this.files.get(p);
    if (!f) throw fsError(this.dirs.has(p) ? "EISDIR" : "ENOENT", "open", String(path));
    const encoding = typeof enc === "string" ? enc : enc?.encoding;
    if (encoding) return typeof f.data === "string" ? f.data : new TextDecoder().decode(f.data);
    return typeof f.data === "string" ? new TextEncoder().encode(f.data) : f.data;
  }

  writeFileSync(path: string, data: FileData | ArrayBufferView, _opts?: unknown): void {
    const p = normalize(path);
    if (this.dirs.has(p)) throw fsError("EISDIR", "open", String(path));
    const dir = parentOf(p);
    if (!this.dirs.has(dir)) throw fsError(this.files.has(dir) ? "ENOTDIR" : "ENOENT", "open", String(path));
    const d: FileData = typeof data === "string" ? data : data instanceof Uint8Array ? data.slice() : new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
    this.files.set(p, { data: d, mtime: this.now() });
    this.emit(p, d);
  }

  mkdirSync(path: string, opts?: { recursive?: boolean } | number): string | undefined {
    const p = normalize(path);
    const recursive = typeof opts === "object" && !!opts?.recursive;
    if (this.files.has(p)) throw fsError("EEXIST", "mkdir", String(path));
    if (this.dirs.has(p)) {
      if (recursive) return undefined;
      throw fsError("EEXIST", "mkdir", String(path));
    }
    if (!recursive) {
      if (!this.dirs.has(parentOf(p))) throw fsError("ENOENT", "mkdir", String(path));
      this.dirs.add(p);
      return undefined;
    }
    // 一路往上找到第一个已有的
    const made: string[] = [];
    for (let d = p; !this.dirs.has(d); d = parentOf(d)) {
      if (this.files.has(d)) throw fsError("ENOTDIR", "mkdir", String(path));
      made.push(d);
    }
    for (const d of made) this.dirs.add(d);
    return made.at(-1);
  }

  renameSync(from: string, to: string): void {
    const a = normalize(from);
    const b = normalize(to);
    if (a === b) return;
    const f = this.files.get(a);
    if (f) {
      if (this.dirs.has(b)) throw fsError("EISDIR", "rename", String(to));
      if (!this.dirs.has(parentOf(b))) throw fsError("ENOENT", "rename", String(to));
      this.files.delete(a);
      this.files.set(b, f);
      this.emit(a, null);
      this.emit(b, f.data);
      return;
    }
    if (!this.dirs.has(a)) throw fsError("ENOENT", "rename", String(from));
    // 挪目录（棋枰没用到，照做）：底下的文件、目录一起挪
    if (this.files.has(b) || (this.dirs.has(b) && this.readdirSync(b).length)) throw fsError("ENOTEMPTY", "rename", String(to));
    if (!this.dirs.has(parentOf(b))) throw fsError("ENOENT", "rename", String(to));
    const pre = a + "/";
    for (const d of [...this.dirs]) if (d === a || d.startsWith(pre)) (this.dirs.delete(d), this.dirs.add(b + d.slice(a.length)));
    for (const [p, e] of [...this.files])
      if (p.startsWith(pre)) {
        this.files.delete(p);
        const q = b + p.slice(a.length);
        this.files.set(q, e);
        this.emit(p, null);
        this.emit(q, e.data);
      }
  }

  rmSync(path: string, opts?: { force?: boolean; recursive?: boolean }): void {
    const p = normalize(path);
    if (this.files.delete(p)) return void this.emit(p, null);
    if (!this.dirs.has(p)) {
      if (opts?.force) return;
      throw fsError("ENOENT", "rm", String(path));
    }
    if (!opts?.recursive) throw fsError("ERR_FS_EISDIR", "rm", String(path));
    if (p === "/") throw fsError("EPERM", "rm", String(path));
    const pre = p + "/";
    for (const [f] of [...this.files])
      if (f.startsWith(pre)) {
        this.files.delete(f);
        this.emit(f, null);
      }
    for (const d of [...this.dirs]) if (d === p || d.startsWith(pre)) this.dirs.delete(d);
  }

  readdirSync(path: string, opts?: { withFileTypes?: boolean } | string): (string | Dirent)[] {
    const p = normalize(path);
    if (!this.dirs.has(p)) throw fsError(this.files.has(p) ? "ENOTDIR" : "ENOENT", "scandir", String(path));
    const pre = p === "/" ? "/" : p + "/";
    const names = new Map<string, boolean>();
    for (const f of this.files.keys()) if (f.startsWith(pre) && !f.slice(pre.length).includes("/")) names.set(f.slice(pre.length), false);
    for (const d of this.dirs) if (d !== p && d.startsWith(pre) && !d.slice(pre.length).includes("/")) names.set(d.slice(pre.length), true);
    const sorted = [...names.keys()].sort();
    if (typeof opts === "object" && opts?.withFileTypes)
      return sorted.map((name) => {
        const dir = names.get(name)!;
        return { name, isFile: () => !dir, isDirectory: () => dir };
      });
    return sorted;
  }

  statSync(path: string): Stats {
    const p = normalize(path);
    const f = this.files.get(p);
    if (f) {
      const size = typeof f.data === "string" ? new TextEncoder().encode(f.data).length : f.data.length;
      return { size, mtimeMs: f.mtime, mtime: new Date(f.mtime), isFile: () => true, isDirectory: () => false };
    }
    if (this.dirs.has(p)) return { size: 0, mtimeMs: 0, mtime: new Date(0), isFile: () => false, isDirectory: () => true };
    throw fsError("ENOENT", "stat", String(path));
  }
}

export { nameOf as basenameOf, parentOf as dirnameOf };
