import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const html = read('docs/index.html');
const script = read('docs/site.js');

test('the README and website link to the same four builds and checksums', () => {
  const targets = ['windows-x64.zip', 'macos-arm64.zip', 'linux-x64.tar.gz', 'linux-arm64.tar.gz'];
  const expected = [...targets.map(t => 'Whiteboard-' + t), 'SHA256SUMS.txt'].sort();
  const releases = new Set();
  for (const content of [html, read('README.md')]) {
    const links = [...content.matchAll(/github\.com\/WinChurchill\/whiteboard\/releases\/download\/([^/]+)\/([\w.-]+)/g)];
    assert.deepEqual(links.map(link => link[2]).sort(), expected);
    links.forEach(link => releases.add(link[1]));
  }
  assert.equal(releases.size, 1);
});

const cases = [
  ['Windows NT 10.0; Win64; x64', 'win'],
  ['Macintosh; Intel Mac OS X', 'mac'],
  ['X11; Linux x86_64', 'linux'],
  ['X11; Linux aarch64', 'arm'],
  ['Linux; Android', null],
  ['unknown', null],
];
for (const [userAgent, platform] of cases) {
  test('download suggestion for ' + userAgent, () => {
    const elements = { download: { href: '#downloads', querySelector: () => ({}) }, hint: {} };
    for (const [, id, href] of html.matchAll(/<a id="(\w+)" href="([^"]+)"/g)) elements[id] = { href };
    runInNewContext(script, { navigator: { userAgent }, document: { getElementById: id => elements[id] } });
    assert.equal(elements.download.href, platform ? elements[platform].href : '#downloads');
  });
}
