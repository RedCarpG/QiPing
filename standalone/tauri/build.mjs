// npm run standalone:tauri:build [-- 给 tauri build 的参数]：出桌面版（docs/standalone.md §19）。
// 名字：安装目录、程序文件、安装包、快捷方式都用英文 Qiping（productName），窗口标题是「棋枰」。
// Tauri 的 NSIS 安装包里快捷方式、安装目录、安装包文件名都跟 productName 走，分不开；安装目录用英文，所以快捷方式也叫 Qiping。
// 下面那段改名只认以前 Windows 上 productName 是「棋枰」时编出来的安装包，现在不会再有，留着无害。
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const cli = join(root, "node_modules", "@tauri-apps", "cli", "tauri.js");
const r = spawnSync(process.execPath, [cli, "build", ...process.argv.slice(2)], { cwd: root, stdio: "inherit" });
if (r.status !== 0) process.exit(r.status ?? 1);

// 安装包改成英文名（只有 Windows 出 nsis；带 --target 的在 target/<三元组>/release 下）
const bundles = [join(here, "target", "release", "bundle", "nsis")];
const targets = join(here, "target");
for (const d of existsSync(targets) ? readdirSync(targets) : []) bundles.push(join(targets, d, "release", "bundle", "nsis"));
for (const dir of bundles) {
  if (!existsSync(dir)) continue;
  for (const f of readdirSync(dir)) {
    if (!f.startsWith("棋枰_")) continue;
    const to = f.replace(/^棋枰_/, "Qiping_");
    renameSync(join(dir, f), join(dir, to));
    console.log(`安装包：${join(dir, to)}`);
  }
}
