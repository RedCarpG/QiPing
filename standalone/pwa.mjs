// 单独运行的网页版做成 PWA（docs/standalone.md §6 第 5 步、§17）：能「安装」到桌面、断了网也能开。build.mjs 打完以后叫 addPwa(out, version)：
//   manifest.webmanifest  名字「棋枰」、图标（standalone/icons/ 的 192、512 位图 + web/icon.svg）、整窗打开（standalone）、横屏（landscape）
//   sw.js                 离线缓存：装的时候把打出来的文件（不含 .map、README）整个缓存一份；
//                         平时先上网拿（拿到了顺手更新缓存），拿不到才用缓存——所以有网时总是最新的，没网时用上次装好的那一套
//   index.html            <head> 里加 viewport（手机上按屏幕宽排版，不当桌面页缩小）、manifest、theme-color（web/index.html 本身不改）
// 注册 sw.js、拦第二个标签页在 standalone/window.ts。sw.js 的缓存名带这一套文件的指纹，文件一变就装新的、删旧的。

import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

/** 宣纸的底色（web/theme.css 浅色 --bg-grad 的中间那一档）：装好以后开窗那一下的底、标题栏的颜色。 */
export const PAPER = "#f0e8d7";

/** 不进离线缓存的：source map、给人看的说明、sw.js 自己；背景音乐（music/，约 20 MB，打开「曲」以后才一首一首去拿）。 */
const SKIP = (path) => path.endsWith(".map") || path === "_/README.txt" || path === "sw.js" || path.startsWith("music/");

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

/** 哪一版：正式版（main）还是预览版（dev，放在正式版的 dev/ 下，docs/standalone.md §23）。 */
export const channelOf = (v) => (v === "dev" ? "dev" : "main");
/** 离线缓存名的开头：预览版另用一套，两版互不删。 */
export const cachePrefix = (channel) => (channel === "dev" ? "qiping-dev-" : "qiping-");

export function manifest(version, channel = "main") {
  const dev = channel === "dev";
  return {
    name: dev ? "棋枰（预览）" : "棋枰",
    short_name: dev ? "棋枰预览" : "棋枰",
    description: "五子棋、围棋、象棋。不接 Cirra 也能下。",
    lang: "zh-CN",
    start_url: "./",
    scope: "./",
    display: "standalone",
    // 只做横着的版式：装成应用的安卓照这个锁横屏（iOS 不认，竖着时页面上请人横过来，standalone/rotate.ts）
    orientation: "landscape",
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

/**
 * sw.js 的内容：CACHE 是这一套的名字，FILES 是装的时候缓存的（相对 sw.js 的路径，"./" 是首页）。
 * 正式版和预览版在同一个站上：各删各的旧缓存；正式版不管 dev/ 下的请求（那是预览版自己的 sw.js 管）。
 */
export function serviceWorker(cache, files, channel = "main") {
  const dev = channel === "dev";
  return `// 棋枰单独运行版的离线缓存（standalone/pwa.mjs 生成的，别手改）。先上网，拿不到用缓存。
const CACHE = ${JSON.stringify(cache)};
const FILES = ${JSON.stringify(files)};
const MINE = (k) => k.startsWith(${JSON.stringify(cachePrefix(channel))})${dev ? "" : ' && !k.startsWith("qiping-dev-")'};
const DEV = ${dev ? "null" : 'new URL("dev/", (self.registration && self.registration.scope) || self.location.origin + "/").pathname'};
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((ks) => Promise.all(ks.filter((k) => MINE(k) && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  // 只管自己这个站的 http(s)：blob: 的下载（导出存档）、别的站一概不碰
  if (req.method !== "GET" || !/^https?:$/.test(url.protocol) || url.origin !== self.location.origin) return;
  if (DEV && url.pathname.startsWith(DEV)) return;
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

/**
 * 往打好的 out 里加 PWA 的几样；回这一套的缓存名。
 * o.channel 是 "dev" 时：标题、安装名写「预览」，左下角一个小牌子写 DEV 和提交号（o.rev），缓存名另一套。
 */
export function addPwa(out, version, o = {}) {
  const channel = channelOf(o.channel);
  mkdirSync(join(out, "_"), { recursive: true });
  for (const n of [192, 512]) copyFileSync(join(here, "icons", `icon-${n}.png`), join(out, "_", `icon-${n}.png`));
  writeFileSync(join(out, "manifest.webmanifest"), JSON.stringify(manifest(version, channel), null, 2) + "\n");

  const indexFile = join(out, "index.html");
  const html = readFileSync(indexFile, "utf8");
  if (!html.includes("</head>")) throw new Error("index.html 里找不到 </head>，加不了 manifest");
  const head = `    <!-- 单独运行版（standalone/pwa.mjs 加的）：能安装、离线能开 -->\n    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />\n    <link rel="manifest" href="manifest.webmanifest" />\n    <meta name="theme-color" content="${PAPER}" />\n    <link rel="icon" href="icon.svg" type="image/svg+xml" />\n  </head>`;
  // web/index.html 引的是 Cirra 给的 /_/window.js（站点根）；单独运行版改成相对的，放在子路径下（GitHub Pages 的 /QiPing/）也能开
  if (!html.includes('src="/_/window.js"')) throw new Error("index.html 里找不到 /_/window.js");
  let page = html.replace('src="/_/window.js"', 'src="_/window.js"').replace("</head>", head);
  if (channel === "dev") {
    if (!page.includes("<title>棋枰</title>") || !page.includes("</body>")) throw new Error("index.html 里找不到 <title>棋枰</title> 或 </body>，加不了预览的记号");
    const rev = String(o.rev ?? "").replace(/[^0-9a-f]/gi, "").slice(0, 12);
    const tag = `    <div id="preview-tag" style="position:fixed;left:6px;bottom:4px;z-index:2147483647;font:11px/1.4 ui-monospace,monospace;color:#7a3b2e;opacity:.75;pointer-events:none">DEV${rev ? ` · ${rev}` : ""}</div>\n  </body>`;
    page = page.replace("<title>棋枰</title>", "<title>棋枰（预览）</title>").replace("</body>", tag);
  }
  writeFileSync(indexFile, page);

  const files = listFiles(out).filter((f) => !SKIP(f));
  const hash = createHash("sha256");
  for (const f of files) hash.update(f).update("\0").update(readFileSync(join(out, f)));
  const cache = `${cachePrefix(channel)}${version}-${hash.digest("hex").slice(0, 12)}`;
  // 首页用 "./"（地址栏里就是这个），index.html 不另存一份
  writeFileSync(join(out, "sw.js"), serviceWorker(cache, files.map((f) => (f === "index.html" ? "./" : f)), channel));
  return { cache, files: files.length };
}
