// 按这次的改动挑页面测试（*.dom.test.ts）：查 test/dom-map/map.json（build.mjs 生成：每个页面测试用到了 web/ 的哪些函数、哪些 CSS 规则）。
//   node test/dom-map/pick.mjs                 和 origin/DEV 的分叉点比（没有就 DEV、main），连没提交的、没跟踪的一起算
//   node test/dom-map/pick.mjs --base <提交>    和别的提交比
//   node test/dom-map/pick.mjs --run           挑完就跑（LANG=C.UTF-8；别的会话在跑浏览器时 1 个 worker，不然 2 个）
//   node test/dom-map/pick.mjs --list          只打文件名（一行一个，给别的脚本用）
// 怎么挑：
//   - web/ 的 js：改到的那几行在哪个函数里（最里层），表里跑到过这个函数的测试；新函数表里没有，往外层找；
//     改在模块顶层（常量、import）的，用到过这个文件里任何一个函数的测试。表里有、没有测试跑到的函数，说一声「没测到」。
//   - web/ 的 css：改到的规则（按选择器），表里用到过这条规则的测试；改在规则外面的，用到过这个文件的测试。
//   - 只改了注释、空行的块不算。.d.ts 不算。web/ 里别的文件（index.html、字体、图）：全套。
//   - 页面测试文件自己、它 import 到的文件（dom-setup、launch.mjs、src/journey.ts……，顺着 import 找）：那几个测试。
//   - src/、standalone/：standalone.dom（单独运行版把后台一起打进去了）。
// 表旧了也大多对得上（存的是函数名、选择器，不是行号）；跑全套页面测试时用 build.mjs 跑，表跟着重做（docs/testing.md）。
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { cpus } from "node:os";
import { dirname, join, normalize, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cssBlocks, jsBlocks, jsKeyContaining, lineOffsets } from "./keys.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8", maxBuffer: 64 << 20 });
const has = (o, k) => !!o && Object.hasOwn(o, k);

/** 和谁比：--base，没给就 origin/DEV → DEV → main 的分叉点。 */
export function baseRef(given) {
  if (given) return git("rev-parse", given).trim();
  for (const r of ["origin/DEV", "DEV", "origin/main", "main"]) {
    try {
      return git("merge-base", "HEAD", r).trim();
    } catch {
      // 没有这个分支
    }
  }
  return git("rev-parse", "HEAD").trim();
}

/** 改了的文件（和 base 比，含没提交的）+ 没跟踪的。回 [{ file, hunks: [{ start, count, lines: [被删和新加的行] }] | null }]，null 表示新文件 / 整个算改了。 */
export function changes(base) {
  const out = new Map();
  const diff = git("diff", "-U0", "--no-color", "--no-renames", base, "--");
  let cur = null;
  let hunk = null;
  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ")) {
      cur = null;
      hunk = null;
      continue;
    }
    if (line.startsWith("+++ ")) {
      const p = line.slice(4).trim();
      if (p === "/dev/null") continue;
      cur = p.replace(/^b\//, "");
      if (!Array.isArray(out.get(cur))) out.set(cur, []);
      continue;
    }
    if (line.startsWith("--- ")) {
      const p = line.slice(4).trim();
      if (p !== "/dev/null") {
        const f = p.replace(/^a\//, "");
        if (!out.has(f)) out.set(f, "deleted");
      }
      continue;
    }
    const m = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (m && cur) {
      hunk = { start: Number(m[1]), count: m[2] === undefined ? 1 : Number(m[2]), lines: [] };
      out.get(cur).push(hunk);
      continue;
    }
    if (hunk && (line.startsWith("+") || line.startsWith("-"))) hunk.lines.push(line.slice(1));
  }
  // 删掉的文件：只有 "--- a/…"，记成 "deleted"（下面当整个文件改了）；新加的文件的 hunk 从第 1 行起，照常算
  for (const f of git("ls-files", "--others", "--exclude-standard").split("\n").filter(Boolean)) out.set(f, null);
  return [...out.entries()].map(([file, hunks]) => ({ file, hunks: hunks === "deleted" ? null : hunks }));
}

