// 测试用：建临时文件夹，测完自己删（以前建了不删，Temp 第一层攒到两万多个）。
// 在测试里调 → 这条测试结束时删；不在测试里调（文件顶层、describe、beforeAll）→ 这个文件跑完删；测试里建的，文件跑完也再扫一遍。
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, onTestFinished } from "vitest";

/** 测完删过的：产品代码里还有收尾的异步写（对局记录之类）会在删掉以后又把文件夹建回来，这个文件全跑完再扫一遍。 */
const swept = new Set<string>();

const realSetTimeout = setTimeout; // 假时钟换掉全局的以前先拿住

// 产品代码有攒着写的计时器（对局记录 2 秒）：测完删掉以后它还会把文件夹建回来。这个文件建过临时文件夹，就等一轮再扫；
// 机器忙时那一下更晚，建回来了就再等一轮，最多 4 轮（约 9 秒），直到没有再被建回来。钩子的时限单独放宽到 15 秒。
afterAll(async () => {
  if (swept.size === 0) return;
  swept.forEach(drop);
  for (let round = 0; round < 4; round++) {
    await new Promise((r) => realSetTimeout(r, 2200));
    const back = [...swept].some((d) => existsSync(d));
    swept.forEach(drop);
    if (!back) break;
  }
}, 15_000);

/** 删不掉（Windows 上被占用）就算了，不让测试挂。 */
function drop(dir: string): void {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  } catch {
    /* 占用中：留着，不挂 */
  }
}

/** `mkdtempSync(join(tmpdir(), prefix))`，并登记「测完删掉」。 */
export function tmpDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  try {
    onTestFinished(() => {
      drop(dir);
      swept.add(dir);
    });
  } catch {
    swept.add(dir); // 不在测试里（文件顶层、describe、beforeAll）：这个文件跑完删
  }
  return dir;
}
