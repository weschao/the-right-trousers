// npm run coverage: runs the test suite under V8 coverage and writes coverage/index.html and coverage/byte-coverage.txt.
// tests evaluate slices of app.js and the viewer .html files through node:vm; vm-slice-preload.mjs and remap.mjs move
// that coverage back onto the real files. lines%, functions% and branches% are coarse here (see AGENTS.md); bytes% is not.
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath, pathToFileURL} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, '../..');
const outputDirectory = path.join(projectRoot, 'coverage');
const workDirectory = path.join(outputDirectory, 'tmp');
const rawDirectory = path.join(workDirectory, 'raw'), mappingDirectory = path.join(workDirectory, 'slices'), remappedDirectory = path.join(workDirectory, 'remapped'), istanbulDirectory = path.join(workDirectory, 'istanbul');
const c8 = createRequire(import.meta.url).resolve('c8/bin/c8.js');

fs.rmSync(outputDirectory, {recursive: true, force: true});
for (const directory of [rawDirectory, mappingDirectory]) fs.mkdirSync(directory, {recursive: true});

function run(args, env = process.env) {
  const result = spawnSync(process.execPath, args, {cwd: projectRoot, env, stdio: 'inherit'});
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run(['--test', 'tests/*.test.mjs'], {
  ...process.env,
  NODE_V8_COVERAGE: rawDirectory,
  COVERAGE_SLICE_MAPPINGS: mappingDirectory,
  NODE_OPTIONS: `${process.env.NODE_OPTIONS || ''} --import=${pathToFileURL(path.join(here, 'vm-slice-preload.mjs')).href}`,
});
run([path.join(here, 'remap.mjs'), rawDirectory, mappingDirectory, remappedDirectory]);
run([c8, 'report', '--temp-directory', remappedDirectory, '--reports-dir', istanbulDirectory, '--reporter', 'json', '--all',
  '--src', 'web', '--src', 'supabase/functions', '--include', 'web/**', '--include', 'supabase/functions/**', '--exclude', 'web/vendor/**',
  '--extension', '.js', '--extension', '.html', '--exclude-after-remap=false']);
run([path.join(here, 'report.mjs'), path.join(istanbulDirectory, 'coverage-final.json'), remappedDirectory, projectRoot, outputDirectory]);
fs.rmSync(workDirectory, {recursive: true, force: true});
console.log(`\n${path.relative(process.cwd(), path.join(outputDirectory, 'index.html'))}`);
