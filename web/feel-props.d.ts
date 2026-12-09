// feel-props.js 的类型（测试从 TypeScript 引它时用这份）。
export type Cap = { face: string; red: boolean; dark: boolean; by?: "you" | "her" };
export type Prop =
  | { type: "bowl"; color: 1 | 2; x: number; y: number; r: number }
  | { type: "box"; who: "you" | "her"; x: number; y: number; w: number; h: number; pieces: Cap[] }
  | { type: "incense"; x: number; y: number; w: number; h: number; seed?: number }
  | { type: "bamboo"; x: number; y: number; u: number; n: number; rot: number; seed: number }
  | { type: "cup"; x: number; y: number; r: number; seed: number }
  | { type: "teapot"; x: number; y: number; R: number; ang: number; seed: number };
export type Box = { x0: number; y0: number; x1: number; y1: number };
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
  /** 放不放竹简、茶杯、茶壶（默认放）。 */
  extras?: boolean;
}): Prop[];
export function extrasFor(o: { kind: string; W: number; H: number; board: { x: number; y: number; s: number } | null; incense?: { x: number; y: number; w: number; h: number } | null }): Prop[];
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
export function paintProps2d(g: CanvasRenderingContext2D, list: Prop[], o?: { dark?: boolean; light?: number[] }): void;
export function boxSlots(p: Prop): (Cap & { x: number; y: number; r: number })[];
export function rightPropTop(kind: string, s: number, H: number): number;
export function leftPropSpan(kind: string, s: number, bx: number): [number, number] | null;
/** 左上「枰」占多高：她那只默认从这下面放。 */
export const TOP_CLEAR: number;
export function leftPropBottom(kind: string, s: number, by: number): number;
