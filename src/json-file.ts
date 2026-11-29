// 棋缘的文件（docs/board-games/bond.md §3.6）：插件数据目录里的 bond.json、ledger.json。
// 照主线 JsonStore 的规矩（plugins/telegram/src/store.ts 那一份）：先写临时文件再改名；读不出来的改名放到一边（<名>.bad-<时间>）、
// ⚠ 说一行、用默认的；每个文件带 v。

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";

export interface JsonFileOptions<T> {
  path: string;
  /** 每次给一份新的默认值。 */
  fallback: () => T;
  /** 读出来的 JSON → 值；格式不对就抛错（当作读不出来）。 */
  parse: (raw: unknown) => T;
  /** 这个文件是什么（「棋缘」），⚠ 里用。 */
  what: string;
  /** 读不出来、存不了时说一声（⚠）。 */
  report(text: string, hint?: string): void;
  /** 存成了：之前存不了的 ⚠ 去掉。 */
  clear?(): void;
  now?: () => number;
  /** 这份代码认得的版本（文件里的 v），默认 1。文件的 v 比它大：是新版本的棋枰写的，不动它、不存。 */
  version?: number;
}

export class JsonFile<T> {
  /**
   * 这一份现在不能存（存了会盖掉一份没读进来的存档）：「newer」文件是新版本写的（降级、从新版本导入），
   * 「unread」文件在、但读不了（被别的程序占着这类 I/O 错，不是内容坏了）。下次 load() 读成了就解开。
   */
  private hold: "newer" | "unread" | null = null;

  constructor(private readonly o: JsonFileOptions<T>) {}

  get path() {
    return this.o.path;
  }

  /** 为什么现在不存（见 hold）；能存回 null。 */
  get held() {
    return this.hold;
  }

  load(): T {
    this.hold = null;
    if (!existsSync(this.o.path)) return this.o.fallback();
    let text: string;
    try {
      text = readFileSync(this.o.path, "utf8");
    } catch (err) {
      // 读不了不等于坏了：不改名、这一回不存，免得把原来那份盖掉
      this.hold = "unread";
      this.o.report(`${this.o.what}（${basename(this.o.path)}）这会儿读不了，先不记`, err instanceof Error ? err.message : String(err));
      return this.o.fallback();
    }
    try {
      const raw: unknown = JSON.parse(text.replace(/^﻿/, ""));
      const v = typeof raw === "object" && raw !== null ? (raw as { v?: unknown }).v : undefined;
      if (typeof v === "number" && v > (this.o.version ?? 1)) {
        this.hold = "newer";
        this.o.report(`${this.o.what}（${basename(this.o.path)}）是新版本的棋枰存的，先更新棋枰`, "这份没动，也先不记新的");
        return this.o.fallback();
      }
      return this.o.parse(raw);
    } catch {
      // 放到一边：不然下次一存就把它盖掉了
      const aside = `${this.o.path}.bad-${(this.o.now ?? Date.now)()}`;
      try {
        renameSync(this.o.path, aside);
      } catch {
        // 挪不动也照常用默认的
      }
      this.o.report(`${this.o.what}（${basename(this.o.path)}）读不出来，从头开始记`, `原来的放在 ${basename(aside)}`);
      return this.o.fallback();
    }
  }

  save(value: T): boolean {
    if (this.hold) return false;
    const tmp = `${this.o.path}.${process.pid}.tmp`;
    try {
      mkdirSync(dirname(this.o.path), { recursive: true });
      writeFileSync(tmp, JSON.stringify(value));
      renameSync(tmp, this.o.path);
      this.o.clear?.();
      return true;
    } catch (err) {
      rmSync(tmp, { force: true });
      this.o.report(`${this.o.what}存不了：${err instanceof Error ? err.message : String(err)}`, "看看数据文件夹能不能写");
      return false;
    }
  }
}

/**
 * 先写临时文件再改名：写到一半断了（断电、Cirra 被结束）原来那份还在，不会剩半个文件。
 * 胜负、设置、象棋引擎的设置、棋风笔记用（它们的格式比 JsonFile 早，没有 v，所以不走 JsonFile）。存不了照旧抛错。
 */
export function writeJsonAtomic(path: string, value: unknown, space?: number): void {
  const tmp = `${path}.${process.pid}.tmp`;
  try {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(tmp, JSON.stringify(value, null, space));
    renameSync(tmp, path);
  } catch (err) {
    rmSync(tmp, { force: true });
    throw err;
  }
}

/**
 * 读之前先看一眼：文件在、但不是 JSON 的，改名放到一边（<名>.bad-<时间>），回放到哪了；好的、没有的回 null。
 * 给那几个「读不出来就用默认的」的老文件用：不放到一边的话，下一次存就把读不出来的那份盖掉了。
 */
export function asideIfBad(path: string, now: () => number = Date.now): string | null {
  if (!existsSync(path)) return null;
  try {
    JSON.parse(readFileSync(path, "utf8"));
    return null;
  } catch {
    const aside = `${path}.bad-${now()}`;
    try {
      renameSync(path, aside);
    } catch {
      return null;
    }
    return aside;
  }
}

/** 是不是一个对象（不是数组、不是 null）；不是就抛错。 */
export function objectOf(raw: unknown, what = "应该是一个对象"): Record<string, unknown> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new Error(what);
  return raw as Record<string, unknown>;
}

/** 本机日期（YYYY-MM-DD）。 */
export function dayOf(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
