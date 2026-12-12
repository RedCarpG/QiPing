// feel.js 的类型（测试从 TypeScript 引它时用这份）。
/* eslint-disable @typescript-eslint/no-explicit-any */
export interface FeelCtx {
  g: any;
  W: number;
  H: number;
  motion: "normal" | "less" | "off";
  colors: Record<string, string>;
  big: null | { g: any; W: number; H: number; el: any; clear(): void; style(o?: { opacity?: number | string; filter?: string; transform?: string }): void };
  tremble(at: number, amp: number, dur?: number): void;
  sink(dy: number): void;
  plate(o?: { filter?: string; opacity?: number | string }): void;
  /** 粒子：要画 n 颗，回这一帧还准画几颗（同一帧几下共用 GRAINS_MAX）。 */
  spend(n: number): number;
  /** 飞行层：窗口坐标；没有时 null。 */
  readonly fly: null | { g: any; x0: number; y0: number; W: number; H: number };
}
export interface Effect {
  dur: number;
  frame(c: FeelCtx, t: number): void;
  done?(): void;
  /** 「关」时：stillFrame 画一次静态的样子，停 still 毫秒后撤掉（E4）。 */
  still?: number;
  stillFrame?(c: FeelCtx): void;
  /** 要整段播完才起终局大字（E5 关键一手、将死）。 */
  lead?: boolean;
  /** 头一个 rAF 来得晚（同一段脚本里起了以后还有重活）时从那一帧算起，开头不被吞掉（象棋将军那一下）。 */
  anchor?: boolean;
  /** 尾巴（象棋硝烟）：不算进 remaining()。 */
  tail?: boolean;
}
export interface Hold {
  frame(c: FeelCtx, t: number): boolean | void;
}
export interface Feel {
  play(e: Effect): { end(): void; live(): boolean };
  hold(key: string, h: Hold): void;
  release(key: string): void;
  holding(key: string): boolean;
  holdT(key: string): number;
  finish(): boolean;
  resize(w: number, h?: number): void;
  /** 预热：画在一张离屏画布上，再裁剪到 (x, y) 那一个设备像素里贴到效果层，60 毫秒后擦掉；正在播、动效「关」时不画，回 false。 */
  warm(x: number, y: number, draw: (g: any) => void): boolean;
  /** 刚起的这一下在屏上露面时（头一个 rAF，对过时以后）再做 cb(lag)；没有刚起的当场做（lag 0）。 */
  onStart(cb: (lag: number) => void): void;
  busy(): boolean;
  remaining(tag?: "lead"): number;
  spinning(): boolean;
  ticks(): number;
  /** 转着时超过 50 毫秒的帧间隔。 */
  gaps(): { at: number; ms: number }[];
  colors(): Record<string, string>;
  refresh(): void;
}
/** 粒子：效果层一帧最多几颗。 */
export const GRAINS_MAX: number;
/** 预热贴上去的那一个像素多久以后擦（毫秒）。 */
export const WARM_CLEAR: number;
export const SLOW_FIRST: number;
/** 效果层往棋盘外多出的一圈（CSS 像素）。 */
export const FX_BLEED: number;
export function createFeel(o: {
  fx: any;
  big?: any;
  fly?: any;
  shake?: any[];
  plate?: any[];
  motion?: () => string;
  raf?: (f: () => void) => number;
  caf?: (id: number) => void;
  now?: () => number;
  dpr?: () => number;
  /** 定时器（预热擦像素用；默认 setTimeout）。 */
  later?: (f: () => void, ms: number) => unknown;
  /** 预热用的离屏画布从哪来（默认 document.createElement）；测试给假的。 */
  canvas?: () => any;
  /** finish() 时先叫（声音层跳过还没响的）。 */
  onFinish?: () => void;
}): Feel;
export function bindFinish(feel: { finish(): boolean }, o?: { doc?: any; board?: any }): () => void;
