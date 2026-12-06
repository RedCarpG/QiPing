// think.js 的类型。
/** 跑 search，算完了调 done(best)（step 回 true 时 best 已经有了）。回一个函数，调了就不算了。 */
export function runSliced<T>(
  search: { step(sliceMs: number): boolean; best: T | null },
  done: (best: T) => void,
  opts?: { sliceMs?: number; schedule?: (fn: () => void) => void },
): () => void;
/** 一段切片还能不能接着算：没到 ms 毫秒、也没算满 steps 步（时间不走时也会让出来）。 */
export function sliceBudget(ms: number, steps?: number): () => boolean;
