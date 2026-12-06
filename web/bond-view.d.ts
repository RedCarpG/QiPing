// bond-view.js 的类型（测试从 TypeScript 引它时用这份；只写了测试用到的）。
export function exportWhere(how?: string, where?: string): string | null;
export function folderName(where: string): string;
export function exportFull(how?: string, where?: string, files?: string[]): string | null;
export function showFull(node: unknown, full: string | null): void;
export const NOT_SAVED: string;
// 下面这些给 web/ 的类型检查用（页面那边 import 的）。
/* eslint-disable @typescript-eslint/no-explicit-any */
export function renameError(key: string, error: string | null): void;
export function renderBond(box: HTMLElement, data: any, h?: Record<string, any>): void;
export function renderWager(box: HTMLElement, w: any, h?: Record<string, any>): void;
export function renderAlbumList(box: HTMLElement, album: any, h?: Record<string, any>): void;
export function renderAlbumPage(box: HTMLElement, page: any, h?: Record<string, any>): void;
export function renderAlbumOffer(box: HTMLElement, offer: any, h?: Record<string, any>): void;
