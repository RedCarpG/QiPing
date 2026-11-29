// web/journey/map.js 的类型。
export type NodeType = "start" | "puzzle" | "game" | "defend" | "elite" | "tea" | "stall" | "odd" | "boss";
export interface MapNode {
  id: string;
  layer: number;
  idx: number;
  type: NodeType;
  next: string[];
}
export interface JourneyMap {
  layers: MapNode[][];
}
export const MINUTES: Record<NodeType, number>;
export const GO_MINUTES: Record<NodeType, number>;
export const PATH_MIN: number;
export const PATH_MAX: number;
export const LAYERS: number;
export const TYPE_NAME: Record<string, string>;
export const PLAYS: Set<string>;
export const ODD_WEIGHT: number;
export function makeMap(seed: number, opts?: { odd?: boolean; minutes?: Record<NodeType, number>; oddAt?: boolean[] | null; oddWeight?: number }): JourneyMap;
export function nodeById(map: JourneyMap, id: string): MapNode | null;
export function paths(map: JourneyMap): string[][];
export function pathMinutes(map: JourneyMap, path: string[], table?: Record<NodeType, number>): number;
export function checkMap(map: JourneyMap, table?: Record<NodeType, number>): { ok: boolean; problems: string[]; minutes: number[] };
export function FIXED(): JourneyMap;
