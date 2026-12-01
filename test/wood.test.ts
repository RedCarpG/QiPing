// 木纹（web/feel-wood.js）：哪种面用哪种木、贴图文件都在、没读好时各处照程序纹理画。
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { WOODS, PROP_WOOD, woodOf, woodReady, woodSlab, woodTable, woodBowlAlbedo, woodSurface2d } from "../web/feel-wood.js";

const dir = join(__dirname, "..", "web", "img", "wood");
const light = { table: "#c9ad84", tableGrain: "rgb(104 72 40)", slab: "#d9b57b", slabGrain: "rgb(130 86 40)", slabKind: "wood" };
const dark = { ...light, table: "#2e1915", tableGrain: "rgb(10 3 2)", slab: "#2f2a24", slabKind: "paper" };

describe("木纹", () => {
  it("浅色桌榆木、深色桌红木、棋墩榧木、摆件枣木；主题里写了哪种就用哪种", () => {
    expect(woodOf(light, "table")).toBe("elm");
    expect(woodOf(dark, "table")).toBe("rosewood");
    expect(woodOf(light, "slab")).toBe("kaya");
    expect(PROP_WOOD).toBe("jujube");
    expect(woodOf({ ...light, tableWood: "rosewood" }, "table")).toBe("rosewood");
    expect(woodOf({ ...light, tableWood: "nope" }, "table")).toBe("elm");
  });

  it("每种木三张图都在、加起来不超过 900 KB，来源说明里都写了", () => {
    const sources = readFileSync(join(dir, "SOURCES.md"), "utf8");
    let total = 0;
    for (const sp of WOODS) {
      for (const k of ["c", "h", "g"]) {
        const f = join(dir, `${sp}-${k}.webp`);
        expect(existsSync(f), f).toBe(true);
        total += statSync(f).size;
      }
      expect(sources).toContain(`${sp}-*.webp`);
    }
    expect(total).toBeLessThan(900 * 1024);
  });

  it("贴图没读好时都回 null / false（各处照程序纹理画）", () => {
    expect(woodReady()).toBe(false);
    expect(woodTable(800, 600, 1, light)).toBeNull();
    expect(woodSlab(400, 400, 1, dark)).toBeNull();
    expect(woodBowlAlbedo({} as never, 0, 0, 20)).toBe(false);
    expect(woodSurface2d({} as never, 100, 100, { surface: "wood" })).toBe(false);
  });
});
