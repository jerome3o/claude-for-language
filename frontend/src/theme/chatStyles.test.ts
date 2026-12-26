/**
 * The chat's stylesheets (docs/CHAT.md "Look"): a selector is styled in ONE file. Vite loads them in the order
 * modules happen to be imported, so two files styling the same bubble fight and luck decides — which is how the
 * grouped bubbles were lost until Dec 2026.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const src = join(__dirname, '..');
const files = [
  'pages/ChatPage.css',
  'pages/ChatsPage.css',
  'components/claudeChat/claude-chat.css',
  'components/askClaude/ask-claude.css',
  ...['components/chat', 'components/chats'].flatMap((dir) => readdirSync(join(src, dir)).filter((f) => f.endsWith('.css')).map((f) => `${dir}/${f}`)),
];

/** The selectors of a sheet's top-level rules (what is inside @media refines its own file). */
function selectors(css: string): string[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '{') {
      const head = text.slice(from, i).trim();
      if (depth === 0 && !head.startsWith('@')) out.push(...head.split(',').map((s) => s.trim().replace(/\s+/g, ' ')));
      depth++;
    } else if (text[i] === '}') {
      depth--;
      from = i + 1;
    } else if (text[i] === ';' && depth === 0) from = i + 1;
  }
  return out;
}

it('no chat selector is styled in two files', () => {
  const owner = new Map<string, string>();
  const twice: string[] = [];
  for (const file of files) {
    for (const selector of new Set(selectors(readFileSync(join(src, file), 'utf8')))) {
      if (selector === ':root' || selector.startsWith(":root[data-theme='dark']") || selector === '.chat-page' || selector === '.chats-page' || selector === '.claude-chat-page' || selector === '.chats-desk') continue;
      const before = owner.get(selector);
      if (before && before !== file) twice.push(`${selector}: ${before} and ${file}`);
      owner.set(selector, file);
    }
  }
  expect(twice).toEqual([]);
});
