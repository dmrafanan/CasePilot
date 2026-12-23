import {build} from 'esbuild';
import {spawnSync} from 'node:child_process';
import {mkdir} from 'node:fs/promises';
await mkdir('work',{recursive:true});
await build({entryPoints:['tests/integration.ts'],outfile:'work/integration.test.mjs',bundle:true,platform:'node',format:'esm',packages:'external'});
const run=spawnSync(process.execPath,['--test','--test-concurrency=1','work/integration.test.mjs'],{stdio:'inherit'});process.exit(run.status??1);
