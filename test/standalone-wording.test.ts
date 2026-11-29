// 单独运行时「她」换成「对手」（standalone/wording.ts，docs/standalone.md §22）：纯函数和节点树那一层。盯改动那一层在 standalone.dom 里测。
import { describe, expect, it } from "vitest";
import { asOpponent, fixTree, opponentFile } from "../standalone/wording.js";

/** 最小的假节点：文本节点（3）、元素（1，带属性、子节点链）。 */
const text = (data: string) => ({ nodeType: 3, data, nextSibling: null as unknown });
function el(attrs: Record<string, string>, ...kids: { nextSibling: unknown }[]) {
  kids.forEach((k, i) => (k.nextSibling = kids[i + 1] ?? null));
  return {
    nodeType: 1,
    attrs,
    firstChild: kids[0] ?? null,
    nextSibling: null as unknown,
    getAttribute: (a: string) => attrs[a] ?? null,
    setAttribute: (a: string, v: string) => void (attrs[a] = v),
  };
}

describe("单独运行：她 → 对手 / 对方", () => {
  it("同一段字里第一个「她」换成「对手」、再出现的换成「对方」，没有的原样", () => {
    expect(asOpponent("你认输了，她赢了")).toBe("你认输了，对手赢了");
    expect(asOpponent("向她求和？她看这局的形势答。")).toBe("向对手求和？对方看这局的形势答。");
    expect(asOpponent("她让你、她先、她的")).toBe("对手让你、对方先、对方的");
    expect(asOpponent("新局")).toBe("新局");
  });

  it("导出：棋谱文本换，存档 JSON 不动", () => {
    expect(opponentFile("棋谱.pgn", "[Black \"她\"]\n她认输")).toBe("[Black \"对手\"]\n对手认输");
    expect(opponentFile("棋枰存档-2026-11-29.json", "{\"say\":\"她\"}")).toBe("{\"say\":\"她\"}");
  });

  it("节点树：文本节点和给人看的属性都换，别的属性不动", () => {
    const t1 = text("她在想");
    const t2 = text("轮到你");
    const inner = el({ title: "让她用模型说话", "data-x": "她" }, t2);
    const root = el({ "aria-label": "和她说" }, t1, inner);
    fixTree(root);
    expect(t1.data).toBe("对手在想");
    expect(t2.data).toBe("轮到你");
    expect(root.attrs["aria-label"]).toBe("和对手说");
    expect(inner.attrs.title).toBe("让对手用模型说话");
    expect(inner.attrs["data-x"]).toBe("她");
  });
});
