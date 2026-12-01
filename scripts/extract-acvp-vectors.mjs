// Builds test/vectors/acvp/*.json from NIST's ACVP-Server known-answer vectors, keeping only the
// parameter sets this app uses (ML-KEM-768, ML-DSA-65) and the fields the tests read.
//
//   1. Download each folder's internalProjection.json (inputs + expected results) from
//      https://github.com/usnistgov/ACVP-Server/tree/master/gen-val/json-files/<folder>
//      for ML-KEM-keyGen-FIPS203, ML-KEM-encapDecap-FIPS203, ML-DSA-keyGen-FIPS204,
//      ML-DSA-sigGen-FIPS204 and ML-DSA-sigVer-FIPS204, saving each as <folder>.json.
//   2. node scripts/extract-acvp-vectors.mjs <download-dir> <acvp-server-commit>
// The downloaded files are only parsed as JSON data; nothing in them is executed.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const [inputDir, commit = 'unknown'] = process.argv.slice(2);
if (!inputDir) throw new Error('Usage: node scripts/extract-acvp-vectors.mjs <download-dir> <acvp-server-commit>');
const outDir = resolve(import.meta.dirname, '../test/vectors/acvp');
mkdirSync(outDir, { recursive: true });

const KEEP = {
  'ML-KEM-keyGen-FIPS203': { set: 'ML-KEM-768', fields: ['tcId', 'd', 'z', 'ek', 'dk'] },
  'ML-KEM-encapDecap-FIPS203': { set: 'ML-KEM-768', fields: ['tcId', 'testPassed', 'ek', 'dk', 'c', 'k', 'm'] },
  'ML-DSA-keyGen-FIPS204': { set: 'ML-DSA-65', fields: ['tcId', 'seed', 'pk', 'sk'] },
  'ML-DSA-sigGen-FIPS204': { set: 'ML-DSA-65', fields: ['tcId', 'message', 'mu', 'rnd', 'sk', 'context', 'hashAlg', 'signature'] },
  'ML-DSA-sigVer-FIPS204': { set: 'ML-DSA-65', fields: ['tcId', 'testPassed', 'pk', 'message', 'mu', 'context', 'hashAlg', 'signature'] },
};

// Every case is kept for the interface this app uses (ML-DSA "pure" signing through the external
// interface; all ML-KEM functions). Modes the app does not use (pre-hash, internal, external-mu) keep
// a sample per group: 5 signing cases, or 3 valid + 3 invalid verification cases.
const usedByApp = (meta) => meta.signatureInterface === undefined || (meta.signatureInterface === 'external' && meta.preHash === 'pure');
function sample(tests, meta) {
  if (usedByApp(meta)) return tests;
  if (tests.some((test) => test.testPassed !== undefined)) {
    return [...tests.filter((test) => test.testPassed).slice(0, 3), ...tests.filter((test) => !test.testPassed).slice(0, 3)];
  }
  return tests.slice(0, 5);
}

for (const [name, { set, fields }] of Object.entries(KEEP)) {
  const source = JSON.parse(readFileSync(join(inputDir, `${name}.json`), 'utf8'));
  const testGroups = source.testGroups
    .filter((group) => group.parameterSet === set)
    .map(({ tests, ...meta }) => ({
      ...meta,
      tests: sample(tests, meta).map((test) => Object.fromEntries(fields.filter((field) => test[field] !== undefined).map((field) => [field, test[field]]))),
    }));
  const output = {
    source: `https://github.com/usnistgov/ACVP-Server/tree/${commit}/gen-val/json-files/${name}/internalProjection.json`,
    note: `NIST ACVP known-answer vectors, filtered to ${set}. Regenerate with scripts/extract-acvp-vectors.mjs.`,
    algorithm: source.algorithm, mode: source.mode, revision: source.revision, vsId: source.vsId,
    testGroups,
  };
  writeFileSync(join(outDir, `${name}.json`), `${JSON.stringify(output)}\n`);
  console.log(`${name}: ${testGroups.reduce((n, g) => n + g.tests.length, 0)} tests in ${testGroups.length} groups`);
}
