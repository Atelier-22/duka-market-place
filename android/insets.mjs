import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2];
let changed = 0;
for (const name of readdirSync(root, { recursive: true })) {
  if (!/\.(css|js|html)$/.test(name)) continue;
  const file = join(root, name);
  const before = readFileSync(file, 'utf8');
  const after = before.replace(/(?<!var\(--safe-area-inset-\w+,\s*)env\(safe-area-inset-(top|right|bottom|left)(?:,[^()]*)?\)/g, 'var(--safe-area-inset-$1, 0px)');
  if (after === before) continue;
  writeFileSync(file, after);
  changed += 1;
}
if (!changed) throw new Error('No safe area rules found');
console.log(`Safe area rules rewritten in ${changed} files`);
