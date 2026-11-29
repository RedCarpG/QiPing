// 量 Playwright 起的那个浏览器占多少内存（Windows：工作集、专用字节；别的系统回 null）。光照相关的截图脚本 --mem 用。
// Playwright 的 Browser 拿不到进程号：起浏览器之前、之后各记一次无头 Chromium 的进程号，多出来的就是这个浏览器的。
import { execFileSync } from "node:child_process";

const ps = (cmd) => {
  try {
    return execFileSync("powershell", ["-NoProfile", "-Command", cmd], { encoding: "utf8" }).trim();
  } catch (e) {
    // 一个都没有时 Get-Process 回非 0
    return String(e.stdout ?? "").trim();
  }
};

/** 现在有哪些无头 Chromium 进程。 */
export function chromePids() {
  if (process.platform !== "win32") return [];
  const out = ps("Get-Process -Name chrome-headless-shell -ErrorAction SilentlyContinue | ForEach-Object { $_.Id }");
  return out ? out.split(/\s+/).map(Number) : [];
}

/** 这些进程的内存（MB）：{ ws: 工作集合计, priv: 专用字节合计, n: 进程数 }。 */
export function memOf(pids) {
  if (process.platform !== "win32" || !pids.length) return null;
  const out = ps(`$p = Get-Process -Id ${pids.join(",")} -ErrorAction SilentlyContinue; "{0} {1} {2}" -f ($p | Measure-Object WorkingSet64 -Sum).Sum, ($p | Measure-Object PrivateMemorySize64 -Sum).Sum, ($p | Measure-Object).Count`)
    .split(/\s+/)
    .map(Number);
  return { ws: Math.round(out[0] / 1048576), priv: Math.round(out[1] / 1048576), n: out[2] };
}
