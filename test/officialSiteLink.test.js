const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const historyHtml = fs.readFileSync(path.join(root, 'history.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
const homeUrl = 'https://anireilst.github.io/';

test('rules reader links back to the community site from its footer', () => {
  const start = indexHtml.indexOf('<footer class="site-footer">');
  const end = indexHtml.indexOf('</footer>', start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);

  const footer = indexHtml.slice(start, end);
  assert.equal((footer.match(/class="footer-home-link"/g) || []).length, 1);
  assert.ok(footer.includes('href="' + homeUrl + '"'));
  assert.doesNotMatch(indexHtml.slice(0, start), 'class="footer-home-link"');
});

test('revision history has the same footer destination without changing document navigation', () => {
  const start = historyHtml.indexOf('<footer class="history-footer">');
  const end = historyHtml.indexOf('</footer>', start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);

  const footer = historyHtml.slice(start, end);
  assert.equal((footer.match(/class="footer-home-link"/g) || []).length, 1);
  assert.ok(footer.includes('href="' + homeUrl + '"'));
  assert.doesNotMatch(historyHtml.slice(0, start), 'href="' + homeUrl + '"');
});

test('community link remains subtle, keyboard-accessible, and responsive', () => {
  assert.match(css, /\.footer-home-link\s*\{/);
  assert.match(css, /\.footer-home-link:hover/);
  assert.match(css, /\.footer-home-link:focus-visible/);
  assert.match(css, /\.site-footer-meta\s*\{/);
  assert.match(css, /\.history-footer \.footer-home-link/);
  assert.match(css, /@media \(max-width: 820px\)[\s\S]*?\.site-footer-meta/);
});
