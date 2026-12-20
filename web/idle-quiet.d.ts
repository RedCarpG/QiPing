// idle-quiet.js 的类型（测试从 TypeScript 引它时用这份）。
export function setBusy(f: () => boolean): void;
export function isBusy(): boolean;
export function idleQuiet(fn: (deadline?: IdleDeadline) => void, timeout: number): void;
