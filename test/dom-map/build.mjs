// 重做「页面测试用到了 web/ 的哪些地方」那张表（test/dom-map/map.json），给 pick.mjs 按改动挑页面测试用。
//   node test/dom-map/build.mjs                    跑全套页面测试（带覆盖率），整张表重写
//   node test/dom-map/build.mjs test/pause.dom.test.ts …   只重跑这几个文件，表里别的文件留着
//   node test/dom-map/build.mjs --from <目录>       不跑测试，只拿已有的覆盖率文件（QIPING_DOM_MAP 写的）重新汇总
//   --workers N（默认：4 核以上 2，否则 1）；QIPING_DOM_MAP_KEEP=1 时跑完不删覆盖率文件（以后 --from 重新汇总）
// 什么时候重做：隔几个版本一次，后台跑，表一起提交。覆盖率让页面慢约 2.5 倍，几条卡时间的测试会超时——过没过以平常跑的为准，这里只要「用到了哪些地方」。
// 表里存的是函数名 / 选择器（keys.mjs），不是行号：改了别处，表照样对得上；新加的函数表里没有，pick.mjs 往外层找。
// 测试挂了照样记（用到了哪些地方和过没过无关），挂了的在最后列出来。
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { cpus, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cssBlocks, cssKeysOverlapping, jsBlocks, jsKeyAt } from "./keys.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const mapFile = join(root, "test", "dom-map", "map.json");
const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  if (i < 0) return null;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const from = opt("--from");
const workers = Number(opt("--workers") ?? (cpus().length >= 4 ? 2 : 1));
const only = args.map((a) => a.replace(/\\/g, "/").replace(/^\.\//, ""));
const allTests = readdirSync(join(root, "test")).filter((f) => f.endsWith(".dom.test.ts")).sort();

let raw = from;
let failed = [];
if (!raw) {
  raw = mkdtempSync(join(tmpdir(), "qiping-dom-map-"));
  const files = only.length ? only : allTests.map((f) => `test/${f}`);
  console.log(`跑 ${files.length} 个页面测试文件（带覆盖率，--maxWorkers=${workers}）…`);
  const r = spawnSync(
    process.execPath,
    [join(root, "node_modules", "vitest", "vitest.mjs"), "run", ...files, `--maxWorkers=${workers}`, "--reporter=json", `--outputFile=${join(raw, "_result.json")}`],
    { cwd: root, stdio: ["ignore", "inherit", "inherit"], env: { ...process.env, QIPING_DOM_MAP: raw, LANG: "C.UTF-8", LC_ALL: "C.UTF-8" } },
  );
  try {
    const res = JSON.parse(readFileSync(join(raw, "_result.json"), "utf8"));
    failed = res.testResults.flatMap((t) => t.assertionResults.filter((a) => a.status === "failed").map((a) => `${basename(t.name)} > ${a.title}`));
  } catch {
    if (r.status) failed = [`vitest 退出码 ${r.status}`];
  }
}

// 汇总：每个测试文件 → { js: { 文件: Set<函数名> }, css: { 文件: Set<选择器> } }
const used = new Map();
const blocksCache = new Map();
const blocksOf = (file, kind) => {
  const k = `${kind}:${file}`;
  if (!blocksCache.has(k)) {
    const p = join(root, "web", file);
    blocksCache.set(k, existsSync(p) ? (kind === "js" ? jsBlocks : cssBlocks)(readFileSync(p, "utf8")) : null);
  }
  return blocksCache.get(k);
};
for (const f of readdirSync(raw)) {
  if (!f.endsWith(".json") || f.startsWith("_")) continue;
  const d = JSON.parse(readFileSync(join(raw, f), "utf8"));
  const u = used.get(d.test) ?? { js: {}, css: {} };
  used.set(d.test, u);
  for (const [file, fns] of Object.entries(d.js)) {
    const blocks = blocksOf(file, "js");
    if (!blocks) continue;
    const set = (u.js[file] ??= new Set());
    for (const [a, b] of fns) {
      const key = jsKeyAt(blocks, a, b);
      if (key) set.add(key);
    }
  }
  for (const [file, ranges] of Object.entries(d.css)) {
    const blocks = blocksOf(file, "css");
    if (!blocks) continue;
    const set = (u.css[file] ??= new Set());
    for (const [a, b] of ranges) for (const key of cssKeysOverlapping(blocks, a, b)) set.add(key);
  }
}
if (!from && !process.env.QIPING_DOM_MAP_KEEP) rmSync(raw, { recursive: true, force: true });
else if (!from) console.log(`覆盖率文件留在 ${raw}`);

// 合进旧表：这次跑了的测试整份换掉，没跑的留着；已经删掉的测试文件去掉
const old = existsSync(mapFile) ? JSON.parse(readFileSync(mapFile, "utf8")) : null;
const perTest = new Map();
if (old) {
  for (const [kind, files] of Object.entries({ js: old.js, css: old.css }))
    for (const [file, keys] of Object.entries(files))
      for (const [key, idx] of Object.entries(keys))
        for (const i of idx) {
          const t = old.tests[i];
          const u = perTest.get(t) ?? { js: {}, css: {} };
          perTest.set(t, u);
          (u[kind][file] ??= new Set()).add(key);
        }
}
for (const [t, u] of used) perTest.set(t, u);
const missing = (only.length ? only.map((f) => basename(f)) : allTests).filter((t) => !used.has(t));
const tests = [...perTest.keys()].filter((t) => allTests.includes(t)).sort();
const map = { note: "node test/dom-map/build.mjs 生成，别手改；用法见 test/dom-map/pick.mjs 文件头", commit: gitHead(), date: new Date().toISOString().slice(0, 10), tests, js: {}, css: {} };
// web/ 里现有的每个函数、每条规则都进表，没有测试用到的是 []：pick.mjs 分得清「没测到」和「新加的」
const webFiles = spawnSync("git", ["ls-files", "web"], { cwd: root, encoding: "utf8" }).stdout.split("\n").filter((f) => /\.(js|css)$/.test(f) && !f.endsWith(".d.ts"));
for (const kind of ["js", "css"]) {
  const acc = new Map();
  for (const f of webFiles) {
    const wf = f.slice(4);
    if (!wf.endsWith(`.${kind}`)) continue;
    const blocks = blocksOf(wf, kind);
    if (blocks) acc.set(wf, new Map(blocks.map((b) => [b.key, []])));
  } // 文件 → Map(键 → [测试序号])；用 Map：函数名可能叫 constructor、toString
  tests.forEach((t, i) => {
    for (const [file, keys] of Object.entries(perTest.get(t)[kind])) {
      if (!acc.has(file)) acc.set(file, new Map());
      const m = acc.get(file);
      for (const key of keys) {
        if (!m.has(key)) m.set(key, []);
        m.get(key).push(i);
      }
    }
  });
  for (const file of [...acc.keys()].sort()) {
    const m = acc.get(file);
    map[kind][file] = Object.fromEntries([...m.keys()].sort().map((k) => [k, m.get(k)]));
  }
}
// 一个键一行：表改了，diff 看得懂
const json = JSON.stringify(map, null, 1).replace(/\[\s+([\d,\s]+?)\s+\]/g, (_, s) => `[${s.replace(/\s+/g, "")}]`);
writeFileSync(mapFile, json + "\n");
console.log(`\n写好了 test/dom-map/map.json：${tests.length} 个测试文件，${Object.keys(map.js).length} 个 js、${Object.keys(map.css).length} 个 css 文件（${(json.length / 1024).toFixed(0)} KB）`);
if (missing.length) console.log(`没记到覆盖率的（不用 launchBrowser 起浏览器、或整组跳过了）：${missing.join("、")}`);
if (failed.length) console.log(`挂了的（表照样记了）：\n  ${failed.join("\n  ")}`);

function gitHead() {
  const r = spawnSync("git", ["rev-parse", "--short", "HEAD"], { cwd: root, encoding: "utf8" });
  return r.stdout.trim();
}
