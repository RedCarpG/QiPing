// 游历规则卡重新设计的三张静帧（docs/board-games/journey-cards-redesign.md §9）：journey-cards-jia / -yi / -bing.png。
// 示意图，不是产品页面：test/screens/journey-cards/mock.html 用 web/ 的样式和棋盘画法，上面的卡、招、筹是手写的。
//   node test/screens/shoot-journey-cards.mjs [--only jia|yi|bing] [--dark]
// 不用 Playwright：起一个只读的小服务器（仓库根目录），用本机的无头 Chrome 截（先找 Playwright 下过的 chrome-headless-shell，
// 再找装着的 Chrome / Edge；也可以设环境变量 CHROME 指过去）。光影不开。
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? (process.argv[i + 1] ?? true) : null;
};
const only = arg("only");
const dark = process.argv.includes("--dark");

function findChrome() {
  if (process.env.CHROME && existsSync(process.env.CHROME)) return process.env.CHROME;
  const pw = join(process.env.LOCALAPPDATA ?? "", "ms-playwright");
  if (existsSync(pw))
    for (const d of readdirSync(pw).filter((x) => x.startsWith("chromium_headless_shell")).sort().reverse())
      for (const sub of readdirSync(join(pw, d))) {
        const exe = join(pw, d, sub, process.platform === "win32" ? "chrome-headless-shell.exe" : "chrome-headless-shell");
        if (existsSync(exe)) return exe;
      }
  for (const exe of [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
  ])
    if (existsSync(exe)) return exe;
  throw new Error("找不到无头 Chrome：设环境变量 CHROME 指向 chrome 或 chrome-headless-shell");
}

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg" };
const server = createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  const file = normalize(join(root, decodeURIComponent(url.pathname)));
  if (!file.startsWith(root) || !existsSync(file) || !extname(file)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}/test/screens/journey-cards/mock.html`;
const chrome = findChrome();
const run = promisify(execFile);
try {
  for (const v of ["jia", "yi", "bing"].filter((x) => !only || x === only)) {
    const out = join(here, `journey-cards-${v}${dark ? "-dark" : ""}.png`);
    // 不能用同步的：会把上面的小服务器堵住
    await run(
      chrome,
      ["--headless", "--hide-scrollbars", "--window-size=1080,720", "--force-device-scale-factor=1.5", "--virtual-time-budget=6000", `--screenshot=${out}`, `${base}?v=${v}${dark ? "&theme=dark" : ""}`],
      { timeout: 60_000 },
    );
    console.log(out);
  }
} finally {
  server.close();
}
