// usage: node remap.mjs <raw NODE_V8_COVERAGE dir> <slice mapping dir> <output dir>
// copies real-file scripts through, and turns each vm-slice script into one synthetic script per verbatim segment,
// offsets shifted onto the real file. each synthetic script gets its own process file so overlapping slices merge by summing.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const [rawDirectory, mappingDirectory, outputDirectory] = process.argv.slice(2);
fs.mkdirSync(outputDirectory, {recursive: true});

const mappings = new Map();
for (const name of fs.readdirSync(mappingDirectory)) {
  const mapping = JSON.parse(fs.readFileSync(path.join(mappingDirectory, name), 'utf8'));
  mappings.set(mapping.filename, mapping);
}
const fileLengths = new Map();
const fileLength = filePath => {
  if (!fileLengths.has(filePath)) fileLengths.set(filePath, fs.readFileSync(filePath, 'utf8').length);
  return fileLengths.get(filePath);
};

function clipRanges(ranges, segment) {
  const segmentEnd = segment.codeStart + segment.length, shift = segment.fileStart - segment.codeStart;
  const clipped = [];
  for (const range of ranges) {
    const start = Math.max(range.startOffset, segment.codeStart), end = Math.min(range.endOffset, segmentEnd);
    if (end <= start) continue;
    clipped.push({startOffset: start + shift, endOffset: end + shift, count: range.count});
  }
  return clipped;
}

let outputIndex = 0, sliceScripts = 0, unmappedSliceScripts = 0, segmentsWritten = 0;
const write = result => fs.writeFileSync(path.join(outputDirectory, `coverage-${outputIndex++}.json`), JSON.stringify({result}));

for (const name of fs.readdirSync(rawDirectory).filter(name => name.endsWith('.json'))) {
  const processCoverage = JSON.parse(fs.readFileSync(path.join(rawDirectory, name), 'utf8'));
  const realScripts = [];
  for (const script of processCoverage.result) {
    const mapping = mappings.get(script.url);
    if (!mapping) {
      if (script.url.startsWith('file://')) realScripts.push(script);
      continue;
    }
    sliceScripts++;
    const [topLevel, ...innerFunctions] = script.functions;
    if (topLevel.ranges[0].endOffset !== mapping.codeLength) { unmappedSliceScripts++; continue; }
    for (const segment of mapping.segments) {
      const functions = [{
        functionName: '', isBlockCoverage: true,
        ranges: [{startOffset: 0, endOffset: fileLength(segment.filePath), count: 0}, ...clipRanges(topLevel.ranges, segment)],
      }];
      for (const innerFunction of innerFunctions) {
        const ranges = clipRanges(innerFunction.ranges, segment);
        if (ranges.length) functions.push({...innerFunction, ranges});
      }
      write([{scriptId: '0', url: pathToFileURL(segment.filePath).href, functions}]);
      segmentsWritten++;
    }
  }
  if (realScripts.length) write(realScripts);
}
console.log(JSON.stringify({sliceScripts, unmappedSliceScripts, segmentsWritten, mappings: mappings.size}));
