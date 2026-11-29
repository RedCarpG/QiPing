// cirra-plugins-kit 的两项检查（每个插件都该过）：图标和封面、写的「大类 ▸ 小类」设置位置。
import { fileURLToPath } from "node:url";
import { pictureProblems, placeNameProblems } from "cirra-plugins-kit/checks";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
describe("cirra-plugins-kit/checks", () => {
  it("图标、封面", { timeout: 30_000 }, () => expect(pictureProblems(ROOT)).toEqual([]));
  it("设置位置", { timeout: 30_000 }, () => expect(placeNameProblems(ROOT)).toEqual([]));
});
