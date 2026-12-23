import { createHash } from 'node:crypto';
import { readdir, readFile, mkdir, writeFile, rename } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { build } from 'esbuild';

const acceptedFlags = ['--live', '--snapshot', '--strict'];
const flags = process.argv.slice(2);
if (flags.some(flag => !acceptedFlags.includes(flag))) {
 console.error('Usage: npm run eval -- [--live] [--snapshot] [--strict]');
 process.exit(2);
}
const mode = flags.includes('--live') ? 'live' : 'offline';
const result = await build({
 entryPoints: ['evals/run.ts'], outfile: 'work/eval-runner.mjs',
 bundle: true, platform: 'node', format: 'esm', packages: 'external', metafile: true,
});
const hash = createHash('sha256');
const inputs = new Set(Object.keys(result.metafile.inputs));
for (const path of await readdir('drizzle')) {
 if (path.endsWith('.sql')) inputs.add('drizzle/' + path);
}
inputs.add('drizzle/meta/_journal.json');
inputs.add('package-lock.json');
for (const path of [...inputs].sort()) hash.update(path).update('\0').update(await readFile(path));

let localEnv = {};
if (mode === 'live') {
 try {
  localEnv = parseEnv(await readFile('.dev.vars', 'utf8'));
 } catch (error) {
  if (error.code !== 'ENOENT') throw error;
 }
}
const providerEnv = Object.fromEntries(
 ['XAI_API_KEY', 'GEMINI_API_KEY', 'GEMINI_RELAY_URL', 'GEMINI_RELAY_SECRET', 'XAI_API_KEY', 'AI_MODEL'].map(key =>
  [key, mode === 'live' ? process.env[key] ?? localEnv[key] : undefined]),
);
const { run } = await import('../work/eval-runner.mjs');
const report = await run(mode, providerEnv, hash.digest('hex'));
const dir = 'work/evals';
await mkdir(dir, { recursive: true });
const output = dir + '/' + report.id + '.json';
await writeFile(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
if (flags.includes('--snapshot')) {
 const path = 'evals/baselines.json';
 const baselines = JSON.parse(await readFile(path, 'utf8'));
 const temp = path + '.' + process.pid + '.tmp';
 await writeFile(temp, JSON.stringify([...baselines.filter(baseline => baseline.mode !== mode || baseline.model !== report.model), report], null, 2) + '\n');
 await rename(temp, path);
}
const groups = Object.groupBy(report.cases, entry => entry.status);
console.table(Object.fromEntries(Object.entries(groups).map(([status, rows]) => [status, rows.length])));
console.log(output);
if (flags.includes('--strict') && report.cases.some(entry => ['fail', 'blocked', 'error'].includes(entry.status))) process.exitCode = 1;
