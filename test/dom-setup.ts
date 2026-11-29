// 页面测试（*.dom.test.ts）共用的搭建（让页面测试跑快、机器忙时不抖）。只管搭建，不管断言。

import { readFileSync } from "node:fs";

const files = new Map<string, Buffer>();

/**
 * web/ 下一个文件的内容：第一次读盘，之后从内存给（测试跑着时 web/ 不会变）。
 * 每条测试都开新页，一页约 100 个请求、4.7 MB；每个请求都同步读盘时请求排着队，开一页慢约 140 ms（量过的）。
 */
export function readWeb(file: string): Buffer {
  let b = files.get(file);
  if (!b) files.set(file, (b = readFileSync(file)));
  return b;
}

type Clocked = { clock: { install(o?: { time?: Date }): Promise<void>; pauseAt(t: Date): Promise<void> } };

/**
 * 装上 Playwright 的假时钟、停在 at（在 goto 之前叫）：之后时间只在 runFor 里走。
 * 以前是装在 at 前 1 秒、再 pauseAt(at)：机器忙时装和停之间真时间过去了 1 秒多，pauseAt 报「Cannot fast-forward to the past」。
 * 现在装在 at 前 60 秒：页面还没打开（about:blank，没有定时器），停下来的时刻和以前一样是 at。
 */
export async function pauseClock(page: Clocked, at: Date): Promise<void> {
  await page.clock.install({ time: new Date(at.getTime() - 60_000) });
  await page.clock.pauseAt(at);
}

/** Chrome 不让打开的端口（net::ERR_UNSAFE_PORT），listen(0) 偶尔会拿到（拿到过 6000，整个文件的测试一起挂）。 */
const UNSAFE_PORTS = new Set([1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79, 87, 95, 101, 102, 103, 104, 109, 110, 111, 113, 115, 117, 119, 123, 135, 137, 139, 143, 161, 179, 389, 427, 465, 512, 513, 514, 515, 526, 530, 531, 532, 540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993, 995, 1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080]);

type Listening = { listen(port: number, host: string, cb: () => void): unknown; close(cb?: () => void): unknown; address(): unknown };

/** 在本机随便挑一个 Chrome 打得开的端口听着，回那个端口。 */
export async function listenSafe(server: Listening): Promise<number> {
  for (;;) {
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const a = server.address();
    const port = typeof a === "object" && a ? (a as { port: number }).port : 0;
    if (!UNSAFE_PORTS.has(port)) return port;
    await new Promise<void>((r) => server.close(() => r()));
  }
}

/**
 * 页面测试默认关光影（开发、测试、截图时和光影无关的一律关掉，只有测光影或截光影效果时才开；产品默认值 live 不改）。
 * 各文件发给页面的偏好里打头展开它（{ ...NO_LIGHT, ... }），测光影的那几条自己写 lighting: "live" 盖过去。
 * lighting.dom、feel-e6 整个文件测光影，不用它。
 */
export const NO_LIGHT = { lighting: "off" } as const;