const trivialJs = (l) => /^\s*(\/\/.*|\/?\*.*|\*\/\s*)?$/.test(l);
const trivialCss = (l) => /^\s*(\/\*.*|\*.*|.*\*\/\s*)?$/.test(l);

/** 页面测试文件 → 它顺着相对 import 用到的文件（仓库里的相对路径）。 */
export function importsOf(testFile) {
  const seen = new Set();
  const visit = (abs) => {
    const rel = relative(root, abs).replace(/\\/g, "/");
    if (seen.has(rel) || !existsSync(abs)) return;
    seen.add(rel);
    const src = readFileSync(abs, "utf8");
    for (const m of src.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)["'](\.{1,2}\/[^"']+)["']/g)) {
      let p = resolve(dirname(abs), m[1]);
      if (!existsSync(p) && p.endsWith(".js") && existsSync(p.slice(0, -3) + ".ts")) p = p.slice(0, -3) + ".ts";
      visit(p);
    }
  };
  visit(join(root, testFile));
  seen.delete(testFile);
  return seen;
}

/** 挑：回 { picks: Map<测试文件, Set<为什么>>, notes: [] }。 */
export function pick(changed, map = loadMap()) {
  const picks = new Map();
  const notes = [];
  const allTests = readdirSync(join(root, "test")).filter((f) => f.endsWith(".dom.test.ts")).sort();
  const add = (tests, why) => {
    for (const t of tests) {
      if (!allTests.includes(t)) continue;
      if (!picks.has(t)) picks.set(t, new Set());
      picks.get(t).add(why);
    }
  };
  const byIdx = (idx) => idx.map((i) => map.tests[i]);
  const fileLevel = (kind, file) => {
    const keys = map?.[kind]?.[file];
    if (!keys) return [];
    return [...new Set(Object.values(keys).flat())].map((i) => map.tests[i]);
  };
  const importers = new Map(allTests.map((t) => [t, importsOf(`test/${t}`)]));

  for (const { file, hunks } of changed) {
    const base = file.split("/").pop();
    if (file.startsWith("test/") && base.endsWith(".dom.test.ts")) {
      add([base], "改了这个测试");
      continue;
    }
    for (const [t, imps] of importers) if (imps.has(file)) add([t], `import 了 ${file}`);
    if (file.startsWith("src/") || file.startsWith("standalone/")) add(["standalone.dom.test.ts"], `${file}（单独运行版把后台打进去了）`);
    if (!file.startsWith("web/") || file.endsWith(".d.ts")) continue;
    const wf = file.slice(4);
    const kind = wf.endsWith(".js") ? "js" : wf.endsWith(".css") ? "css" : null;
    if (!kind) {
      add(allTests, `${file}（整页都用）`);
      continue;
    }
    if (!map) {
      add(allTests, `${file}（没有 test/dom-map/map.json）`);
      continue;
    }
    const keys = map[kind][wf];
    if (!keys) {
      notes.push(`${file}：表里没有这个文件（新文件？它被哪个改过的文件用到，就跟着那个挑）`);
      continue;
    }
    if (!hunks) {
      add(fileLevel(kind, wf), `${file}（整个文件）`);
      continue;
    }
    const abs = join(root, file);
    const src = readFileSync(abs, "utf8");
    const offs = lineOffsets(src);
    const blocks = kind === "js" ? jsBlocks(src) : cssBlocks(src);
    const trivial = kind === "js" ? trivialJs : trivialCss;
    const lines = src.split("\n");
    for (const h of hunks) {
      if (h.lines.every(trivial)) continue;
      // 改到的新行；只删不加的，取删掉的那个位置
      const rows = h.count ? Array.from({ length: h.count }, (_, k) => h.start + k).filter((r) => !trivial(lines[r - 1] ?? "")) : [h.start + 1];
      if (!rows.length) rows.push(h.count ? h.start : h.start + 1);
      const hit = new Set();
      for (const r of rows) {
        const off = offs[Math.min(r, offs.length) - 1] + ((lines[r - 1] ?? "").length - (lines[r - 1] ?? "").trimStart().length);
        if (kind === "js") hit.add(jsKeyContaining(blocks, off) ?? "");
        else {
          const b = blocks.filter((x) => x.start <= off && off < x.end).sort((a, c) => c.start - a.start)[0];
          hit.add(b?.key ?? "");
        }
      }
      for (let key of hit) {
        const where = `${file}:${h.start}`;
        if (key === "") {
          add(fileLevel(kind, wf), `${where} 改在${kind === "js" ? "模块顶层" : "规则外面"}`);
          continue;
        }
        const asked = key;
        while (key && !has(keys, key)) key = kind === "js" ? key.split("/").slice(0, -1).join("/") : "";
        if (!key) {
          add(fileLevel(kind, wf), `${where} ${asked}（表里没有，按整个文件）`);
          continue;
        }
        const ts = byIdx(keys[key]);
        if (!ts.length) notes.push(`${where} ${key}：没有页面测试${kind === "js" ? "跑到这个函数" : "用到这条规则"}`);
        add(ts, `${where} ${key === asked ? key : `${asked} → ${key}`}`);
      }
    }
  }
  return { picks, notes };
}

