// bond-view.js 的类型（测试从 TypeScript 引它时用这份；只写了测试用到的）。
export function exportWhere(how?: string, where?: string): string | null;
export function folderName(where: string): string;
export function exportFull(how?: string, where?: string, files?: string[]): string | null;
export function showFull(node: unknown, full: string | null): void;
export const NOT_SAVED: string;
