// launch.mjs 的类型（页面测试从 TypeScript 引它时用）。
/* eslint-disable @typescript-eslint/no-explicit-any */
export const GPU_ARGS: string[];
export const SOFT_ARGS: string[];
export function launchSoft(chromium: any): Promise<any>;
export function launchBrowser(chromium: any, o?: { lit?: boolean }): Promise<{ browser: any; gpu: boolean; renderer: string | null; litQuery: string }>;
export function litArg(argv?: string[]): { phase: number; weather: string } | null;
export function pinLight(page: any, lit: { phase: number; weather: string } | null): Promise<void>;
