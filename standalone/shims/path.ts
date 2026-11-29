// 打包单独运行版时 node:path 换成这个：/ 分隔的路径（内存文件系统里的路径都是 /board-games/... 这样的；反斜杠也当 /）。
import { normalize as norm } from "../memfs.js";

export const sep = "/";
export const delimiter = ":";

const slash = (p: string) => String(p).replace(/\\/g, "/");

export function isAbsolute(p: string): boolean {
  return slash(p).startsWith("/");
}
export function normalize(p: string): string {
  const n = norm(p);
  return isAbsolute(p) ? n : n.slice(1) || ".";
}
export function join(...parts: string[]): string {
  return normalize(parts.filter((s) => s !== "").join("/")) || ".";
}
export function resolve(...parts: string[]): string {
  let out = "";
  for (const s of parts) out = isAbsolute(s) ? s : out ? `${out}/${s}` : s;
  return norm(out || "/");
}
export function dirname(p: string): string {
  const s = slash(p).replace(/\/+$/, "");
  const i = s.lastIndexOf("/");
  if (i < 0) return ".";
  return i === 0 ? "/" : s.slice(0, i);
}
export function basename(p: string, ext?: string): string {
  const s = slash(p).replace(/\/+$/, "");
  const b = s.slice(s.lastIndexOf("/") + 1);
  return ext && b.endsWith(ext) && b !== ext ? b.slice(0, -ext.length) : b;
}
export function extname(p: string): string {
  const b = basename(p);
  const i = b.lastIndexOf(".");
  return i <= 0 ? "" : b.slice(i);
}

const path = { sep, delimiter, normalize, join, isAbsolute, resolve, dirname, basename, extname };
export const posix = path;
export default path;
