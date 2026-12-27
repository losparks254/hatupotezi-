const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const startupFiles = [
  path.join(__dirname, '..', 'features2.js'),
  path.join(__dirname, '..', 'Hatupotezi-3-Standalone.html')
];

test('hides the app shell until the startup splash has finished', () => {
  const appSource = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
  const styles = fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8');
  const features = fs.readFileSync(path.join(__dirname, '..', 'features2.js'), 'utf8');

  assert.match(appSource, /document\.body\.classList\.add\('app-loading'\)/);
  assert.match(styles, /body\.app-loading #root\{visibility:hidden\}/);
  assert.match(features, /<img class="sp-logo" src="logo-full\.jpg" alt="Hatupotezi Analytics">/);
  assert.doesNotMatch(features, /sp-skip|>Skip<\/button>/);
});

for (const file of startupFiles) {
  test(`${path.basename(file)} displays the splash before rendering the account page`, () => {
    const source = fs.readFileSync(file, 'utf8');
    const startup = source.slice(source.indexOf('// ================= START ================='));

    assert.match(startup, /showSplash\(9000\);\s*render\(\);/);
  });
}
