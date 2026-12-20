// feel-props.js 的类型（测试从 TypeScript 引它时用这份）。
export type Cap = { face: string; red: boolean; dark: boolean; by?: "you" | "her" };
export type Prop =
  | { type: "bowl"; color: 1 | 2; x: number; y: number; r: number }
  | { type: "box"; who: "you" | "her"; x: number; y: number; w: number; h: number; pieces: Cap[] }
  | { type: "incense"; x: number; y: number; w: number; h: number; seed?: number }
  | { type: "bamboo"; x: number; y: number; u: number; n: number; rot: number; seed: number }
  | { type: "cup"; who?: "you" | "her"; x: number; y: number; r: number; tea?: number; seed: number }
  | { type: "teapot"; who?: "you" | "her"; x: number; y: number; R: number; ang: number; seed: number };
export type Box = { x0: number; y0: number; x1: number; y1: number; round?: boolean };
export function propsFor(o: {
  kind: string;
  W: number;
  H: number;
  board: { x: number; y: number; s: number } | null;
  slips?: { x: number; y: number; w: number; h: number } | null;
  /** 你执哪一色（1 黑 2 白；五子棋、围棋你那只罐放右下角）。 */
  you?: 1 | 2;
  caps?: Cap[];
  /** 限时的局在下：棋盘右边加一只香盒（web/incense.js）。 */
  incense?: boolean;
  /** 摆件不能压的地方（深色主题的月、「对话」那一行）。 */
  avoid?: Box[];
  /** 右边那一条从棋盘右沿往右算多宽（新局页、题签让棋盘偏左时给下着时那么宽；不给到窗口右边）。 */
  reach?: number | null;
  /** 禁放区（右边一栏有字的页那一栏的字框连上下留白）：竹简、壶、杯不进去，放不下就不摆。 */
  keep?: Box[];
  /** 最左那一列（五 围 象、弈 启 / 残 / 游）的右沿、下沿：她那只摆件压着它就挪到它底下。 */
  rail?: { right: number; bottom: number } | null;
}): Prop[];
export function extrasFor(o: { kind: string; W: number; H: number; board: { x: number; y: number; s: number } | null; incense?: { x: number; y: number; w: number; h: number } | null; avoid?: Box[]; reach?: number | null; keep?: Box[]; rail?: { right: number; bottom: number } | null }): Prop[];
export function propBox(p: Prop): Box;
export function propsKey(list: Prop[]): string;
export function litPainter(c?: { black: string; white: string }): {
  albedo(a: CanvasRenderingContext2D, list: Prop[]): void;
  relief(hg: CanvasRenderingContext2D, mg: CanvasRenderingContext2D, e: unknown, list: Prop[]): void;
};
export function bowlSprite(p: { color: number; r: number }): {
  key: string;
  r: number;
  albedo: (g: CanvasRenderingContext2D, x: number, y: number, r: number) => void;
  relief: (hg: any, mg: any, e: any, top: number, x: number, y: number, r: number) => void;
};
/** 竹简、茶杯、茶壶单独打光的样子（以外框正中 cx、cy 为中心）；别的摆件 null。 */
export function propSprite(p: any): {
  key: string;
  r: number;
  cx: number;
  cy: number;
  albedo: (g: CanvasRenderingContext2D, x: number, y: number) => void;
  relief: (hg: any, mg: any, e: any, top: number, x: number, y: number) => void;
} | null;
export function paintProps2d(g: CanvasRenderingContext2D, list: Prop[], o?: { dark?: boolean; light?: number[] }): void;
export function boxSlots(p: Prop): (Cap & { x: number; y: number; r: number })[];
export function rightPropTop(kind: string, s: number, H: number): number;
export function leftPropSpan(kind: string, s: number, bx: number): [number, number] | null;
/** 左上「枰」占多高：她那只默认从这下面放。 */
export const TOP_CLEAR: number;
export function leftPropBottom(kind: string, s: number, by: number, bx?: number, rail?: { right: number; bottom: number } | null): number;
/** 她的壶嘴往下斜多少（弧度，正数），按 seed 定。 */
export function potTilt(seed: number): number;
