/** 排版重叠检查（在页面里跑，见 overlap.mjs）。 */
export function scanLayout(opts?: { ignore?: string[] }): { kind: "text" | "spill" | "cut" | "off" | "under"; a: string; b?: string; over?: number; box: number[] }[];
