// 存档导出、导入（docs/standalone.md §5.2、§16）：Cirra 里和单独运行时同一套。
// 导出：插件数据文件夹里的存档（exports/、backups/、临时文件、读不出来放到一边的 .bad- 不算）打成一个 .json，「路径 → 原文」。
// 导入：先查一遍包，放进 import-pending.json；下次插件起来（activate 最先）才换：现在的整个备份进 backups/<时间>/，再用包里的覆盖。
// 不在跑着的时候换：插件开着时各处的存档都在内存里，换了文件下一次存又盖回去。单独运行的网页版导入后马上重开页面；Cirra 里要重开一次。
// 两边存的是同一套文件（插件 id、文件名、格式都一样），所以两边的存档能互相搬。不合并：导入就是覆盖。

import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const PACK_KIND = "qiping-saves";
export const PENDING = "import-pending.json";
export const BACKUPS = "backups";
/** 备份留最近几份。 */
export const KEEP_BACKUPS = 3;
/** 一个包最多多大、多少个文件（对局记录留最近 200 局，平常几 MB）。 */
export const PACK_LIMITS = { bytes: 40 * 1024 * 1024, files: 5000 } as const;

/** 不算存档的：导出的文件、备份、等着换的包（只看最上一层）。 */
const SKIP_TOP = new Set(["exports", BACKUPS, PENDING]);
/** 存的时候的临时文件、读不出来放到一边的。 */
const skipName = (name: string) => /\.tmp$/.test(name) || /\.bad-\d+$/.test(name);

export interface SavesPack {
  kind: typeof PACK_KIND;
  v: 1;
  plugin: "board-games";
  /** 导出时插件的版本（只是看的）。 */
  version: string;
  at: number;
  /** 相对数据文件夹的路径（/ 分隔）→ 原文。 */
  files: Record<string, string>;
}

/** 数据文件夹里的存档：相对路径 → 原文（按路径排好）。 */
export function collectSaves(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (abs: string, rel: string) => {
    let list: { name: string; isFile(): boolean; isDirectory(): boolean }[];
    try {
      list = readdirSync(abs, { withFileTypes: true }) as never;
    } catch {
      return;
    }
    for (const e of [...list].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (!rel && SKIP_TOP.has(e.name)) continue;
      if (e.isDirectory()) walk(join(abs, e.name), r);
      else if (e.isFile() && !skipName(e.name)) out[r] = String(readFileSync(join(abs, e.name), "utf8"));
    }
  };
  walk(dir, "");
  return out;
}

export function packSaves(dir: string, o: { version: string; now: number }): SavesPack {
  return { kind: PACK_KIND, v: 1, plugin: "board-games", version: o.version, at: o.now, files: collectSaves(dir) };
}

/** 导出的文件名：棋枰存档-<本地日期>.json。 */
export function packName(now: number): string {
  const d = new Date(now);
  return `棋枰存档-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}.json`;
}

/** 包里的路径能不能写：相对、/ 分隔、没有 .. 和空段、不进 exports / backups、不是临时文件。 */
export function safeRel(p: string): boolean {
  if (typeof p !== "string" || !p || p.length > 200) return false;
  if (p.startsWith("/") || p.includes("\\") || p.includes(":") || p.includes("\0")) return false;
  const parts = p.split("/");
  if (parts.some((s) => !s || s === "." || s === "..")) return false;
  if (SKIP_TOP.has(parts[0])) return false;
  return !skipName(parts[parts.length - 1]);
}

/** 查一遍包（从页面来的、等着换的那份）：不对回为什么（给人看的一句）。 */
export function checkPack(text: string): { ok: true; pack: SavesPack } | { ok: false; why: string } {
  if (typeof text !== "string" || !text.trim()) return { ok: false, why: "文件是空的" };
  if (text.length > PACK_LIMITS.bytes) return { ok: false, why: "文件太大了，不像棋枰的存档" };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, why: "不是棋枰导出的存档（读不出来）" };
  }
  const o = raw as Partial<SavesPack> | null;
  if (!o || typeof o !== "object" || o.kind !== PACK_KIND) return { ok: false, why: "不是棋枰导出的存档" };
  if (o.plugin !== "board-games") return { ok: false, why: "这是别的插件的存档" };
  if (o.v !== 1) return { ok: false, why: "存档是新版本的棋枰导出的，先更新棋枰" };
  if (!o.files || typeof o.files !== "object" || Array.isArray(o.files)) return { ok: false, why: "存档里没有文件" };
  const files: Record<string, string> = {};
  const entries = Object.entries(o.files);
  if (entries.length > PACK_LIMITS.files) return { ok: false, why: "存档里的文件太多了" };
  for (const [p, t] of entries) {
    if (!safeRel(p) || typeof t !== "string") return { ok: false, why: `存档里有一个文件不对（${String(p).slice(0, 40)}）` };
    files[p] = t;
  }
  if (!Object.keys(files).length) return { ok: false, why: "存档里没有文件" };
  return { ok: true, pack: { kind: PACK_KIND, v: 1, plugin: "board-games", version: typeof o.version === "string" ? o.version.slice(0, 40) : "", at: typeof o.at === "number" ? o.at : 0, files } };
}

/** 放进等着换的那份（下次插件起来时换）。 */
export function stageImport(dir: string, pack: SavesPack): void {
  mkdirSync(dir, { recursive: true });
  const tmp = join(dir, `${PENDING}.tmp`);
  writeFileSync(tmp, JSON.stringify(pack));
  renameSync(tmp, join(dir, PENDING));
}

const stamp = (now: number) => {
  const d = new Date(now);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

export type ApplyResult = { done: false } | { done: true; files: number; backup: string } | { done: false; bad: string };

/**
 * 插件起来时最先叫：有等着换的那份就换。现在的存档整个备份进 backups/<时间>/（留最近 KEEP_BACKUPS 份），删掉，再写包里的。
 * 包读不出来、不对：改名放到一边（.bad-<时间>），存档不动。
 */
export function applyPendingImport(dir: string, now: number): ApplyResult {
  const pendingPath = join(dir, PENDING);
  if (!existsSync(pendingPath)) return { done: false };
  const checked = checkPack(String(readFileSync(pendingPath, "utf8")));
  if (!checked.ok) {
    renameSync(pendingPath, `${pendingPath}.bad-${now}`);
    return { done: false, bad: checked.why };
  }
  const current = collectSaves(dir);
  const name = stamp(now);
  const backupDir = join(dir, BACKUPS, name);
  for (const [rel, text] of Object.entries(current)) {
    const to = join(backupDir, ...rel.split("/"));
    mkdirSync(join(to, ".."), { recursive: true });
    writeFileSync(to, text);
  }
  for (const rel of Object.keys(current)) rmSync(join(dir, ...rel.split("/")), { force: true });
  for (const [rel, text] of Object.entries(checked.pack.files)) {
    const to = join(dir, ...rel.split("/"));
    mkdirSync(join(to, ".."), { recursive: true });
    writeFileSync(to, text);
  }
  rmSync(pendingPath, { force: true });
  // 旧的备份只留最近几份（名字就是时间，排序即先后）
  try {
    const all = (readdirSync(join(dir, BACKUPS)) as string[]).filter((n) => /^\d{8}-\d{6}$/.test(n)).sort();
    for (const old of all.slice(0, Math.max(0, all.length - KEEP_BACKUPS))) rmSync(join(dir, BACKUPS, old), { recursive: true, force: true });
  } catch {
    // 删不掉旧备份不要紧
  }
  return { done: true, files: Object.keys(checked.pack.files).length, backup: `${BACKUPS}/${name}` };
}
