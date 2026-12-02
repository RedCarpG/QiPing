// @ts-check
// 把她的搜索切成小段跑：小窗的页面在沙盒 iframe 里（来源是 null、CSP 只放自己的文件），开不了 Worker；
// 所以每段最多算十几毫秒就把手让给页面（画「她在想」、响应鼠标），下一段用 setTimeout 接着算。
// 和哪种棋无关：传进来的 search 有 step(sliceMs) → 是否算完、best 结果就行。

/**
 * 跑 search，算完了调 done(best)。回一个函数，调了就不算了（悔棋、新局、暂停时）。
 * @param {{ step(sliceMs: number): boolean, best: unknown }} search
 */
export function runSliced(search, done, { sliceMs = 12, schedule = (fn) => setTimeout(fn, 0) } = {}) {
  let stopped = false;
  const tick = () => {
    if (stopped) return;
    if (search.step(sliceMs)) {
      stopped = true;
      done(search.best);
    } else schedule(tick);
  };
  schedule(tick);
  return () => {
    stopped = true;
  };
}

/**
 * 一段切片还能不能接着算：没到 ms 毫秒、也没算满 steps 步。只按 performance.now() 判的话，
 * 时间不走的时候（测试里 Playwright 的假时钟停着）while 一直转、页面卡死；有了步数上限，一段总会让出来。
 * 用法：const more = sliceBudget(10); while (more()) { gen.next() … }
 */
export function sliceBudget(ms, steps = 20_000) {
  const end = performance.now() + ms;
  let n = 0;
  return () => ++n <= steps && performance.now() < end;
}
