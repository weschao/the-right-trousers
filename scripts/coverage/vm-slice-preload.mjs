// loaded via NODE_OPTIONS=--import into every test process. tests evaluate slices of web/ sources through node:vm,
// which V8 coverage reports as anonymous scripts. this names each such script and records which pieces of it
// are verbatim copies of which source file, so remap.mjs can move the coverage back onto the real file.
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const mappingDirectory = process.env.COVERAGE_SLICE_MAPPINGS;
const MINIMUM_SEGMENT_LENGTH = 30;

const sourceFiles = fs.readdirSync(path.join(projectRoot, 'web'))
  .filter(name => /\.(js|html)$/.test(name))
  .map(name => {
    const filePath = path.join(projectRoot, 'web', name);
    return {filePath, text: fs.readFileSync(filePath, 'utf8')};
  });

function longestMatchAt(code, codeStart, text) {
  if (!text.includes(code.substr(codeStart, MINIMUM_SEGMENT_LENGTH))) return 0;
  let low = MINIMUM_SEGMENT_LENGTH, high = code.length - codeStart;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (text.includes(code.substr(codeStart, middle))) low = middle; else high = middle - 1;
  }
  return low;
}

// greedy: at each position take the longest verbatim run found in any source file; glue between runs is skipped
function segmentsOf(code) {
  const segments = [];
  let codeStart = 0;
  while (codeStart + MINIMUM_SEGMENT_LENGTH <= code.length) {
    let best = null;
    for (const {filePath, text} of sourceFiles) {
      const length = longestMatchAt(code, codeStart, text);
      if (length && (!best || length > best.length)) best = {filePath, length, fileStart: text.indexOf(code.substr(codeStart, length))};
    }
    if (best) {
      segments.push({codeStart, ...best});
      codeStart += best.length;
    } else codeStart++;
  }
  return segments;
}

let scriptCounter = 0;
function named(code, options) {
  if (typeof code !== 'string' || (options && typeof options === 'object' && options.filename)) return options;
  const segments = segmentsOf(code);
  if (!segments.length) return options;
  const filename = `vm-slice-${process.pid}-${scriptCounter++}.js`;
  fs.writeFileSync(path.join(mappingDirectory, `${filename}.json`), JSON.stringify({filename, codeLength: code.length, segments}));
  if (typeof options === 'string') return {filename};
  return {...(options || {}), filename};
}

const originalRunInContext = vm.runInContext, originalRunInThisContext = vm.runInThisContext, originalRunInNewContext = vm.runInNewContext;
vm.runInContext = (code, context, options) => originalRunInContext(code, context, named(code, options));
vm.runInThisContext = (code, options) => originalRunInThisContext(code, named(code, options));
vm.runInNewContext = (code, context, options) => originalRunInNewContext(code, context, named(code, options));
