// xiangqi-notation.js 的类型。
import type { Color, Position } from "./xiangqi-rules.js";
export function fileName(f: number, color: Color): string;
export function toChinese(cells: ArrayLike<number>, m: number): string;
export function normalize(text: string): string;
export function parseChinese(pos: Position, text: string): number;
export function lineToChinese(pos: Position, moves: number[]): { m: number; text: string }[];
export function rounds(texts: string[], blackFirst?: boolean): string[];
export { moveOf } from "./xiangqi-rules.js";
