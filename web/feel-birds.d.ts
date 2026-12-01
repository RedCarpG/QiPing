// feel-birds.js 的类型（窗外的鸟）。
export const BIRDS: Readonly<{
  gap: readonly [number, number];
  first: readonly [number, number];
  stay: readonly [number, number];
  flyIn: number;
  flyOut: number;
  flyBy: number;
  pair: number;
  lag: readonly [number, number];
  pose: readonly [number, number];
  size: number;
  blur: number;
  gale: number;
  phaseMax: number;
  max: number;
}>;
export type BirdSky = { phase: number; weather: string; wind?: number } | null;
export type Perch = { x: number; y: number };
export type Bounds = { left: number; right: number; top: number; bottom: number };
export type BirdPose = "rest" | "look" | "peck";
export type Visit = {
  dur: number;
  lands: number[];
  birds: Array<
    | { pass: true; from: [number, number]; to: [number, number]; t0: number; dur: number }
    | { pass?: undefined; perch: Perch; from: [number, number]; to: [number, number]; t0: number; stay: number; poses: { at: number; pose: BirdPose; face: number }[] }
  >;
};
export type BirdNow = { kind: "fly"; x: number; y: number; a: number; flap: number } | { kind: "perch"; x: number; y: number; face: number; pose: BirdPose };
export function birdsWeather(sky: BirdSky): "perch" | "pass" | null;
export function nextGap(r: () => number, first?: boolean): number;
export function planVisit(seed: number, perches: Perch[], bounds: Bounds, kind?: "perch" | "pass"): Visit | null;
export function birdsAt(visit: Visit | null, t: number): BirdNow[];
export function birdsKey(list: BirdNow[]): string;
export function paintBirds(g: any, list: BirdNow[], size?: number): void;
