// feel-lighting.js 的类型（测试从 TypeScript 引它时用这份）。
/* eslint-disable @typescript-eslint/no-explicit-any */
export const EXT: number;
/** 光照画布、#props 四边比 #wrap 多出多少（CSS 像素）：至少 EXT，左、右、下伸到整张桌面（.card）的边。 */
export function edgesOf(wrap: any): { l: number; t: number; r: number; b: number };
type Edges = { l: number; t: number; r: number; b: number };
type Geo = Record<"W" | "H" | "lx" | "ly" | "bx" | "by" | "bw" | "bh" | "dpr", number>;
export function geoChange(prev: Geo | null, next: Geo): "same" | "moved" | "changed";
export function growExt(prev: Edges, want: Edges, sameWindow: boolean): Edges;
export function tableFrame(ww: number, wh: number, e0: Edges, ext: Edges): { w: number; h: number; ox: number; oy: number; hand: { x: number; y: number } };
export const TABLE_MARGIN: Readonly<{ x: number; y: number; step: number }>;
export function moteSpots(box: { bx: number; by: number; bw: number; bh: number; W: number; H: number }, n: number, seed: number, per?: number): { i: number; x: number; y: number; u: number[] }[];
export function moteArea(box: { bw: number; bh: number }): number;
export function moteHomes(bright: (x: number, y: number) => number, box: { bx: number; by: number; bw: number; bh: number }, n?: number, seed?: number, tries?: number): { i: number; x: number; y: number; b: number }[];
export const SPRITE_CELL: number;
export const NEAR_CELLS: number;
export const ASYNC_POLL: Readonly<{ ms: number; max: number; calm: number }>;
export const CALM_MS: number;
export function spriteCell(at: number[]): [number, number];
export const DAY: Readonly<{ from: number; to: number }>;
export function timeOf(d: Date): "day" | "night";
export function untilSwitch(d: Date): number;
export type LightCfg = {
  time: "day" | "night" | "dusk";
  weather?: Weather;
  goboOpts?: GoboOpts;
  dir?: number[];
  light?: number[];
  col: number[];
  amb: number[];
  range?: number;
  soft: number;
  expo: number;
  grade: number[];
  vig: number;
  gobo: string | null;
  light2?: { pos: number[]; col: number[]; range: number; soft: number };
  /** 夜里点的哪种火（brazier 炭火、oil 油灯）。 */
  flame?: "brazier" | "oil";
  /** 高光留几成（默认 1）。 */
  spec?: number;
  W?: number;
  H?: number;
};
export type Weather = "clear" | "cloudy" | "rain" | "storm" | "snow" | "flash";
export type Sky = { phase: number; weather: Weather; /** 风多大（米/秒）；刮大风时有。 */ wind?: number };
export type GoboOpts = {
  soft?: number;
  floor?: number;
  leaf?: number;
  snow?: boolean;
  rain?: number;
  /** 盘面那一块（画布像素）：树影只留 keep（默认 TREE_ON_BOARD），边上糊开 feather 像素。 */
  calm?: { x: number; y: number; w: number; h: number; keep?: number; feather?: number } | null;
  /** 给了就把「只有窗格」那一张（base）和单独一层的树（tree）留在这里（摇树影用，packGobo）。 */
  parts?: { base?: any; tree?: any } | null;
};
/** 摇树影用的窗影：r 平时的窗影、g 只有窗格、b 树那一层的不透明度。 */
export function packGobo(full: any, parts: { base?: any; tree?: any; birdFade?: Uint8ClampedArray | null } | null, birds?: any, into?: any, o?: { over?: any; rect?: number[] | null }): any;
/** 盘面上的树影留几成。 */
export const TREE_ON_BOARD: number;
export const BRANCH_BLUR: number;
export const BIRD_BLUR: number;
export const BIRD_ON_BOARD: number;
export function birdFadeOf(w: number, h: number, calm: { x: number; y: number; w: number; h: number; feather?: number } | null, keep?: number): Uint8ClampedArray | null;
export type LightingSetting = "live" | "theme" | "off";
export type GeoPlace = { lat: number; lon: number };
export const LIGHTINGS: readonly LightingSetting[];
export function isLighting(v: unknown): v is LightingSetting;
export const PHASE_STEPS: number;
export const DUSK_HI: number;
export const DUSK_LO: number;
export const CLOCK_EASE: number;
export const FADE_MS: number;
export const FLASH: Readonly<{ min: number; max: number; ms: number }>;
export const DUSK_AMBER: readonly number[];
export function sunAltitude(date: Date, lat: number, lon: number): number;
export function hasPlace(p: unknown): p is GeoPlace;
export function phaseOf(date: Date, place?: GeoPlace | null): number;
export function timeOfPhase(ph: number): "day" | "dusk" | "night";
export function untilChange(date: Date, place?: GeoPlace | null): number;
export function weatherOf(kind: string | null | undefined): Weather;
export function skyOf(o: { date: Date; place?: GeoPlace | null; kind?: string | null; setting?: string }): Sky | null;
export function goboOptsOf(weather: string): GoboOpts;
export function noGobo<T extends { gobo?: unknown } | null | undefined>(c: T): T;
export function windowLight(weather: string, s: number, dark: boolean): LightCfg & { goboOpts: GoboOpts };
export function lightsOf(sky: Sky | null, dark: boolean, o?: { k?: number; o?: number[]; W?: number; H?: number; flame?: "brazier" | "oil" }): { a: LightCfg; b: LightCfg | null; mix: number };
export function flashDelay(rnd?: number): number;
export const NIGHT_MIX: Readonly<Record<string, number>>;
export function nightWindow(weather: string, dark: boolean): (LightCfg & { goboOpts: GoboOpts; col: number[] }) | null;
export function lightOf(time: string, dark: boolean, o?: { k?: number; o?: number[]; W?: number; H?: number; flame?: "brazier" | "oil" }): LightCfg;
export function shadowFn(cfg: LightCfg, b?: number[]): (x: number, y: number) => [number, number] | null;
export function encoder(hmax: number): { hmax: number; hv(h: number): string; mv(gloss: number, sss?: number, unlit?: number): string };
export function woodRect(g: any, x: number, y: number, w: number, h: number, base: string, grain: string, seed: number, o?: any): void;
export function paperRect(g: any, x: number, y: number, w: number, h: number, base: string, fiber: string, seed: number): void;
/** 窗框右沿在样片坐标里的 x（窗框斜着，越往下越靠右）。 */
export function windowRightAt(y: number): number;
/** 一根枝的主干从哪儿起：顺着朝向往回退到窗框外、画布右边（right，样片坐标）外再多 margin。 */
export function trunkRoot(x: number, y: number, a: number, right?: number, margin?: number): [number, number];
export function paintGoboTree(g: any, cw: number, ch: number, S: number, ox: number, oy: number, o?: GoboOpts): void;
export function paintStoneAlbedo(g: any, x: number, y: number, r: number, color: number, c: any, seed?: number): void;
export function reliefStone(hg: any, mg: any, e: any, top: number, x: number, y: number, r: number, color: number): void;
export function reliefPiece(hg: any, mg: any, e: any, top: number, x: number, y: number, r: number, text: string | null, font: string): void;
export const SOFTWARE: RegExp;
export function isSoftware(gl: any): boolean;
/** 让出一段：排一个最高那一档的新任务。 */
export const yieldTask: () => Promise<void>;
export type Quality = { name: string; steps: number; stepMul: number; dirs: number; res: number; sprite: number };
export const QUALITY: Readonly<{ fine: Quality; low: Quality }>;
export function createGl(cv: any, o?: { allowSoftware?: boolean; quality?: Quality; timer?: (f: () => void, ms: number) => unknown; ready?: () => boolean }): any;
export type Lighting = {
  board: any;
  on(): boolean;
  mode(): "gl" | "2d" | "off";
  time(): "day" | "dusk" | "night";
  sky(): Sky | null;
  /** 开窗那一段先不算光（o.hold），等 release()。 */
  /** 开始摆新盘：要从显卡读回的都不当场等。 */
  softSwap(): void;
  /** 新盘的光、要读的都好了叫 cb；最多等 max 毫秒，到点还没好给 false。 */
  softReady(cb: (ok: boolean) => void, max?: number): void;
  /** 显卡把排着的都做完了叫 cb；最多等 max 毫秒。 */
  drained(cb: () => void, max?: number): void;
  held(): boolean;
  release(): void;
  /** 木纹铺的桌面、底板先分几段画好。 */
  warmWood(): Promise<void>;
  /** 屋外现在什么样（「环境」环境声问的）：不看光影那一项设置；kind 是 Cirra 给的天气种类（调试页指定时 null）。 */
  liveSky(): Sky & { kind: string | null };
  place(): { lat: number; lon: number } | null;
  onSky(f: () => void): () => void;
  onFlash(f: () => void): () => void;
  flashing(): boolean;
  setSetting(v: string): void;
  setting(): LightingSetting;
  setCalm(v: boolean): void;
  calm(): boolean;
  setSky(o: { place?: GeoPlace | null; kind?: string | null }): void;
  pause(p: boolean): void;
  setStill(s: boolean): void;
  force(next: { phase: number; weather: string; wind?: number | boolean | null } | null): void;
  journey(next: { phase: number; kind?: string; weather?: string; wind?: number | boolean | null } | null): void;
  journeySky(): Sky | null;
  forced(): Sky | null;
  overlays(): { fade: boolean; flash: boolean; flashTimer: boolean; fades: number; flashes: number };
  flashNow(): void;
  dark(): boolean;
  motes(): { on: boolean; n: number };
  /** 会动的那一层：浮尘。 */
  /** 窗上的雨滴往下滑：几颗、正在画没有、能从哪儿滑几处、重拼几次、一共重拼多少像素、多少毫秒。 */
  rainSlide(): { n: number; live: boolean; spots: number; at: { x: number; y: number; a: number }[]; repacks: number; px: number; ms: number };
  /** 窗外的鸟落下时叫。 */
  onBird(f: () => void): () => void;
  /** 调试页「来只鸟」：现在就来一趟；回来了没有。 */
  birdNow(): boolean;
  /** 窗外的鸟：在不在、排着没有、能落的地方几处、什么天来（perch / pass / null）、来过几趟、落下几回、重拼几次、一共多少毫秒。 */
  birds(): { visit: boolean; timer: boolean; perches: number; kind: "perch" | "pass" | null; at: { kind: string; x: number; y: number }[]; visits: number; lands: number; repacks: number; ms: number };
  /** 树影摇（L3）：计时器排着没有、画面上是不是摇着的那一帧、缓存有没有、摇过几帧、每帧 CPU 这边多少毫秒、这会儿的风。 */
  sway(): { timer: boolean; shown: boolean; cached: boolean; ticks: number; ms: number; maxMs: number; avgMs: number; amp: number; speed: number };
  /** 量摇一帧多久（毫秒）；不走光照层、没有窗影回 null。 */
  benchSway(n?: number): number | null;
  /** 「环境」的炭火噼啪响了一声：火光跟着亮一下；回记下了没有。 */
  crackle(): boolean;
  /** 夜里点的哪种火、跳到的亮度、亮过几次噼啪。 */
  flame(): { kind: "brazier" | "oil" | null; flares: number; m: number; d?: number[]; t?: number };
  drift(): { on: boolean; timer: boolean; homes: number; ticks: number; ms: number; maxMs: number; avgMs: number; n: number };
  begin(key: string, w?: number, h?: number): any;
  commit(spec?: { relief?: (hg: any, mg: any, e: any, top: number) => void; surface?: { x: number; y: number; w: number; h: number } }): void;
  /** pad：四边在 edgesOf 外面再多画多少（棋盘滑的时候，web/board-slide.js 的 slidePad）。 */
  resize(pad?: { l: number; t: number; r: number; b: number }): void;
  refresh(): void;
  checkTime(): void;
  stats(): { renders: number; renderMs: number; composes: number; composeMs: number; sprites: number; spriteReads: number; gobos: number };
  bench(n?: number, at?: "day" | "night" | Sky): number | null;
  benchBatch(n?: number, at?: "day" | "night" | Sky): number | null;
  quality(): "fine" | "low";
  pixel(x: number, y: number): Uint8Array | null;
  geometry(): { W: number; H: number; bx: number; by: number; bw: number; bh: number; dpr: number; k: number };
  /** 棋盘交来的盘面那一块（棋盘坐标，CSS 像素；）。 */
  surface(): { x: number; y: number; w: number; h: number } | null;
  destroy(): void;
  colorAt(x: number, y: number, r?: number): number[] | null;
  memory(): { maps: number; board: number; table: number; gobo: number; sprites: number; spriteCount: number; readback: number; total: number };
  litSprite(spec: { key: string; r: number; at: number[]; albedo(g: any, x: number, y: number, r: number): void; relief(hg: any, mg: any, e: any, top: number, x: number, y: number, r: number): void } & { near?: string; far?: boolean }): { cv: any; side: number } | null;
  litSprites(specs: ({ key: string; r: number; at: number[]; albedo(g: any, x: number, y: number, r: number): void; relief(hg: any, mg: any, e: any, top: number, x: number, y: number, r: number): void } & { near?: string })[], near?: boolean, opt?: { calm?: boolean; done?: (out: ({ cv: any; side: number } | null)[]) => void }): ({ cv: any; side: number } | null)[];
  warmSprites(specs: () => { key: string; r: number; at: number[]; albedo(g: any, x: number, y: number, r: number): void; relief(hg: any, mg: any, e: any, top: number, x: number, y: number, r: number): void }[]): void;
  prefetch(specs: () => ({ key: string; r: number; at: number[]; albedo(g: any, x: number, y: number, r: number): void; relief(hg: any, mg: any, e: any, top: number, x: number, y: number, r: number): void } & { near?: string })[] | null, opt?: { tag?: string; calm?: boolean }): void;
};
export function useLighting(l: Lighting | Pick<Lighting, "on" | "sky" | "dark"> | { board: any } | null): void;
export function sceneOf(): { sky: Sky | null; dark: boolean } | null;
export const MOTES_DENSITY: number;
export const MOTES_MAX: number;
export const MOTES_ALPHA: number;
export function litFor(canvas: any): Lighting | null;
export function createLighting(o: any): Lighting;
export function haloOf(ink: string): string;
export function label(g: any, text: string, x: number, y: number, halo?: string | null): void;
export function solid(c: string): string;
export const LABEL_INK: Readonly<{ dark: number[]; light: number[] }>;
export function inkOn(bg: number[]): { ink: string; halo: string };
