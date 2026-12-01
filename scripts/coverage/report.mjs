// usage: node report.mjs <c8 coverage-final.json> <remapped V8 dir> <project root> <output dir>
// 1. istanbul html/text reports, minus markup lines of .html files and the whole-file pseudo-branch v8-to-istanbul adds
// 2. a byte-level table straight from the merged V8 ranges: share of non-whitespace code characters that ran.
//    the code is written one long line at a time, so line-based "statements" are coarse; bytes are not.
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const require = createRequire(import.meta.url);
const libCoverage = require('istanbul-lib-coverage'), libReport = require('istanbul-lib-report'), reports = require('istanbul-reports');
const {mergeProcessCovs} = require('@bcoe/v8-coverage');
const [finalJsonPath, remappedDirectory, projectRoot, outputDirectory] = process.argv.slice(2);

// character spans that count as code: the whole file for .js, inline <script> bodies for .html
function codeSpans(filePath, text) {
  if (!filePath.endsWith('.html')) return [[0, text.length]];
  return [...text.matchAll(/(<script\b[^>]*>)([\s\S]*?)<\/script>/g)]
    .filter(match => match[2].trim())
    .map(match => [match.index + match[1].length, match.index + match[1].length + match[2].length]);
}
const lineStarts = text => [0, ...[...text.matchAll(/\n/g)].map(match => match.index + 1)];

const raw = JSON.parse(fs.readFileSync(finalJsonPath, 'utf8'));
const filtered = {};
for (const [filePath, fileCoverage] of Object.entries(raw)) {
  const text = fs.readFileSync(filePath, 'utf8'), spans = codeSpans(filePath, text);
  if (!spans.length) continue;
  const starts = lineStarts(text), lastLine = starts.length;
  const lineIsCode = line => {
    const start = starts[line - 1], end = line < lastLine ? starts[line] - 1 : text.length;
    return spans.some(([spanStart, spanEnd]) => start < spanEnd && end > spanStart) && text.slice(start, end).trim() !== '';
  };
  const statementMap = {}, s = {};
  for (const [key, location] of Object.entries(fileCoverage.statementMap)) {
    if (lineIsCode(location.start.line)) { statementMap[key] = location; s[key] = fileCoverage.s[key]; }
  }
  const branchMap = {}, b = {};
  for (const [key, branch] of Object.entries(fileCoverage.branchMap)) {
    const wholeFile = branch.loc.start.line === 1 && branch.loc.start.column === 0 && branch.loc.end.line >= lastLine - 1;
    if (!wholeFile && lineIsCode(branch.loc.start.line)) { branchMap[key] = branch; b[key] = fileCoverage.b[key]; }
  }
  filtered[filePath] = {...fileCoverage, statementMap, s, branchMap, b};
}
const coverageMap = libCoverage.createCoverageMap(filtered);
fs.mkdirSync(outputDirectory, {recursive: true});
fs.writeFileSync(path.join(outputDirectory, 'coverage-final.json'), JSON.stringify(filtered));
const context = libReport.createContext({dir: outputDirectory, coverageMap, defaultSummarizer: 'flat'});
for (const name of ['html', 'json-summary', 'text']) reports.create(name, name === 'text' ? {file: 'text-report.txt'} : {}).execute(context);

// byte-level coverage from the merged V8 ranges
const processCoverages = fs.readdirSync(remappedDirectory).map(name => JSON.parse(fs.readFileSync(path.join(remappedDirectory, name), 'utf8')));
const merged = mergeProcessCovs(processCoverages);
const rangesByFile = new Map();
for (const script of merged.result) {
  const filePath = fileURLToPath(script.url);
  if (!filtered[filePath]) continue;
  rangesByFile.set(filePath, script.functions.flatMap(fn => fn.ranges));
}
const rows = [];
for (const filePath of Object.keys(filtered)) {
  const text = fs.readFileSync(filePath, 'utf8');
  const counts = new Int32Array(text.length);  // 0 = never loaded
  // V8 ranges nest; applying them widest first lets the innermost one decide each character
  const ranges = [...(rangesByFile.get(filePath) || [])].sort((a, b) => (b.endOffset - b.startOffset) - (a.endOffset - a.startOffset));
  for (const range of ranges) counts.fill(range.count > 0 ? 1 : 0, range.startOffset, Math.min(range.endOffset, text.length));
  let codeCharacters = 0, executedCharacters = 0;
  for (const [spanStart, spanEnd] of codeSpans(filePath, text)) {
    for (let index = spanStart; index < spanEnd; index++) {
      if (/\s/.test(text[index])) continue;
      codeCharacters++;
      if (counts[index]) executedCharacters++;
    }
  }
  const summary = coverageMap.fileCoverageFor(filePath).toSummary();
  rows.push({file: path.relative(projectRoot, filePath), codeCharacters, executedCharacters, lines: summary.lines.pct, branches: summary.branches.pct, functions: summary.functions.pct});
}
rows.sort((a, b) => b.codeCharacters - a.codeCharacters);
const total = rows.reduce((sum, row) => ({codeCharacters: sum.codeCharacters + row.codeCharacters, executedCharacters: sum.executedCharacters + row.executedCharacters}), {codeCharacters: 0, executedCharacters: 0});
const percent = (part, whole) => whole ? (100 * part / whole).toFixed(1) : '-';
const table = ['file'.padEnd(36) + 'code chars'.padStart(11) + 'bytes%'.padStart(8) + 'lines%'.padStart(8) + 'branch%'.padStart(9) + 'fn%'.padStart(7)];
for (const row of rows) table.push(row.file.padEnd(36) + String(row.codeCharacters).padStart(11) + percent(row.executedCharacters, row.codeCharacters).padStart(8) + String(row.lines).padStart(8) + String(row.branches).padStart(9) + String(row.functions).padStart(7));
table.push('TOTAL'.padEnd(36) + String(total.codeCharacters).padStart(11) + percent(total.executedCharacters, total.codeCharacters).padStart(8));
fs.writeFileSync(path.join(outputDirectory, 'byte-coverage.txt'), table.join('\n') + '\n');
console.log(table.join('\n'));
