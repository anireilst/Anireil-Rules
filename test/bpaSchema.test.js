'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  validateDocument,
  normalizeDocument,
  diffDocuments
} = require('../lib/bpa-schema');

function makeDocument() {
  return {
    title: 'База правил Anireil',
    description: 'Официальный документ.',
    chapters: [
      {
        number: 1,
        title: 'Основы',
        articles: [
          { id: '1.1', title: 'Свобода', text: 'Участники свободны в своих интересах.' },
          { id: '1.2', title: 'Равенство', text: 'Правила одинаковы для всех.' }
        ]
      }
    ]
  };
}

test('draft validation allows unfinished chapter and article fields', () => {
  const draft = makeDocument();
  draft.chapters.push({
    number: 2,
    title: '',
    articles: [{ id: '2.1', title: '', text: '' }]
  });

  assert.equal(validateDocument(draft), null);
  assert.match(validateDocument(draft, { requireComplete: true }), /некорректное название|должен быть/i);
});

test('published document requires chapters and complete articles', () => {
  assert.match(validateDocument(makeDocument(), { requireComplete: true }) || '', /^$/);
  assert.match(validateDocument({ title: 'БПА', description: '', chapters: [] }, { requireComplete: true }), /хотя бы одну главу/);

  const incomplete = makeDocument();
  incomplete.chapters[0].articles[0].text = '';
  assert.match(validateDocument(incomplete, { requireComplete: true }), /отсутствует текст/);
});

test('chapter and article identifiers must be unique and consistent', () => {
  const duplicate = makeDocument();
  duplicate.chapters.push({
    number: 2,
    title: 'Другая глава',
    articles: [{ id: '1.1', title: 'Повтор', text: 'Текст.' }]
  });
  assert.match(validateDocument(duplicate), /повторяется/);

  const mismatch = makeDocument();
  mismatch.chapters[0].articles[0].id = '2.1';
  assert.match(validateDocument(mismatch), /должен соответствовать главе 1/);
});

test('normalization trims text and sorts chapters by their number', () => {
  const document = makeDocument();
  document.chapters.push({
    number: 3,
    title: '  Третья  ',
    articles: [{ id: '3.1', title: '  Новое  ', text: '  Текст  ' }]
  });
  document.chapters[0].title = '  Основы  ';

  const normalized = normalizeDocument(document);
  assert.deepEqual(normalized.chapters.map((chapter) => chapter.number), [1, 3]);
  assert.equal(normalized.chapters[0].title, 'Основы');
  assert.equal(normalized.chapters[1].articles[0].text, 'Текст');
});

test('revision diff identifies added, removed, modified and moved articles', () => {
  const before = makeDocument();
  const after = makeDocument();
  after.chapters[0].articles[0].text = 'Изменённый текст.';
  after.chapters[0].articles.splice(1, 1);
  after.chapters[0].articles.push({ id: '1.3', title: 'Добавлено', text: 'Новое правило.' });
  after.chapters.push({
    number: 2,
    title: 'Дополнительно',
    articles: [{ id: '1.4', title: 'Перенесено', text: 'Тот же текст.' }]
  });
  before.chapters[0].articles.push({ id: '1.4', title: 'Перенесено', text: 'Тот же текст.' });

  const changes = diffDocuments(before, after);
  const types = changes.map((change) => change.type).sort();
  assert.deepEqual(types, ['added', 'modified', 'moved', 'removed']);
});
