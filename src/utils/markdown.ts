import type { Root, RootContent } from 'mdast';

// GFM cells cannot contain physical line breaks. Only interpret the standalone
// inline break emitted by the DOM serializer, leaving the raw HTML policy intact.
export function remarkTableBreaks() {
  return (tree: Root) => {
    function visit(node: Root | RootContent, inCell = false) {
      if (!('children' in node)) return;
      const cell = inCell || node.type === 'tableCell';
      for (let i = 0; i < node.children.length; i++) {
        const child = node.children[i];
        if (cell && child.type === 'html' && /^<br\s*\/?>$/i.test(child.value)) {
          node.children[i] = { type: 'break' };
        } else {
          visit(child, cell);
        }
      }
    }
    visit(tree);
  };
}
