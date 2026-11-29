// web/journey/sheet.js 的类型（游历地图的舆图画法）。
import type { JourneyMap } from "./map.js";
export const SEAL: Record<string, string>;
export function sheetSeed(map: JourneyMap): number;
export function bossSealRem(name: string): number;
export function sheetHeights(rem: number, bossName: string): { min: number; best: number; max: number };
export interface SheetLayout {
  w: number;
  h: number;
  gap: number;
  pos: Record<string, { x: number; y: number; rot: number }>;
}
export function layoutSheet(map: JourneyMap, o: { w: number; h: number; rem: number; bossName: string }): SheetLayout;
export function brushStroke(bone: [number, number][], width: number, rnd: () => number): string;
export function sheetSvg(map: JourneyMap, lay: SheetLayout, o: { rem: number; walked?: [string, string][]; open?: [string, string][]; bossName?: string }): string;
export function entrySide(a: { x: number }, b: { x: number }, w: number, rem: number): -1 | 1;
