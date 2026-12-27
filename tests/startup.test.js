const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const startupFiles = [
  path.join(__dirname, '..', 'features2.js'),
  path.join(__dirname, '..', 'Hatupotezi-3-Standalone.html')
];

for (const file of startupFiles) {
  test(`${path.basename(file)} displays the splash before rendering the account page`, () => {
    const source = fs.readFileSync(file, 'utf8');
    const startup = source.slice(source.indexOf('// ================= START ================='));

    assert.match(startup, /showSplash\(9000\);\s*render\(\);/);
  });
}
