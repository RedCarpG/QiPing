// 页面测试起本机服务器用 dom-setup.ts 的 serveWeb（里面用 listenSafe），不直接 listen(0)：
// listen(0) 偶尔拿到 Chrome 不让开的端口（6000、6667……，net::ERR_UNSAFE_PORT），整个文件的测试一起挂。
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DIR = join(__dirname);

describe("页面测试的端口", () => {
  it("*.dom.test.ts 都用 listenSafe，不直接 listen(0)", () => {
    const bad = readdirSync(DIR)
      .filter((f) => f.endsWith(".dom.test.ts"))
      .filter((f) => /\.listen\(\s*0\b/.test(readFileSync(join(DIR, f), "utf8")));
    expect(bad).toEqual([]);
  });
  it("*.dom.test.ts 用 serveWeb 起服务器，不自己抄一份（单独运行版给的是 standalone-dist/，例外）", () => {
    const bad = readdirSync(DIR)
      .filter((f) => f.endsWith(".dom.test.ts") && f !== "standalone.dom.test.ts")
      .filter((f) => /\bcreateServer\s*\(/.test(readFileSync(join(DIR, f), "utf8")));
    expect(bad).toEqual([]);
  });
  it("*.dom.test.ts 的 Playwright、页面类型从 dom-setup 拿，不各自再写一份", () => {
    const bad = readdirSync(DIR)
      .filter((f) => f.endsWith(".dom.test.ts"))
      .filter((f) => /createRequire\(import\.meta\.url\)\("playwright"\)|^type Page = \{/m.test(readFileSync(join(DIR, f), "utf8")));
    expect(bad).toEqual([]);
  });
});
