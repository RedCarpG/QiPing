// 页面测试、截图起浏览器：本机默认走显卡，拿不到显卡（CI、没显卡的机器）退回 swiftshader 软件渲染。
//   const { browser, gpu, renderer, litQuery } = await launchBrowser(chromium, { lit: true | false });
//   - 先把自己的优先级降到低于正常（nice.mjs；Windows 下浏览器继承），让着前台。
//   - 先用显卡参数起（--enable-gpu --use-angle=d3d11 --ignore-gpu-blocklist，和截图脚本一样），开一页读 WEBGL_debug_renderer_info：
//     拿不到 WebGL、或渲染器是 SwiftShader / llvmpipe / WARP / 基本显示驱动（和 web/feel-lighting.js 的 SOFTWARE 同一个式子），
//     就关掉，退回：
//       lit: true（光照层的测试，要光照层开着）：swiftshader（--use-angle=swiftshader --enable-unsafe-swiftshader）+ litQuery；
//       lit: false（别的页面测试）：照以前、和 CI 一样不带参数起（光照层走 2d 退路）。不要给它们 swiftshader 参数：那样整页都走软件 GL
//       合成，实测全套页面测试 CPU 从约 500 秒涨到 1.6 万秒、31 条超时。
//   - 环境变量 QIPING_PW_SOFT=1：不试显卡，直接走上面的退回（要每台机器结果一致、复现 CI 时用）。
//   - litQuery：光照层开着要往地址里加的参数——显卡时光照层本来就走 gl，是 ""；swiftshader 时是 "litsoft&litq=low"
//     （软件渲染也照算光，用测试精度）；lit: false 退回时是 ""。
//   专门测「软件渲染走退路」的测试自己另起一个 swiftshader 的浏览器（launchSoft），不用这个。
import { lowerPriority } from "./nice.mjs";

export const GPU_ARGS = ["--enable-gpu", "--use-angle=d3d11", "--ignore-gpu-blocklist"];
export const SOFT_ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"];
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render|\bwarp\b/i;

/** 起一个 swiftshader 的浏览器（测退路、或者没显卡时）。 */
export async function launchSoft(chromium) {
  lowerPriority();
  return chromium.launch({ args: SOFT_ARGS });
}

/** 这个浏览器的 WebGL 渲染器名字（拿不到 WebGL 回 null）。 */
async function rendererOf(browser) {
  const page = await browser.newPage();
  try {
    return await page.evaluate(() => {
      const c = document.createElement("canvas");
      const gl = c.getContext("webgl");
      if (!gl) return null;
      const ext = gl.getExtension("WEBGL_debug_renderer_info");
      return String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    });
  } finally {
    await page.close();
  }
}

/** 起浏览器：能用显卡就用显卡，不能就退回（见文件头）。 */
export async function launchBrowser(chromium, { lit = false } = {}) {
  lowerPriority();
  if (process.env.QIPING_PW_SOFT !== "1") {
    let browser = null;
    try {
      browser = await chromium.launch({ args: GPU_ARGS });
      const renderer = await rendererOf(browser);
      if (renderer && !SOFTWARE.test(renderer)) return { browser, gpu: true, renderer, litQuery: "" };
    } catch {
      // 起不来：退回软件渲染
    }
    await browser?.close().catch(() => {});
  }
  if (!lit) {
    const browser = await chromium.launch();
    return { browser, gpu: false, renderer: null, litQuery: "" };
  }
  const browser = await launchSoft(chromium);
  const renderer = await rendererOf(browser).catch(() => null);
  return { browser, gpu: false, renderer, litQuery: "litsoft&litq=low" };
}

/**
 * 截图脚本的 --lit：开光影、钉住时段和天气（不跟本机的钟走，哪个时候跑出来都一样）。
 *   --lit → 白天晴；--lit 0.45 → 黄昏；--lit 1,rain → 夜里下雨（phase 0 白天 … 1 夜里，天气照 __boardGamesLighting.force）。
 *   没给 --lit 回 null。
 */
export function litArg(argv = process.argv) {
  const i = argv.indexOf("--lit");
  if (i < 0) return null;
  const v = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : "";
  const [phase, weather] = v.split(",");
  return { phase: Number(phase) || 0, weather: weather || "clear" };
}

/** 页面一有光照层就 force 成 lit（litArg 的结果）；要在 goto 之前叫。lit 是 null 时什么都不做。 */
export async function pinLight(page, lit) {
  if (!lit) return;
  await page.addInitScript((l) => {
    const t = setInterval(() => {
      const L = window.__boardGamesLighting;
      if (L?.force) {
        L.force(l);
        clearInterval(t);
      }
    }, 30);
  }, lit);
}
