// 改完交之前的一条命令：只查这次改到的（和 origin/DEV 的分叉点比，连没提交的一起）。npm run check [-- 选项]
//   1. 改了的 .js / .mjs 先 node --check（丢了一个括号，这一步就拦下）
//   2. npm run typecheck（--no-types 跳过）
//   3. 单元测试：vitest related 改了的文件（顺着 import 找到的测试）+ 几个读整个目录的静态检查（下面 SCANS，都不到 0.1 秒）
//   4. 页面测试：test/dom-map/pick.mjs 挑出来的，先列出来；加 --dom 才跑（要 Playwright）；挑出来的多（MANY_DOM）就说交给 CI
// 选项：--base <提交>（和谁比）、--dom（跑挑出来的页面测试）、--no-types、--no-unit
// 只改了文档的：什么都不跑，说一声。完整的一套交给 CI。
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { baseRef, changes, pick, runDom } from "./dom-map/pick.mjs";
import { LOCAL_ONLY } from "./dom-local.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const bi = args.indexOf("--base");
const base = baseRef(bi >= 0 ? args[bi + 1] : null);
const changed = changes(base);
const live = changed.filter((c) => existsSync(join(root, c.file))); // 删掉的文件不查
const code = live.map((c) => c.file).filter((f) => /^(src|web|test|standalone|bench)\//.test(f) || /^(plugin\.json|CHANGELOG\.md|package\.json|tsconfig(\.web)?\.json)$/.test(f));

/** 不靠 import、直接读整个目录（web/、src/、test/）的检查（vitest related 顺着 import 找不到它们）：缺字、括号配对、主题、清单和 CHANGELOG、页面测试的搭建。 */
const SCANS = ["test/fonts.test.ts", "test/style-braces.test.ts", "test/theme.test.ts", "test/ux-rest.test.ts", "test/playcheck-fixes.test.ts", "test/haze.test.ts", "test/feel-e6.test.ts", "test/release.test.ts", "test/standalone-pwa.test.ts", "test/listen-safe.test.ts", "test/web-typecheck.test.ts"].filter((f) => existsSync(join(root, f)));

const vitest = join(root, "node_modules", "vitest", "vitest.mjs");
const step = (title) => console.log(`\n── ${title}`);
let bad = 0;
const run = (cmd, a, env) => {
  const r = spawnSync(cmd, a, { cwd: root, stdio: "inherit", env: { ...process.env, ...env } });
  if (r.status) bad++;
  return r.status ?? 1;
};

console.log(`和 ${base.slice(0, 9)} 比：改了 ${changed.length} 个文件${code.length ? `（代码、测试 ${code.length} 个）` : ""}`);
if (!code.length) {
  console.log("只改了文档（或什么都没改）：不用跑。");
  process.exit(0);
}

const scripts = code.filter((f) => /\.(m?js)$/.test(f));
if (scripts.length) {
  step(`语法（node --check，${scripts.length} 个）`);
  for (const f of scripts) {
    const r = spawnSync(process.execPath, ["--check", f], { cwd: root, encoding: "utf8" });
    if (r.status) {
      bad++;
      console.log(`✗ ${f}\n${r.stderr}`);
    }
  }
  if (!bad) console.log("都过了");
}

if (!args.includes("--no-types")) {
  step("类型检查");
  const tsc = join(root, "node_modules", "typescript", "bin", "tsc");
  run(process.execPath, [tsc, "--noEmit", "-p", "."]);
  run(process.execPath, [tsc, "--noEmit", "-p", "tsconfig.web.json"]); // web/ 里开了 // @ts-check 的
}

if (!args.includes("--no-unit")) {
  const rel = code.filter((f) => !f.endsWith(".dom.test.ts") && /\.(ts|js|mjs)$/.test(f));
  step(`单元测试（vitest related ${rel.length} 个文件 + 静态检查 ${SCANS.length} 个）`);
  // related 只认源文件；SCANS 本身就是测试文件，related 会把它们原样带上
  run(process.execPath, [vitest, "related", "--run", ...rel, ...SCANS, "--exclude", "**/*.dom.test.ts", "--exclude", "**/node_modules/**", "--passWithNoTests"]);
}

// 挑出来的页面测试多过这个数就不在本地跑，交给公开仓库的 CI（一个文件在云端 4 核上平均十几秒）
const MANY_DOM = 6;
step("页面测试");
const { picks, notes } = pick(changed);
const files = [...picks.keys()].sort().map((t) => `test/${t}`);
if (!files.length) console.log("这次改动不用跑页面测试。");
for (const t of [...picks.keys()].sort()) {
  const why = [...picks.get(t)];
  console.log(`  ${t}　${why.slice(0, 2).join("；")}${why.length > 2 ? `；……共 ${why.length} 处` : ""}`);
}
for (const n of notes) console.log(`  注：${n}`);
if (files.length) {
  if (args.includes("--dom")) {
    if (runDom(files)) bad++;
  } else {
    const local = files.filter((f) => f.slice(5) in LOCAL_ONLY);
    const ci = files.filter((f) => !(f.slice(5) in LOCAL_ONLY));
    if (local.length)
      console.log(`\nCI 不跑的（光影开着等，test/dom-local.mjs）要在本机跑，跑之前先说一声跑哪几个、大约多久：node node_modules/vitest/vitest.mjs run ${local.join(" ")}`);
    if (ci.length > MANY_DOM)
      console.log(
        `\n另外 ${ci.length} 个跑一遍要好几分钟：本地不跑，合进 DEV、同步公开仓库后那边的 CI 跑（docs/testing.md「改完一次怎么验」）。` +
          `\n非要本地跑：npm run check -- --dom`,
      );
    else if (ci.length) console.log(`\n要跑（${ci.length} 个，一两分钟以内）：npm run check -- --dom（或 node test/dom-map/pick.mjs --run）`);
  }
}

console.log(bad ? `\n✗ 有 ${bad} 步没过` : "\n✓ 都过了");
process.exit(bad ? 1 : 0);
