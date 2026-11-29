// 打包单独运行版时 node:os 换成这个：算分析开几个线程看 navigator.hardwareConcurrency（src/index.ts 只用 cpus().length）。
const cores = () => {
  const n = (globalThis as { navigator?: { hardwareConcurrency?: number } }).navigator?.hardwareConcurrency;
  return typeof n === "number" && n > 0 ? Math.floor(n) : 4;
};
export const cpus = () => Array.from({ length: cores() }, () => ({ model: "browser", speed: 0 }));
export const platform = () => "browser";
export const tmpdir = () => "/tmp";
export const homedir = () => "/";
export const EOL = "\n";
export default { cpus, platform, tmpdir, homedir, EOL };