export function loadMap() {
  const p = join(root, "test", "dom-map", "map.json");
  return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null;
}

/** 别处在跑无头浏览器吗（有就只开 1 个 worker，免得一起超时）。 */
export function browserBusy() {
  try {
    if (process.platform === "win32") return /chrome-headless-shell/i.test(execFileSync("tasklist", ["/FI", "IMAGENAME eq chrome-headless-shell.exe"], { encoding: "utf8" }));
    return spawnSync("pgrep", ["-f", "chrome-headless-shell"]).status === 0;
  } catch {
    return false;
  }
}

export function runDom(files) {
  const workers = browserBusy() ? 1 : cpus().length >= 4 ? 2 : 1;
  console.log(`\n跑 ${files.length} 个页面测试（--maxWorkers=${workers}）…`);
  const r = spawnSync(process.execPath, [join(root, "node_modules", "vitest", "vitest.mjs"), "run", ...files, `--maxWorkers=${workers}`], {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, LANG: "C.UTF-8", LC_ALL: "C.UTF-8" },
  });
  return r.status ?? 1;
}

const isMain = process.argv[1] && normalize(resolve(process.argv[1])) === normalize(fileURLToPath(import.meta.url));
if (isMain) {
  const args = process.argv.slice(2);
  const bi = args.indexOf("--base");
  const base = baseRef(bi >= 0 ? args[bi + 1] : null);
  const map = loadMap();
  const { picks, notes } = pick(changes(base), map);
  const files = [...picks.keys()].sort().map((t) => `test/${t}`);
  if (args.includes("--list")) {
    console.log(files.join("\n"));
    process.exit(0);
  }
  console.log(`和 ${base.slice(0, 9)} 比${map ? `（表：${map.commit}，${map.date}）` : "（没有表：test/dom-map/map.json）"}`);
  if (!files.length) console.log("这次改动不用跑页面测试。");
  for (const t of [...picks.keys()].sort()) {
    const why = [...picks.get(t)];
    console.log(`  ${t}　${why.slice(0, 3).join("；")}${why.length > 3 ? `；……共 ${why.length} 处` : ""}`);
  }
  for (const n of notes) console.log(`  注：${n}`);
  if (files.length) console.log(`\nnode node_modules/vitest/vitest.mjs run ${files.join(" ")}`);
  if (args.includes("--run") && files.length) process.exit(runDom(files));
}
