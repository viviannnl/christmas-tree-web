// npm test：一条命令跑完所有测试，最后打印汇总报告。任何一项失败，退出码就是 1。
// 跳过的测试会单独列出，绝不算作通过。
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync, mkdirSync, rmSync, readdirSync } from 'node:fs';

mkdirSync('test-results', { recursive: true });

function nodeTests(label, files) {
  const tap = `test-results/${label}.tap`;
  rmSync(tap, { force: true });
  console.log(`\n▶ ${label}: node --test ${files.join(' ')}`);
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=spec', '--test-reporter-destination=stdout',
    '--test-reporter=tap', `--test-reporter-destination=${tap}`, ...files], { stdio: 'inherit' });
  const text = existsSync(tap) ? readFileSync(tap, 'utf8') : '';
  const n = (k) => Number(text.match(new RegExp(`^# ${k} (\\d+)`, 'm'))?.[1] ?? 0);
  return { label, pass: n('pass'), fail: n('fail') + n('cancelled'), skipped: n('skipped') + n('todo'), exit: r.status };
}

const groups = [
  // 手势单元测试 = tests/unit 里除了下面三组以外的所有 *.test.js（新加的测试文件会自动包含）
  nodeTests('unit', readdirSync('tests/unit').filter((f) => f.endsWith('.test.js') && !['accuracy.test.js', 'fixtures.test.js', 'events.test.js', 'state.test.js'].includes(f)).sort().map((f) => `tests/unit/${f}`)),
  nodeTests('accuracy', ['tests/unit/accuracy.test.js']),
  nodeTests('fixtures', ['tests/unit/fixtures.test.js']),
  nodeTests('events-state', ['tests/unit/events.test.js', 'tests/unit/state.test.js'])
];

console.log('\n▶ e2e: playwright test (includes screenshots + 60s stress test)');
rmSync('test-results/e2e.json', { force: true });
const pw = spawnSync('npx', ['playwright', 'test'], { stdio: 'inherit', shell: process.platform === 'win32' });
let e2e = { pass: 0, fail: 0, skipped: 0, flaky: 0 }, stress = 'NOT RUN', screenshots = 'NOT RUN';
if (existsSync('test-results/e2e.json')) {
  const j = JSON.parse(readFileSync('test-results/e2e.json', 'utf8'));
  e2e = { pass: j.stats.expected, fail: j.stats.unexpected, skipped: j.stats.skipped, flaky: j.stats.flaky };
  const walk = (suite, out = []) => { for (const s of suite.suites ?? []) walk(s, out); for (const sp of suite.specs ?? []) out.push(sp); return out; };
  const specs = j.suites.flatMap((s) => walk(s));
  const status = (pred) => { const sp = specs.filter(pred); if (!sp.length) return 'NOT RUN'; return sp.every((s) => s.ok) ? 'PASS' : 'FAIL'; };
  stress = status((s) => s.file.includes('stress.spec'));
  screenshots = status((s) => s.title.startsWith('screenshots'));
} else {
  e2e.fail = 1;
}

const acc = existsSync('test-results/accuracy.json') ? JSON.parse(readFileSync('test-results/accuracy.json', 'utf8')) : {};
const pct = (v) => (v === undefined ? 'n/a' : `${(v * 100).toFixed(1)}%`);
const unit = groups.reduce((a, g) => ({ pass: a.pass + g.pass, fail: a.fail + g.fail, skipped: a.skipped + g.skipped }), { pass: 0, fail: 0, skipped: 0 });

const lines = [
  '', '========================================', ' CHRISTMAS TREE TEST REPORT', '========================================', '',
  'UNIT TESTS (unit + accuracy + fixtures + events/state)',
  `Passed: ${unit.pass}`, `Failed: ${unit.fail}`, `Skipped: ${unit.skipped}`,
  ...groups.map((g) => `  ${g.label.padEnd(13)} pass ${g.pass}  fail ${g.fail}  skipped ${g.skipped}`), '',
  'GESTURE ACCURACY', ...['F1', 'F2', 'F3', 'F5', 'SNAP'].map((g) => `${g}: ${pct(acc[g]?.recognition)}`), '',
  'FALSE POSITIVE RATE', ...['F1', 'F2', 'F3', 'F5', 'SNAP'].map((g) => `${g}: ${pct(acc[g]?.falsePositiveRate)}`), '',
  'E2E TESTS', `Passed: ${e2e.pass}`, `Failed: ${e2e.fail}`, `Skipped: ${e2e.skipped}${e2e.flaky ? `\nFlaky: ${e2e.flaky}` : ''}`, '',
  'STRESS TEST', `Status: ${stress}`, '',
  'SCREENSHOT VALIDATION', `Status: ${screenshots}`, '',
  'SCREENSHOTS', 'tests/e2e/screenshots/', '',
  ...(groups.find((g) => g.label === 'fixtures')?.skipped ? ['NOTE: real recorded fixtures were SKIPPED (none in tests/fixtures/). Skipped ≠ passed.', ''] : []),
  '========================================'
];
console.log(lines.join('\n'));

const failed = unit.fail > 0 || groups.some((g) => g.exit !== 0) || e2e.fail > 0 || pw.status !== 0 || stress !== 'PASS' || screenshots !== 'PASS';
console.log(failed ? '\nRESULT: FAIL' : '\nRESULT: PASS');
process.exit(failed ? 1 : 0);
