// 存档导出、导入（docs/standalone.md §16）的那一头：打包、写进 exports/、交给你（src/hand-out.ts）；
// 导入的先查包、放着等下次起来时换（src/saves-io.ts），单独运行时马上重开。从 index.ts 的 activate() 里拆出来，照 journey-play.ts 的样子：要用的都从 deps 进来。

import { mkdirSync, writeFileSync } from "node:fs";
import type { CirraHost } from "cirra-plugins-kit/api";
import { handOut, type HandOutOpts } from "./hand-out.js";
import { checkPack, packName, packSaves, stageImport } from "./saves-io.js";
import type { ToPage } from "./protocol.js";

export interface SavesDeps {
  cirra: Pick<CirraHost, "data" | "log">;
  post(m: ToPage): void;
  now(): number;
  /** 交出去的方式（浏览器下载、另存为；都没有就只写进 exports/）。 */
  out: HandOutOpts;
  /** 写进导出的包里（只是看的）。 */
  version?: string;
  /** 导入以后马上重开（单独运行）；没有就等下次插件起来。 */
  reload?: () => void;
}

export function createSavesHost(d: SavesDeps) {
  const { cirra, post, now } = d;
  function savesExport() {
    try {
      const pack = packSaves(cirra.data.dir, { version: d.version ?? "", now: now() });
      const name = packName(now());
      const text = JSON.stringify(pack);
      mkdirSync(cirra.data.path("exports"), { recursive: true });
      writeFileSync(cirra.data.path(`exports/${name}`), text);
      const count = Object.keys(pack.files).length;
      handOut([[name, text]], d.out, (r, err) => {
        if (!r) return post({ type: "saves-exported", error: `没存成：${err ?? "看看选的位置能不能写"}` });
        post({ type: "saves-exported", name: r.files[0] ?? name, files: count, how: r.how, ...(r.where ? { where: r.where } : {}) });
      });
    } catch (e) {
      cirra.log.warn("存档没导出", e);
      post({ type: "saves-exported", error: "没存成：看看数据文件夹能不能写" });
    }
  }
  function savesImport(text: string) {
    const c = checkPack(text);
    if (!c.ok) return post({ type: "saves-imported", error: c.why });
    try {
      stageImport(cirra.data.dir, c.pack);
    } catch (e) {
      cirra.log.warn("导入的存档没放进去", e);
      return post({ type: "saves-imported", error: "没放进去：看看数据文件夹能不能写" });
    }
    post({ type: "saves-imported", files: Object.keys(c.pack.files).length, at: c.pack.at, when: d.reload ? "now" : "restart" });
    // 单独运行：马上重开（存回去以后），重开时换上
    d.reload?.();
  }
  return { savesExport, savesImport };
}
