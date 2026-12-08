const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const terms = fs.readFileSync(path.join(root, 'terms.html'), 'utf8');
const privacy = fs.readFileSync(path.join(root, 'privacy.html'), 'utf8');
const styles = fs.readFileSync(path.join(root, 'legal.css'), 'utf8');

test('legal documents are available in the shared bottom navigation, not the sidebar', () => {
  const sidebar = index.match(/<aside id="sidebar"[\s\S]*?<\/aside>/)?.[0] || '';
  const bottomNav = index.match(/<nav class="mobile-document-nav"[\s\S]*?<\/nav>/)?.[0] || '';

  assert.doesNotMatch(sidebar, /\.\/terms\.html|\.\/privacy\.html/);
  assert.ok(bottomNav.includes('./terms.html'), 'bottom navigation is missing terms.html');
  assert.ok(bottomNav.includes('./privacy.html'), 'bottom navigation is missing privacy.html');

  for (const [html, href] of [[terms, './terms.html'], [privacy, './privacy.html']]) {
    const nav = html.match(/<nav class="mobile-document-nav"[\s\S]*?<\/nav>/)?.[0] || '';
    assert.ok(nav.includes('./index.html#bpa'), 'legal page is missing the BPA tab');
    assert.ok(nav.includes(href), 'legal page is missing its own tab');
    assert.match(nav, /aria-current="page"/);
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

test('privacy text describes verified Anireil data practices', () => {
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

test('legal pages provide accessible section navigation and responsive graphite styling', () => {
  assert.match(terms, /aria-label="Оглавление пользовательского соглашения"/);
  assert.match(privacy, /aria-label="Оглавление политики конфиденциальности"/);
  assert.match(terms, /href="#scope"/);
  assert.match(privacy, /href="#contact"/);
  assert.match(styles, /@media \(max-width: 1080px\)/);
  assert.match(styles, /@media \(max-width: 820px\)/);
  assert.match(styles, /@media \(max-width: 560px\)/);
  assert.match(styles, /prefers-reduced-motion: reduce/);
  assert.match(styles, /#aeb8bf/);
  assert.doesNotMatch(styles, /#bba0e6|#b99be8|#c4a5f0|rgba\(142, 104, 202/);
});
