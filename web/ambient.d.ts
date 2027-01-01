// ambient.js 的类型（测试从 TypeScript 引它时用这份）。
/* eslint-disable @typescript-eslint/no-explicit-any */
export interface AmbientSky {
  phase: number;
  weather: string;
  kind?: string | null;
  /** 风多大（米/秒）；刮大风时有。 */
  wind?: number;
}
/** 风多大（米/秒）起有风声、鸟不出来。 */
export const GALE_SOUND: number;
export type AmbientPlace = { lat: number; lon: number } | null;
export interface AmbientWant {
  beds: string[];
  sparse: string[];
  level: "light" | "rain" | "storm" | null;
  night: boolean;
}
export const FADE: number;
export const CUT: number;
export const PAN: Readonly<{ out: number; far: number; room: number }>;
export const NIGHT_FROM: number;
export function seasonOf(date: Date, place?: AmbientPlace): "warm" | "cold";
export function ambientOf(o: { sky: AmbientSky | null; date: Date; place?: AmbientPlace; music?: boolean }): AmbientWant;
export function untilHour(date: Date): number;
export interface Ambient {
  sync(): void;
  setEnabled(v: boolean): void;
  thunder(): void;
  /** 窗外的鸟落在树上：白天叫一两声麻雀。 */
  chirp(): void;
  state(): { enabled: boolean; beds: string[]; sparse: string[]; started: number; played: string[]; want: AmbientWant; hour: boolean; clock: boolean };
  dispose(): void;
}
export function createAmbient(o: {
  sound: { graph: () => { ctx: any; input: any; bed?: any } | null; onChange: (f: () => void) => unknown };
  sky: () => AmbientSky | null;
  place?: () => AmbientPlace;
  flashing?: () => boolean;
  /** 在游历里吗（那里的时辰不是真的钟，整点不敲更鼓）。 */
  journey?: () => boolean;
  /** 曲开着吗：关着时只留雨（没给当开着）。 */
  music?: () => boolean;
  now?: () => Date;
  timer?: (f: () => void, ms: number) => any;
  clearTimer?: (id: any) => void;
  random?: () => number;
  /** 炭火噼啪响了一声（光照层的火光跟着亮一下）。 */
  onCrackle?: () => void;
}): Ambient;
