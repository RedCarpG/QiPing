// 打包单独运行的网页版（docs/standalone.md §5.1、§12）：npm run standalone → standalone-dist/（不进 git）。
//   standalone-dist/            web/ 原样复制（不带 *.d.ts）
//   standalone-dist/_/window.js 页面上的 window.cirra（standalone/window.ts，普通脚本）
//   standalone-dist/manifest.webmanifest、sw.js、_/icon-*.png  PWA（standalone/pwa.mjs：能安装、离线能开）
//   standalone-dist/_/backend.js 插件后台（src/index.ts + standalone/，ES 模块）；node:fs、node:path、node:os、node:child_process
//                               换成 standalone/shims/ 里的（src/、web/ 不改）
// 和 Cirra 的构建（npm run build、cirra-kit）互不相干：这里不写 dist/。
// 起来看：node standalone/serve.mjs，浏览器开它打出的地址（要 http，直接开 index.html 不行）。

import { cpSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { addPwa, channelOf } from "./pwa.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "standalone-dist");
const shims = join(root, "standalone", "shims");

/** node:fs 这几个换成 shims/ 里的；别的 node: 一个都不许进浏览器包。 */
const SHIMS = { fs: "fs.ts", path: "path.ts", os: "os.ts", child_process: "child_process.ts" };
const shimNode = {
  name: "standalone-node-shims",
  setup(b) {
    b.onResolve({ filter: /^(node:)?(fs|path|os|child_process)$/ }, (a) => ({ path: join(shims, SHIMS[a.path.replace(/^node:/, "")]) }));
    b.onResolve({ filter: /^node:/ }, (a) => ({ errors: [{ text: `单独运行版没有 ${a.path}（在 standalone/shims/ 里补一个，再加进 build.mjs 的 SHIMS）` }] }));
  },
};

// QIPING_CHANNEL=dev：打预览版（docs/standalone.md §23）：存档另一个库、离线缓存另一套、页面上写 DEV 和提交号（QIPING_REV，没给就取 git 的）
const channel = channelOf(process.env.QIPING_CHANNEL);
const rev = (() => {
  if (process.env.QIPING_REV) return process.env.QIPING_REV;
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  } catch {
    return "";
  }
})();
const t0 = Date.now();
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(join(root, "web"), out, { recursive: true, filter: (src) => !src.endsWith(".d.ts") });

const common = {
  absWorkingDir: root,
  bundle: true,
  platform: "browser",
  target: "es2022",
  sourcemap: "linked",
  logLevel: "warning",
  legalComments: "none",
};
await build({ ...common, entryPoints: [join(root, "standalone", "window.ts")], outfile: join(out, "_", "window.js"), format: "iife" });
const r = await build({
  ...common,
  entryPoints: [join(root, "standalone", "backend.ts")],
  outfile: join(out, "_", "backend.js"),
  format: "esm",
  plugins: [shimNode],
  // src/ 里读 process.pid（临时文件名）、process.platform（找 Pikafish）、process.env
  // QIPING_CHANNEL：standalone/persist.ts 按它挑存档的库名
  define: { "process.pid": "1", "process.platform": '"browser"', "process.env": "{}", QIPING_CHANNEL: JSON.stringify(channel) },
  metafile: true,
});
// PWA 最后加：离线缓存要的是打完的整套文件
const pwa = addPwa(out, JSON.parse(readFileSync(join(root, "plugin.json"), "utf8")).version, { channel, rev });
writeFileSync(join(out, "_", "README.txt"), "棋枰单独运行版（npm run standalone 打的）。window.js 是页面上的 window.cirra，backend.js 是插件后台。见 docs/standalone.md §12。\n");

const kb = (f) => `${Math.round(statSync(f).size / 1024)} KB`;
const left = Object.keys(r.metafile.inputs).filter((f) => /^node:/.test(f));
if (left.length) throw new Error(`包里还有 Node 的模块：${left.join("、")}`);
console.log(`standalone-dist/ 好了${channel === "dev" ? "（预览版）" : ""}（${Date.now() - t0} ms）：_/backend.js ${kb(join(out, "_", "backend.js"))}，_/window.js ${kb(join(out, "_", "window.js"))}；离线缓存 ${pwa.files} 个文件（${pwa.cache}）`);
console.log(`起来看：node ${relative(process.cwd(), join(root, "standalone", "serve.mjs"))}`);
