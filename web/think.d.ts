// think.js 的类型。
export function runSliced<T>(
  search: { step(sliceMs: number): boolean; best: T },
  done: (best: T) => void,
  opts?: { sliceMs?: number; schedule?: (fn: () => void) => void },
): () => void;
/** 一段切片还能不能接着算：没到 ms 毫秒、也没算满 steps 步（时间不走时也会让出来）。 */
export function sliceBudget(ms: number, steps?: number): () => boolean;
