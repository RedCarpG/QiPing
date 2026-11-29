// 打包单独运行版时 node:fs 换成这个（standalone/build.mjs 的 alias）：同一个内存文件系统 vfs（standalone/memfs.ts）。
// 只导出棋枰用到的同步那几样；用到别的会在打包时报「没有导出」，那时再补。
import { MemFs } from "../memfs.js";

export const vfs = new MemFs();

export const existsSync = (p: string) => vfs.existsSync(p);
export const readFileSync = ((p: string, enc?: unknown) => vfs.readFileSync(p, enc as string)) as {
  (p: string, enc: "utf8" | "utf-8" | { encoding: "utf8" | "utf-8" }): string;
  (p: string, enc?: unknown): string | Uint8Array;
};
export const writeFileSync = (p: string, data: string | Uint8Array, opts?: unknown) => vfs.writeFileSync(p, data, opts);
export const mkdirSync = (p: string, opts?: { recursive?: boolean }) => vfs.mkdirSync(p, opts);
export const renameSync = (a: string, b: string) => vfs.renameSync(a, b);
export const rmSync = (p: string, opts?: { force?: boolean; recursive?: boolean }) => vfs.rmSync(p, opts);
export const readdirSync = ((p: string, opts?: unknown) => vfs.readdirSync(p, opts as { withFileTypes?: boolean })) as {
  (p: string, opts: { withFileTypes: true }): import("../memfs.js").Dirent[];
  (p: string, opts?: unknown): string[];
};
export const statSync = (p: string) => vfs.statSync(p);

export default { existsSync, readFileSync, writeFileSync, mkdirSync, renameSync, rmSync, readdirSync, statSync };
