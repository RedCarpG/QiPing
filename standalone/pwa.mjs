// 单独运行的网页版做成 PWA（docs/standalone.md §6 第 5 步、§17）：能「安装」到桌面、断了网也能开。build.mjs 打完以后叫 addPwa(out, version)：
//   manifest.webmanifest  名字「棋枰」、图标（standalone/icons/ 的 192、512 位图 + web/icon.svg）、整窗打开（standalone）
//   sw.js                 离线缓存：装的时候把打出来的文件（不含 .map、README）整个缓存一份；
//                         平时先上网拿（拿到了顺手更新缓存），拿不到才用缓存——所以有网时总是最新的，没网时用上次装好的那一套
//   index.html            <head> 里加 manifest、theme-color 两行（web/index.html 本身不改）
// 注册 sw.js、拦第二个标签页在 standalone/window.ts。sw.js 的缓存名带这一套文件的指纹，文件一变就装新的、删旧的。

import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

/** 宣纸的底色（web/theme.css 浅色 --bg-grad 的中间那一档）：装好以后开窗那一下的底、标题栏的颜色。 */
export const PAPER = "#f0e8d7";

/** 不进离线缓存的：source map、给人看的说明、sw.js 自己。 */
const SKIP = (path) => path.endsWith(".map") || path === "_/README.txt" || path === "sw.js";

/** out 下所有文件（/ 分隔的相对路径，排好序）。 */
export function listFiles(out) {
  const all = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else all.push(relative(out, p).split(sep).join("/"));
    }
  };
  walk(out);
  return all.sort();
}

export function manifest(version) {
  return {
    name: "棋枰",
    short_name: "棋枰",
    description: "五子棋、围棋、象棋。不接 Cirra 也能下。",
    lang: "zh-CN",
    start_url: "./",
    scope: "./",
    display: "standalone",
    background_color: PAPER,
    theme_color: PAPER,
    version,
    icons: [
      { src: "_/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "_/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "icon.svg", sizes: "any", type: "image/svg+xml" },
    ],
  };
}

/** sw.js 的内容：CACHE 是这一套的名字，FILES 是装的时候缓存的（相对 sw.js 的路径，"./" 是首页）。 */
export function serviceWorker(cache, files) {
  return `// 棋枰单独运行版的离线缓存（standalone/pwa.mjs 生成的，别手改）。先上网，拿不到用缓存。
const CACHE = ${JSON.stringify(cache)};
const FILES = ${JSON.stringify(files)};
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith("qiping-") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  // 只管自己这个站的 http(s)：blob: 的下载（导出存档）、别的站一概不碰
  if (req.method !== "GET" || !/^https?:$/.test(url.protocol) || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(req, { cache: "no-cache" })
      .then((res) => {
        if (res.ok && res.type === "basic") {
          const copy = res.clone();
          e.waitUntil(caches.open(CACHE).then((c) => c.put(req, copy)));
        }
        return res;
      })
      .catch(() =>
        caches.match(req, { ignoreSearch: true }).then((hit) => hit ?? (req.mode === "navigate" ? caches.match("./") : undefined)).then((hit) => hit ?? Response.error()),
      ),
  );
});
`;
}

/** 往打好的 out 里加 PWA 的几样；回这一套的缓存名。 */
export function addPwa(out, version) {
  mkdirSync(join(out, "_"), { recursive: true });
  for (const n of [192, 512]) copyFileSync(join(here, "icons", `icon-${n}.png`), join(out, "_", `icon-${n}.png`));
  writeFileSync(join(out, "manifest.webmanifest"), JSON.stringify(manifest(version), null, 2) + "\n");

  const indexFile = join(out, "index.html");
  const html = readFileSync(indexFile, "utf8");
  if (!html.includes("</head>")) throw new Error("index.html 里找不到 </head>，加不了 manifest");
  const head = `    <!-- 单独运行版（standalone/pwa.mjs 加的）：能安装、离线能开 -->\n    <link rel="manifest" href="manifest.webmanifest" />\n    <meta name="theme-color" content="${PAPER}" />\n    <link rel="icon" href="icon.svg" type="image/svg+xml" />\n  </head>`;
  // web/index.html 引的是 Cirra 给的 /_/window.js（站点根）；单独运行版改成相对的，放在子路径下（GitHub Pages 的 /QiPing/）也能开
  if (!html.includes('src="/_/window.js"')) throw new Error("index.html 里找不到 /_/window.js");
  writeFileSync(indexFile, html.replace('src="/_/window.js"', 'src="_/window.js"').replace("</head>", head));

  const files = listFiles(out).filter((f) => !SKIP(f));
  const hash = createHash("sha256");
  for (const f of files) hash.update(f).update("\0").update(readFileSync(join(out, f)));
  const cache = `qiping-${version}-${hash.digest("hex").slice(0, 12)}`;
  // 首页用 "./"（地址栏里就是这个），index.html 不另存一份
  writeFileSync(join(out, "sw.js"), serviceWorker(cache, files.map((f) => (f === "index.html" ? "./" : f))));
  return { cache, files: files.length };
}
