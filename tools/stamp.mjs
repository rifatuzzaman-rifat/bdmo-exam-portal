import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const root = new URL('../', import.meta.url);
export function version() {
  const sw = readFileSync(new URL('sw.js', root), 'utf8');
  const lists = [...sw.matchAll(/const (?:STUDENT|FONTS|STAFF) = \[(.*?)\];/g)].flatMap((m) => [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1])).filter((f) => f !== './');
  const h = createHash('sha256').update(sw.replace(/const VERSION = '.*?';/, ''));
  for (const f of lists) h.update(f).update(readFileSync(new URL(f, root)));
  return h.digest('hex').slice(0, 10);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const p = new URL('sw.js', root), v = version();
  writeFileSync(p, readFileSync(p, 'utf8').replace(/const VERSION = '.*?';/, `const VERSION = '${v}';`));
  console.log('sw.js version', v);
}
