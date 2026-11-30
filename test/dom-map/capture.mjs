// 记「这个页面测试文件用到了 web/ 的哪些函数、哪些 CSS 规则」（给 test/dom-map/pick.mjs 按改动挑页面测试）。
// 只在设了环境变量 QIPING_DOM_MAP=<目录> 时起作用（test/dom-map/build.mjs 设）；平常跑测试、截图时 launchBrowser 原样返回。
//   - 包住 browser.newPage / newContext().newPage：开页就开 Chromium 的 JS、CSS 覆盖率；页关、上下文关、浏览器关时收起来。
//   - 每页写一个 <目录>/<测试文件名>.<pid>.<n>.json：{ test, js: { "<web 下的路径>": [执行过的函数 [起, 止]…] }, css: { "<路径>": [[起, 止]…] } }。
//     偏移对应的是那一刻磁盘上的文件；build.mjs 当场就把偏移换成函数名、选择器（不进 git）。
//   - 哪个测试文件：看调用栈里的 *.dom.test.ts。
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

const dir = process.env.QIPING_DOM_MAP || "";
let seq = 0;

function testFile() {
  const m = /([\w.-]+\.dom\.test\.ts)/.exec(new Error().stack ?? "");
  return m ? m[1] : null;
}

/** 页面地址 → web/ 下的路径（standalone-dist 是 web/ 原样复制的，一样换）；不是 web 的回 null。 */
function webPath(url) {
  let p;
  try {
    p = new URL(url).pathname;
  } catch {
    return null;
  }
  if (p === "/" || p === "") p = "/index.html";
  if (p.startsWith("/_/")) return null; // 假的 window.cirra、单独运行版的后台
  return p.replace(/^\//, "");
}

async function startCoverage(page) {
  try {
    await page.coverage.startJSCoverage({ resetOnNavigation: false });
    await page.coverage.startCSSCoverage({ resetOnNavigation: false });
    return true;
  } catch {
    return false;
  }
}

async function stopCoverage(page, test) {
  let js = [];
  let css = [];
  try {
    js = await page.coverage.stopJSCoverage();
    css = await page.coverage.stopCSSCoverage();
  } catch {
    return;
  }
  const out = { test, js: {}, css: {} };
  for (const e of js) {
    const p = webPath(e.url);
    if (!p || !e.source) continue;
    const fns = (out.js[p] ??= []);
    for (const f of e.functions) {
      const r = f.ranges[0];
      if (!r || r.count <= 0) continue;
      if (r.startOffset === 0 && r.endOffset >= e.source.length) continue; // 模块顶层：一载入就跑
      fns.push([r.startOffset, r.endOffset]);
    }
  }
  for (const e of css) {
    const p = webPath(e.url);
    if (!p) continue;
    (out.css[p] ??= []).push(...e.ranges.map((r) => [r.start, r.end]));
  }
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${basename(test, ".dom.test.ts")}.${process.pid}.${seq++}.json`), JSON.stringify(out));
}

/** 包住一个浏览器（launchBrowser 起的）。没设 QIPING_DOM_MAP 时原样返回。 */
export function track(browser) {
  if (!dir) return browser;
  const test = testFile() ?? "unknown.dom.test.ts";
  const open = new Set();
  const watch = async (page) => {
    if (!(await startCoverage(page))) return page;
    open.add(page);
    const close = page.close.bind(page);
    page.close = async (...a) => {
      if (open.delete(page)) await stopCoverage(page, test);
      return close(...a);
    };
    return page;
  };
  const flush = async () => {
    for (const p of [...open]) {
      open.delete(p);
      await stopCoverage(p, test);
    }
  };
  const newPage = browser.newPage.bind(browser);
  browser.newPage = async (...a) => watch(await newPage(...a));
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (...a) => {
    const ctx = await newContext(...a);
    const ctxPage = ctx.newPage.bind(ctx);
    ctx.newPage = async (...b) => watch(await ctxPage(...b));
    const ctxClose = ctx.close.bind(ctx);
    ctx.close = async (...b) => {
      await flush();
      return ctxClose(...b);
    };
    return ctx;
  };
  const close = browser.close.bind(browser);
  browser.close = async (...a) => {
    await flush();
    return close(...a);
  };
  return browser;
}
