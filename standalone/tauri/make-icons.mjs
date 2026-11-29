// 桌面版的图标（standalone/tauri/icons/，进 git）：web/icon.svg 用 Playwright 的 Chromium 渲成 1024 的位图，再交给 tauri icon 切几种尺寸，
// 只留 tauri.conf.json 的 bundle.icon 要的那几个。图标改了才要重跑：在仓库根目录 node standalone/tauri/make-icons.mjs（要装着 Playwright，同页面测试）。
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const tmp = mkdtempSync(join(tmpdir(), "qiping-icons-"));
const KEEP = ["32x32.png", "128x128.png", "128x128@2x.png", "icon.png", "icon.ico"];

try {
  const { chromium } = createRequire(import.meta.url)("playwright");
  const svg = readFileSync(join(root, "web", "icon.svg"), "utf8").replace(/width="64" height="64"/, 'width="1024" height="1024"');
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
  const png = join(tmp, "icon-1024.png");
  await page.screenshot({ path: png, omitBackground: true, clip: { x: 0, y: 0, width: 1024, height: 1024 } });
  await browser.close();
  execFileSync(process.execPath, [join(root, "node_modules", "@tauri-apps", "cli", "tauri.js"), "icon", png, "-o", join(tmp, "out")], { stdio: "ignore" });
  for (const f of KEEP) copyFileSync(join(tmp, "out", f), join(here, "icons", f));
  console.log(`standalone/tauri/icons/：${KEEP.join("、")}`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
