// serve.mjs 的类型（页面测试从 TypeScript 引它时用）。
import type { Server } from "node:http";
export const WEB: string;
export const FAKE_CIRRA: string;
export function readWeb(file: string): Buffer;
export function listenSafe(server: Server): Promise<number>;
export function serveWeb(fake?: string | (() => string), opts?: { web?: string; onRequest?(path: string): void }): Promise<{ server: Server; base: string }>;
