// 打包单独运行版时 node:child_process 换成这个：浏览器里起不了程序（Pikafish）。spawn 直接抛错，
// src/pikafish.ts 本来就有「起不来退回自带引擎」那一路（docs/standalone.md §2.1）。
export function spawn(): never {
  throw new Error("单独运行的网页版起不了程序（Pikafish 要桌面版）");
}
export default { spawn };
