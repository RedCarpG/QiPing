// 截图脚本：打开菜单里的页（B3 起没有侧边栏页签、窄窗口底下那一条和抽屉了，以前点 #tab-…、#traytabs、叫 __boardGamesDrawer 的都用这里）。
//   await openMenuPage(page, "bond")  菜单里那一项（data-go：new / old / bond / ai / settings / primer / debug / review / talk）
//   await openSavedPage(page)        偏好里存的那一页（以前的「拉开抽屉 / 展开侧边栏」）：对局、复盘是右沿「本局」那张纸，别的是菜单里那一页
//   await page.evaluate(PAGE_NOW)    现在开着哪一页（card 的 data-page；没开是 null）
// 开完不等动效：调用的脚本照自己的节奏等（假时钟的 runFor、真时钟的 waitForTimeout）。

/** 菜单里点进那一页（菜单没开先开）。 */
export async function openMenuPage(page, go) {
  await page.evaluate((g) => {
    if (document.getElementById("menu").hidden) document.getElementById("menubtn").click();
    const b = document.querySelector(`#menu [data-go="${g}"]`);
    if (!b || b.hidden) throw new Error(`菜单里没有这一项：${g}`);
    b.click();
  }, go);
}

/** 偏好里存的那一页（#side 里没藏的那个 #p-…）：对局、复盘拉开「本局」，别的开菜单那一页。 */
export async function openSavedPage(page) {
  await page.evaluate(() => {
    const t = document.querySelector("#side > .page:not([hidden])")?.id.slice(2);
    if (!t) return;
    if (t === "game" || t === "review") {
      if (document.getElementById("chat-panel")?.inert !== false) document.getElementById("chat-toggle").click();
      return;
    }
    if (document.getElementById("menu").hidden) document.getElementById("menubtn").click();
    document.querySelector(`#menu [data-go="${t}"]`)?.click();
  });
}

/** 在页面里跑：现在开着哪一页。 */
export const PAGE_NOW = () => document.getElementById("card").dataset.page ?? null;
