// 页面测试、截图脚本共用的本机服务器：web/ 原样给，/_/window.js 给假的 window.cirra。
//   const { server, base } = await serveWeb(FAKE, { web });   base 是 "http://127.0.0.1:端口/"，用完 server.close()
//   - fake：字符串，或者每次请求现取的函数；不给用 FAKE_CIRRA。
//   - web：给哪个目录（截改前的样子时传 --web 的目录），不给是仓库的 web/。
//   - onRequest(路径)：每个请求先给它。
//   文件第一次读盘，之后从内存给（每个请求都同步读盘时一页约 100 个请求排着队，开一页慢约 140 ms）。
//   端口避开 Chrome 不让开的（listen(0) 偶尔拿到 6000、6667……，net::ERR_UNSAFE_PORT）。
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "web");

/**
 * 假的 window.cirra：页面发的消息记在 window.__sent；window.__deliver(消息) 当插件往页面发；
 * 主线叫停 / 接着的回调存在 __pause / __resume（也叫 __hostPause / __hostResume）。
 */
export const FAKE_CIRRA = `
  window.__sent = [];
  window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {},
    onPause(fn) { window.__pause = window.__hostPause = fn; }, onResume(fn) { window.__resume = window.__hostResume = fn; } };
`;

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".opus": "audio/ogg", ".webmanifest": "application/manifest+json" };

const files = new Map();
/** 一个文件的内容：第一次读盘，之后从内存给（跑着时文件不会变）。 */
export function readWeb(file) {
  let b = files.get(file);
  if (!b) files.set(file, (b = readFileSync(file)));
  return b;
}

/** Chrome 不让打开的端口。 */
const UNSAFE_PORTS = new Set([1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79, 87, 95, 101, 102, 103, 104, 109, 110, 111, 113, 115, 117, 119, 123, 135, 137, 139, 143, 161, 179, 389, 427, 465, 512, 513, 514, 515, 526, 530, 531, 532, 540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993, 995, 1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080]);

/** 在本机随便挑一个 Chrome 打得开的端口听着，回那个端口。 */
export async function listenSafe(server) {
  for (;;) {
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const a = server.address();
    const port = typeof a === "object" && a ? a.port : 0;
    if (!UNSAFE_PORTS.has(port)) return port;
    await new Promise((r) => server.close(() => r()));
  }
}

export async function serveWeb(fake = FAKE_CIRRA, opts = {}) {
  const web = opts.web ? resolve(opts.web) : WEB;
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    opts.onRequest?.(url.pathname);
    if (url.pathname === "/_/window.js") return void res.writeHead(200, { "content-type": "text/javascript" }).end(typeof fake === "function" ? fake() : fake);
    const file = normalize(join(web, url.pathname === "/" ? "index.html" : url.pathname));
    if (!file.startsWith(web) || !existsSync(file)) return void res.writeHead(404).end();
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readWeb(file));
  });
  return { server, base: `http://127.0.0.1:${await listenSafe(server)}/` };
}
