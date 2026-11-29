// 单独运行（网页版、桌面版，docs/standalone.md §22）：界面上不出现「她」，说「对手」（同一段里再提到说「对方」）。
// 插件和页面（src/、web/）的文字是照 Cirra 里写的（那里她是桌宠本人），这里在显示的最后一层统一换掉：
//   · 页面上的字（文本节点）和几种给人看的属性（悬停、读屏、输入框的提示），开页面时换一遍，之后有改动就换改动的那一处
//   · 导出给人看的棋谱文本（不是 .json 的）：交出去之前换
// 存档（JSON）里的字不动：那是数据，和 Cirra 里是同一份格式，导回 Cirra 照旧。

/* eslint-disable @typescript-eslint/no-explicit-any */

/** 她 → 对手；同一段字里再出现的换成「对方」，免得一句里「对手」叠着说。 */
export const asOpponent = (s: string): string => {
  if (!s.includes("她")) return s;
  let n = 0;
  return s.replace(/她/g, () => (n++ === 0 ? "对手" : "对方"));
};

/** 给人看的属性（文本节点以外）。 */
export const OPPONENT_ATTRS = ["title", "aria-label", "aria-description", "placeholder", "alt"] as const;

/** 导出的文件：不是 JSON 的（棋谱的文本）才换，一行一行算「对手」「对方」。 */
export const opponentFile = (name: string, text: string): string => (/\.json$/i.test(name) ? text : text.split("\n").map(asOpponent).join("\n"));

/** 一个元素的属性换一遍。 */
function fixAttrs(el: any) {
  for (const a of OPPONENT_ATTRS) {
    const v = el.getAttribute?.(a);
    if (v && v.includes("她")) el.setAttribute(a, asOpponent(v));
  }
}

/** 一个节点（连同底下的）换一遍。TEXT_NODE 3、ELEMENT_NODE 1。 */
export function fixTree(node: any) {
  if (!node) return;
  if (node.nodeType === 3) {
    if (node.data.includes("她")) node.data = asOpponent(node.data);
    return;
  }
  if (node.nodeType !== 1) return;
  fixAttrs(node);
  for (let c = node.firstChild; c; c = c.nextSibling) fixTree(c);
}

/**
 * 装上：document.title、body 先换一遍，之后盯着改动（新加的节点、改了的字、改了的属性）。
 * 换完的字里没有「她」，再触发一次改动也不会再改，不会来回。回拆掉的函数（测试用）。
 */
export function installOpponentWording(doc: any, MO: any): () => void {
  const start = () => {
    if (doc.title?.includes("她")) doc.title = asOpponent(doc.title);
    fixTree(doc.body);
  };
  const mo = new MO((records: any[]) => {
    for (const r of records) {
      if (r.type === "characterData") fixTree(r.target);
      else if (r.type === "attributes") fixAttrs(r.target);
      else for (const n of r.addedNodes) fixTree(n);
    }
  });
  const watch = () => {
    start();
    mo.observe(doc.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...OPPONENT_ATTRS] });
  };
  if (doc.body) watch();
  else doc.addEventListener("DOMContentLoaded", watch, { once: true });
  return () => mo.disconnect();
}
