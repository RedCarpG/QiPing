// cirra-plugins-kit 的两项检查（每个插件都该过）：图标和封面、写的「大类 ▸ 小类」设置位置。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { pictureProblems, placeNameProblems } from "cirra-plugins-kit/checks";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
describe("cirra-plugins-kit/checks", () => {
  it("图标、封面", { timeout: 30_000 }, () => expect(pictureProblems(ROOT)).toEqual([]));
  // XML 注释里不许出现「--」：写了浏览器把 SVG 当图片读会解析失败、图显示不出来，pictureProblems 只读 viewBox 查不出
  it("图标、封面的 SVG 注释里没有 --", () => {
    const m = JSON.parse(readFileSync(join(ROOT, "plugin.json"), "utf8"));
    for (const file of [m.icon, m.game?.cover].filter((f) => typeof f === "string" && f.endsWith(".svg"))) {
      const bad = [...readFileSync(join(ROOT, file), "utf8").matchAll(/<!--([\s\S]*?)-->/g)].filter((c) => c[1].includes("--"));
      expect(bad.map((c) => c[0].slice(0, 60)), file).toEqual([]);
    }
  });
  it("设置位置", { timeout: 30_000 }, () => expect(placeNameProblems(ROOT)).toEqual([]));
});
