// 把 web/ 里一个 JS、CSS 文件切成「有名字的块」：JS 是函数（外层名/内层名，同名的按出现顺序 #2、#3），CSS 是规则（@media … > 选择器）。
// 名字不随行号变：表（map.json）里存名字，改了别处、这块挪了位置还对得上。build.mjs、pick.mjs 共用。
import { createRequire } from "node:module";

const ts = createRequire(import.meta.url)("typescript");

/** 一个函数节点自己的名字（匿名的给它被赋给的变量名、属性名；都没有回 "(anon)"）。 */
function ownName(n) {
  if (n.name && (ts.isIdentifier(n.name) || ts.isStringLiteral(n.name) || ts.isPrivateIdentifier(n.name))) return n.name.text;
  if (ts.isConstructorDeclaration(n)) return "constructor";
  const p = n.parent;
  if (p) {
    if (ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) return p.name.text;
    if ((ts.isPropertyAssignment(p) || ts.isPropertyDeclaration(p)) && p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))) return p.name.text;
    if (ts.isBinaryExpression(p) && p.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      const l = p.left;
      if (ts.isPropertyAccessExpression(l)) return l.name.text;
      if (ts.isIdentifier(l)) return l.text;
    }
    if (ts.isCallExpression(p) && ts.isPropertyAccessExpression(p.expression)) return `(${p.expression.name.text} cb)`;
    if (ts.isCallExpression(p) && ts.isIdentifier(p.expression)) return `(${p.expression.text} cb)`;
  }
  return "(anon)";
}

const isFn = (n) =>
  ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n) ||
  ts.isGetAccessorDeclaration(n) || ts.isSetAccessorDeclaration(n) || ts.isConstructorDeclaration(n) || ts.isClassStaticBlockDeclaration(n);

/**
 * JS 源码里的函数：[{ key, start, end, depth }]，start/end 是字符偏移（和 V8 覆盖率的偏移同一套，UTF-16）。
 * start 取节点去掉前导注释后的起点。
 */
export function jsBlocks(source) {
  const sf = ts.createSourceFile("x.js", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const out = [];
  const walk = (node, prefix, seen, depth) => {
    ts.forEachChild(node, (c) => {
      if (isFn(c)) {
        const base = ownName(c);
        const k = (seen.get(base) ?? 0) + 1;
        seen.set(base, k);
        const key = (prefix ? prefix + "/" : "") + (k > 1 ? `${base}#${k}` : base);
        out.push({ key, start: c.getStart(sf), end: c.end, depth });
        walk(c, key, new Map(), depth + 1);
      } else walk(c, prefix, seen, depth);
    });
  };
  walk(sf, "", new Map(), 0);
  return out;
}

/** 覆盖率里的一段 [起, 止] 是哪个函数（止对得上的最里层；对不上取包住起点的最里层）。 */
export function jsKeyAt(blocks, start, end) {
  let best = null;
  for (const b of blocks) {
    if (b.start <= start + 1 && b.end >= end - 1 && b.end <= end + 1 && b.start >= start - 64) {
      if (!best || b.depth > best.depth) best = b;
    }
  }
  if (best) return best.key;
  for (const b of blocks) if (b.start <= start && b.end >= end && (!best || b.depth > best.depth)) best = b;
  return best?.key ?? null;
}

/** 偏移 off 在哪个函数里（最里层；在模块顶层回 null）。 */
export function jsKeyContaining(blocks, off) {
  let best = null;
  for (const b of blocks) if (b.start <= off && off < b.end && (!best || b.depth > best.depth)) best = b;
  return best?.key ?? null;
}

/**
 * CSS 里的规则：[{ key, start, end }]。key 是外面套着的 @media / @supports / 嵌套的父规则加自己的选择器，空白压成一个。
 * 只是够用的切法：去掉注释、字符串里的大括号不管（这个仓库的 css 里没有）。
 */
export function cssBlocks(source) {
  const s = source.replace(/\/\*[\s\S]*?\*\//g, (m) => " ".repeat(m.length));
  const out = [];
  const stack = []; // { head, start }
  let headStart = 0;
  const seen = new Map();
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "{") {
      const head = s.slice(headStart, i).replace(/\s+/g, " ").trim();
      stack.push({ head, start: headStart + (s.slice(headStart, i).length - s.slice(headStart, i).trimStart().length) });
      headStart = i + 1;
    } else if (ch === "}") {
      const top = stack.pop();
      if (top && !top.head.startsWith("@")) {
        const ctx = stack.map((x) => x.head).join(" > ");
        let key = (ctx ? ctx + " > " : "") + top.head;
        const k = (seen.get(key) ?? 0) + 1;
        seen.set(key, k);
        if (k > 1) key += ` #${k}`;
        out.push({ key, start: top.start, end: i + 1 });
      }
      headStart = i + 1;
    } else if (ch === ";" && stack.length === 0) headStart = i + 1; // @import …;
  }
  return out;
}

/** 偏移区间 [a, b) 碰到的 CSS 规则。 */
export function cssKeysOverlapping(blocks, a, b) {
  return blocks.filter((x) => x.start < b && a < x.end).map((x) => x.key);
}

/** 第 line 行（从 1 起）开头的偏移。 */
export function lineOffsets(source) {
  const offs = [0];
  for (let i = 0; i < source.length; i++) if (source.charCodeAt(i) === 10) offs.push(i + 1);
  return offs;
}
