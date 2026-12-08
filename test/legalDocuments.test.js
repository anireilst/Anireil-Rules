const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const terms = fs.readFileSync(path.join(root, 'terms.html'), 'utf8');
const privacy = fs.readFileSync(path.join(root, 'privacy.html'), 'utf8');
const styles = fs.readFileSync(path.join(root, 'legal.css'), 'utf8');

test('legal documents are discoverable from the BPA site navigation', () => {
  for (const href of ['./terms.html', './privacy.html']) {
    assert.ok(index.includes(href), 'index.html is missing ' + href);
  }
  assert.match(terms, /Пользовательское соглашение/);
  assert.match(privacy, /Политика конфиденциальности/);
  assert.match(terms, /aria-current="page"/);
  assert.match(privacy, /aria-current="page"/);
});

test('legal pages use neutral public-facing wording and contain no owner-status notices', () => {
  for (const html of [terms, privacy]) {
    assert.match(html, /Редакция 0\.1/);
    assert.match(html, /Обновлено 8 декабря 2026 года/);
    assert.match(html, /legal\.css/);
    assert.match(html, /<html lang="ru">/);
    assert.doesNotMatch(html, /Проект для согласования|несовершеннолетний|несовершеннолетние/i);
    assert.doesNotMatch(html, /правовой статус владельца|не является юридическим документом/i);
  }
});

test('privacy text describes only verified Anireil data practices and flags remaining checks', () => {
  for (const phrase of [
    'Telegram ID',
    'Anireil ID',
    'День и месяц',
    'локальном хранилище браузера',
    'до 7 дней',
    'закрытом Telegram-канале',
    'Render',
    'MongoDB Atlas',
    'GitHub Pages'
  ]) {
    assert.ok(privacy.includes(phrase), 'Privacy policy is missing: ' + phrase);
  }
  assert.match(privacy, /не продаются/);
  assert.match(privacy, /Обращения и обновления/);
  assert.doesNotMatch(privacy, /lex\.uz|ЗРУ-1125|статье 21/);
});

test('legal pages provide accessible section navigation and responsive styling', () => {
  assert.match(terms, /aria-label="Оглавление пользовательского соглашения"/);
  assert.match(privacy, /aria-label="Оглавление политики конфиденциальности"/);
  assert.match(terms, /href="#scope"/);
  assert.match(privacy, /href="#minors"/);
  assert.match(styles, /@media \(max-width: 820px\)/);
  assert.match(styles, /@media \(max-width: 560px\)/);
  assert.match(styles, /prefers-reduced-motion: reduce/);
});
