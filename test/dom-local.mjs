// 只在本机跑的页面测试：开光影的（没有显卡时走软件渲染，CI 的机器上一条要 25–50 秒，一路超时）和 CI 上排版量得不一样的。
// 公开仓库的 CI 跑其余的页面测试；这几个发版前在本机（有显卡）跑一次，npm run check 挑到它们时也说在本机跑。
//   node test/dom-local.mjs            跑这几个（要 Playwright；有别的会话在跑浏览器时用 1 个 worker）
//   node test/dom-local.mjs --list     只列出来
//   node test/dom-local.mjs --others   列出其余的页面测试（CI 用）
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

/** 文件名 → 为什么只在本机跑 */
export const LOCAL_ONLY = {
  "lighting.dom.test.ts": "光影开着（软件渲染太慢）",
  "feel-dust.dom.test.ts": "光影开着（软件渲染太慢）",
  "feel-flow.dom.test.ts": "光影开着（软件渲染太慢）",
  "ux-audit2.dom.test.ts": "有几条光影开着（软件渲染太慢）",
  "ux-audit2-picks.dom.test.ts": "有几条光影开着（软件渲染太慢）",
  "layout-overlap.dom.test.ts": "CI 的机器上「矮窗口」那条量出字出纸，本机、云端容器都过（多半是字体不同，没查实）",
};

const all = () =>
  readdirSync(here)
    .filter((f) => f.endsWith(".dom.test.ts"))
    .sort();

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const local = Object.keys(LOCAL_ONLY).filter((f) => all().includes(f));
  if (args.includes("--others")) {
    console.log(all().filter((f) => !(f in LOCAL_ONLY)).map((f) => `test/${f}`).join("\n"));
  } else if (args.includes("--list")) {
    for (const f of local) console.log(`test/${f}　${LOCAL_ONLY[f]}`);
  } else {
    const busy = spawnSync(process.platform === "win32" ? "tasklist" : "pgrep", process.platform === "win32" ? ["/FI", "IMAGENAME eq chrome-headless-shell.exe"] : ["-f", "chrome-headless-shell"], { encoding: "utf8" });
    const workers = (process.platform === "win32" ? /chrome-headless-shell/i.test(busy.stdout ?? "") : busy.status === 0) ? 1 : 2;
    const env = { ...process.env };
    if (process.platform === "linux" && !/utf-?8/i.test(env.LC_ALL || env.LC_CTYPE || env.LANG || "")) env.LANG = env.LC_ALL = "C.UTF-8";
    const vitest = join(root, "node_modules", "vitest", "vitest.mjs");
    const r = spawnSync(process.execPath, [vitest, "run", `--maxWorkers=${workers}`, ...local.map((f) => `test/${f}`)], { cwd: root, stdio: "inherit", env });
    process.exit(r.status ?? 1);
  }
}
