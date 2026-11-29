// web/solvers/xiangqi-play.js 的类型。
export const PLAY_EV: [number, number];
export const PLAY_LIMIT: number;
export function flipFen(fen: string): string;
export function checksDist(fen: string, nodeLimit?: number): number;
export function evalRed(fen: string): number;
export function redWins(fen: string, limit?: number): boolean;
export function playLevel(ev: number): number;
export function checkPlay(p: { fen: string; ev: number; level: number }): { ok: boolean; why?: string };
