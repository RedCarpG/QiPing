// 起浏览器之前把自己这个进程的优先级降到「低于正常」：页面测试、截图跑起来时让着前台（人在用电脑）。
// Windows 下子进程继承优先级，所以之后起的无头 Chromium 也是低于正常。各 *.dom.test.ts、shoot-*.mjs 起浏览器前叫一次；改不了就算了。
import { constants, setPriority } from "node:os";

/** 降到低于正常（已经更低就不动）。 */
export function lowerPriority() {
  try {
    setPriority(0, constants.priority.PRIORITY_BELOW_NORMAL);
  } catch {
    // 没权限、平台不支持：照常跑
  }
}
