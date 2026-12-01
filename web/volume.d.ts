// volume.js 的类型。
export const LEGACY_GAINS: Readonly<{ s: number; m: number; l: number }>;
export const RANGE_DB: number;
export const KNEE: number;
export function gainOf(v: number): number;
export function volumeOfGain(g: number): number;
export const LEGACY_VOLUME: Readonly<{ s: number; m: number; l: number }>;
export const VOLUME_DEFAULT: number;
export function cleanVolume(v: unknown): number | null;
export const LOUD_FROM: number;
export function volumeIcon(sound: boolean, volume: number, any?: boolean): "off" | "low" | "high";
