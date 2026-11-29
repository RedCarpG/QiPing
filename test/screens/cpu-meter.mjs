// 量一条命令（连同它起的 node、无头 Chromium）一共用了多少 CPU 秒、多久（Windows）。光照相关的测试、截图「改前改后」用。
//   node test/screens/cpu-meter.mjs -- <命令> [参数…]
// 做法：每 0.5 秒列一次进程，只算这条命令的进程树（它起的 shell、node、无头 Chromium……），记下每个进程最后一次看到的 CPU 时间，加起来。
// 两次取样之间就退出的进程最后不到 0.5 秒会漏掉，所以是略偏小的估计。
import { spawn, execFileSync } from "node:child_process";

const i = process.argv.indexOf("--");
const cmd = process.argv.slice(i + 1);
// 每次取样：所有进程的 父进程号、CPU（内核 + 用户态，100 纳秒为单位）
const list = () => {
  const ps = "Get-CimInstance Win32_Process | ForEach-Object { \"$($_.ProcessId) $($_.ParentProcessId) $([double]$_.KernelModeTime + [double]$_.UserModeTime)\" }";
  let out = "";
  try {
    out = execFileSync("powershell", ["-NoProfile", "-Command", ps], { encoding: "utf8" });
  } catch (e) {
    out = String(e.stdout ?? "");
  }
  return out.trim().split(/\r?\n/).filter(Boolean).map((l) => l.split(" ").map(Number));
};
const seen = new Map();
const t0 = Date.now();
const child = spawn(cmd[0], cmd.slice(1), { stdio: "inherit", shell: true });
// 只算这条命令的进程树（child 和它的子孙；进程退出后孩子还记得是谁起的，所以记住见过的）
const tree = new Set([child.pid]);
const tick = setInterval(() => {
  const all = list();
  let grew = true;
  while (grew) {
    grew = false;
    for (const [p, pp] of all) if (!tree.has(p) && tree.has(pp)) (tree.add(p), (grew = true));
  }
  for (const [p, , c] of all) if (tree.has(p) && Number.isFinite(c)) seen.set(p, c / 1e7);
}, 500);
child.on("exit", (code) => {
  clearInterval(tick);
  const cpu = [...seen.values()].reduce((a, b) => a + b, 0);
  console.log(`\n[cpu-meter] 用时 ${((Date.now() - t0) / 1000).toFixed(1)} 秒，CPU ${cpu.toFixed(1)} 秒（${seen.size} 个进程），退出码 ${code}`);
  process.exit(code ?? 0);
});
