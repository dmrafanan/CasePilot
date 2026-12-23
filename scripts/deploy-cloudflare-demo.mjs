import { spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { prebuilt: { type: 'boolean' }, 'dry-run': { type: 'boolean' } } });
const root = fileURLToPath(new URL('../', import.meta.url));
const name = 'ccia-casepilot-demo';
const localDatabaseId = '00000000-0000-4000-8000-000000000000';
const configPath = 'dist/server/wrangler.cloudflare-demo.json';
const env = { ...process.env, WRANGLER_SEND_METRICS: 'false', NO_COLOR: '1' };

function run(command, args, { capture = false, missingWorker = false } = {}) {
  const result = spawnSync(command, args, {
    cwd: root, env, encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
  });
  if (result.error) throw result.error;
  if (result.status === 0) return result.stdout ?? '';
  const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`.trim();
  if (missingWorker && output.includes(`Worker "${name}" not found.`)) return '[]';
  throw new Error(output || `Command failed: ${command} ${args.join(' ')}`);
}

function wrangler(args, options) {
  return run(process.execPath, ['--import', './scripts/sites-env.mjs', './node_modules/wrangler/bin/wrangler.js', ...args], options);
}

function writeConfig(databaseId, dryRun) {
  const built = JSON.parse(readFileSync(join(root, 'dist/server/wrangler.json'), 'utf8'));
  if (built.main !== 'index.js' || built.assets?.directory !== '../client' || !built.no_bundle) {
    throw new Error('The CasePilot build did not produce the expected Worker and static assets.');
  }
  const config = {
    name,
    main: built.main,
    compatibility_date: built.compatibility_date,
    compatibility_flags: built.compatibility_flags,
    no_bundle: true,
    rules: built.rules,
    assets: built.assets,
    workers_dev: !dryRun,
    preview_urls: false,
    vars: { APP_MODE: 'demo', PUBLIC_DEMO: 'true', PUBLIC_INTAKE: 'false', FIRM_DATA_APPROVED: 'false' },
    d1_databases: [{ binding: 'DB', database_id: databaseId, database_name: name, migrations_dir: '../../drizzle' }],
    r2_buckets: [{ binding: 'BUCKET', bucket_name: name }],
  };
  writeFileSync(join(root, configPath), `${JSON.stringify(config, null, 2)}\n`);
}

function database() {
  return JSON.parse(wrangler(['d1', 'list', '--json'], { capture: true })).find(db => db.name === name);
}

async function verify(url) {
  const health = await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(15000) });
  if (!health.ok || (await health.json()).database !== 'ready') throw new Error('The live database health check failed.');

  const intake = await fetch(`${url}/intake`, { signal: AbortSignal.timeout(15000) });
  if (!intake.ok) throw new Error(`The live intake page returned HTTP ${intake.status}.`);

  const id = randomUUID();
  const draft = await fetch(`${url}/api/client/conversations`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-casepilot-action': '1' },
    body: JSON.stringify({ id, mode: 'offline' }),
    signal: AbortSignal.timeout(15000),
  });
  const cookie = draft.headers.get('set-cookie')?.split(';', 1)[0];
  if (!draft.ok || !cookie || (await draft.json()).id !== id) throw new Error('The live intake draft could not be created.');

  const resumed = await fetch(`${url}/api/client/conversations/${id}`, {
    headers: { cookie }, signal: AbortSignal.timeout(15000),
  });
  if (!resumed.ok || (await resumed.json()).id !== id) throw new Error('The live intake draft could not be resumed.');
}

async function deploy() {
  if (!values.prebuilt) run('npm', ['run', 'build']);
  if (process.env.GITHUB_SHA) {
    writeFileSync(join(root, 'dist/client/release.txt'), process.env.GITHUB_SHA);
  }
  if (values['dry-run']) {
    writeConfig(localDatabaseId, true);
    wrangler(['deploy', '--config', configPath, '--dry-run']);
    return;
  }

  // List first so an R2 activation or permissions error stops before database setup.
  const buckets = wrangler(['r2', 'bucket', 'list'], { capture: true });
  if (!buckets.split(/\s+/).includes(name)) wrangler(['r2', 'bucket', 'create', name]);

  let db = database();
  if (!db) {
    wrangler(['d1', 'create', name]);
    db = database();
  }
  if (!db || !/^[a-f0-9-]{36}$/i.test(db.uuid) || db.uuid === localDatabaseId) {
    throw new Error('Could not resolve the Cloudflare demo database ID.');
  }
  writeConfig(db.uuid, false);
  wrangler(['d1', 'migrations', 'apply', 'DB', '--remote', '--config', configPath]);

  const secretList = wrangler(['secret', 'list', '--config', configPath], { capture: true, missingWorker: true });
  const deployArgs = ['deploy', '--config', configPath];
  let secretDir;
  let output;
  try {
    if (!JSON.parse(secretList).some(secret => secret.name === 'DEMO_SESSION_SECRET')) {
      secretDir = mkdtempSync(join(tmpdir(), 'ccia-worker-'));
      const file = join(secretDir, 'secrets.json');
      writeFileSync(file, JSON.stringify({ DEMO_SESSION_SECRET: randomBytes(32).toString('hex') }), { mode: 0o600 });
      deployArgs.push('--secrets-file', file);
    }
    output = wrangler(deployArgs, { capture: true });
  } finally {
    if (secretDir) rmSync(secretDir, { recursive: true, force: true });
  }
  console.log(output.trim());
  const url = output.match(/https:\/\/ccia-casepilot-demo\.[a-z0-9-]+\.workers\.dev\b/i)?.[0];
  if (!url) throw new Error('Wrangler reported success without a workers.dev URL. Check the Worker’s Domains & Routes settings.');
  if (process.env.GITHUB_SHA) {
    for (let attempt = 1; attempt <= 8; attempt++) {
      const release = await fetch(`${url}/release.txt?sha=${process.env.GITHUB_SHA}&attempt=${attempt}`, {
        signal: AbortSignal.timeout(10000),
      });
      if (release.ok && (await release.text()).trim() === process.env.GITHUB_SHA) break;
      if (attempt === 8) throw new Error('Live release does not match the tested commit.');
      await new Promise(resolve => setTimeout(resolve, 5000));
    }
  }
  await verify(url);
  console.log(`Verified the live database, intake page, and draft resume at ${url}`);
}

try {
  await deploy();
} catch (error) {
  console.error(`Cloudflare demo deployment stopped: ${error.message}`);
  process.exitCode = 1;
}
