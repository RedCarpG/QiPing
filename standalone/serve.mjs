// 本机看单独运行版：node standalone/serve.mjs [端口]（默认 8730）。只听 127.0.0.1，发 standalone-dist/ 里的文件。
// 先 npm run standalone 打包。网页版要 http 地址：直接双击 index.html（file://）时 ES 模块和读题库会被浏览器挡。

import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const dist = join(dirname(fileURLToPath(import.meta.url)), "..", "standalone-dist");
if (!existsSync(join(dist, "index.html"))) {
  console.error("还没打包：先跑 npm run standalone");
  process.exit(1);
}
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".opus": "audio/ogg",
  ".map": "application/json",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json",
};
const port = Number(process.argv[2] ?? 8730);
createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
  const file = normalize(join(dist, path === "/" ? "index.html" : path));
  if (!(file + sep).startsWith(dist + sep) && file !== dist) return void res.writeHead(403).end();
  if (!existsSync(file) || !statSync(file).isFile()) return void res.writeHead(404).end("not found");
  res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-cache" }).end(readFileSync(file));
}).listen(port, "127.0.0.1", () => console.log(`棋枰单独运行版：http://127.0.0.1:${port}/`));
