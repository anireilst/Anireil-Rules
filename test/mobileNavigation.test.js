'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const historyHtml = fs.readFileSync(path.join(root, 'history.html'), 'utf8');
const appJs = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const styles = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');

const documentIds = ['constitution', 'codex', 'prohibitions'];

test('main page exposes all three documents in the mobile bottom navigation', () => {
  assert.match(indexHtml, /class="mobile-document-nav"/);
  for (const id of documentIds) {
    assert.match(indexHtml, new RegExp('data-doc-link="' + id + '"'));
  }
});

test('history page also provides direct mobile access to all documents', () => {
  assert.match(historyHtml, /class="mobile-document-nav"/);
  for (const id of documentIds) {
    assert.ok(historyHtml.includes('./index.html#' + id));
  }
});

test('document navigation keeps the active item and current page semantics in sync', () => {
  assert.match(appJs, /link\.classList\.toggle\('active', isActive\)/);
  assert.match(appJs, /link\.setAttribute\('aria-current', 'page'\)/);
  assert.match(appJs, /link\.removeAttribute\('aria-current'\)/);
});

test('new visitors receive guidance pointing participants to the Codex', () => {
  assert.match(indexHtml, /Правила для участников находятся в разделе «Кодекс»/);
  assert.match(indexHtml, /class="participant-rules-notice-link" href="#codex" data-doc-link="codex"/);
  assert.match(appJs, /anireil-rules-participant-notice-dismissed/);
  assert.match(appJs, /showParticipantRulesNotice\(\)/);
});

test('mobile navigation is fixed, safe-area aware, and hidden from print layouts', () => {
  assert.match(styles, /position:\s*fixed/);
  assert.match(styles, /env\(safe-area-inset-bottom/);
  assert.match(styles, /@media print[\s\S]*?\.mobile-document-nav[\s\S]*?display:\s*none/);
  const hiddenNoticeStart = styles.indexOf('.participant-rules-notice[hidden] {');
  assert.notEqual(hiddenNoticeStart, -1);
  const hiddenNoticeEnd = styles.indexOf('}', hiddenNoticeStart);
  assert.ok(styles.slice(hiddenNoticeStart, hiddenNoticeEnd).includes('display: none !important;'));
});
