// web/journey/weather.js 的类型。
export interface JourneySky {
  /** 0 白天 … 1 夜里 */
  phase: number;
  /** clear · cloudy · fog · drizzle · rain · storm · snow */
  kind: string;
  /** 这一层刮大风（叠在天气上）；不刮时没有这一项。 */
  wind?: boolean;
}
export const GALE_CHANCE: Readonly<Record<"gomoku" | "go" | "xiangqi", number>>;
export const LAYER_PHASE: readonly number[];
export const MOTIFS: Readonly<Record<"gomoku" | "go" | "xiangqi", { name: string; ladder: string[]; mid: number; boss: number; lean?: number }>>;
export function clearLayers(serious?: number): number;
export function journeySkies(seed: number, game: string, layers?: number, serious?: number): JourneySky[];
export function layerOfRun(run: { at?: string | null; level?: { node: string } | null } | null | undefined): number;
export function skyOfRun(run: { seed: number; game?: string; serious?: number; map: { layers: unknown[] }; at?: string | null; level?: { node: string } | null } | null | undefined): JourneySky | null;
export function markOf(sky: JourneySky): "wind" | "sun" | "cloud" | "fog" | "rain" | "storm" | "snow" | "moon" | "moonfog";
export function skyLabel(sky: JourneySky): string;
export function skyFact(sky: JourneySky): string;
export function markSvg(mark: string): string;
export type OddKind = "blind" | "renju" | "jieqi";
export const ODD_SKIES: Readonly<Record<OddKind, { game: "gomoku" | "xiangqi"; met: "fog" | "rain"; fits: (kind: string) => boolean }>>;
export function oddsOfSky(game: string, sky: JourneySky | null | undefined): OddKind[];
export function oddLayers(skies: JourneySky[], game: string): boolean[];
