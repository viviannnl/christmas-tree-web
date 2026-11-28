// 让 `node --test tests/unit` 可以直接运行整个文件夹（Node 22+ 不再自动展开文件夹）。
// 它会加载本目录下所有 *.test.js。
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
for (const f of readdirSync(here).filter((n) => n.endsWith('.test.js')).sort()) {
  await import(pathToFileURL(join(here, f)).href);
}
