'use strict';

function validateDocument(document, options = {}) {
  const requireComplete = Boolean(options.requireComplete);

  if (!document || typeof document !== 'object' || Array.isArray(document)) {
    return 'Документ имеет неверный формат.';
  }
  if (typeof document.title !== 'string' || document.title.length > 160 ||
      (requireComplete && !document.title.trim())) {
    return 'Укажи корректное название документа.';
  }
  if (typeof document.description !== 'string' || document.description.length > 500) {
    return 'Описание слишком длинное или имеет неверный формат.';
  }
  if (!Array.isArray(document.chapters) || document.chapters.length > 60) {
    return 'Количество глав должно быть от 0 до 60.';
  }
  if (requireComplete && document.chapters.length === 0) {
    return 'Добавь хотя бы одну главу перед публикацией.';
  }

  const chapterNumbers = new Set();
  const articleIds = new Set();

  for (const chapter of document.chapters) {
    if (!chapter || typeof chapter !== 'object' || Array.isArray(chapter)) {
      return 'Найдена некорректная глава.';
    }

    const number = Number(chapter.number);
    if (!Number.isInteger(number) || number < 1 || number > 99 || chapterNumbers.has(number)) {
      return 'Номер каждой главы должен быть целым, уникальным числом от 1 до 99.';
    }
    chapterNumbers.add(number);

    if (typeof chapter.title !== 'string' || chapter.title.length > 180 ||
        (requireComplete && !chapter.title.trim())) {
      return 'У главы ' + number + ' некорректное название.';
    }
    if (!Array.isArray(chapter.articles) || chapter.articles.length > 200 ||
        (requireComplete && chapter.articles.length === 0)) {
      return 'В главе ' + number + ' должна быть хотя бы одна статья (не более 200).';
    }

    for (const article of chapter.articles) {
      if (!article || typeof article !== 'object' || Array.isArray(article)) {
        return 'В главе ' + number + ' найдена некорректная статья.';
      }

      const id = String(article.id || '').trim();
      if (id && (!/^\d{1,2}\.\d{1,3}$/.test(id) || !id.startsWith(String(number) + '.'))) {
        return 'Номер статьи «' + id + '» должен соответствовать главе ' + number + '.';
      }
      if (id && articleIds.has(id)) {
        return 'Номер статьи «' + id + '» повторяется.';
      }
      if (requireComplete && !id) {
        return 'У каждой опубликованной статьи должен быть номер.';
      }
      if (id) articleIds.add(id);

      if (typeof article.title !== 'string' || article.title.length > 200 ||
          (requireComplete && !article.title.trim())) {
        return 'У статьи ' + (id || 'без номера') + ' некорректное название.';
      }
      if (typeof article.text !== 'string' || article.text.length > 12000 ||
          (requireComplete && !article.text.trim())) {
        return 'У статьи ' + (id || 'без номера') + ' отсутствует текст или он слишком длинный.';
      }
    }
  }

  return null;
}

function normalizeDocument(document) {
  return {
    _id: 'bpa',
    title: String(document.title || '').trim(),
    shortTitle: 'БПА',
    description: String(document.description || '').trim(),
    chapters: document.chapters
      .slice()
      .sort((a, b) => Number(a.number) - Number(b.number))
      .map((chapter) => ({
        number: Number(chapter.number),
        title: String(chapter.title || '').trim(),
        articles: chapter.articles.map((article) => ({
          id: String(article.id || '').trim(),
          title: String(article.title || '').trim(),
          text: String(article.text || '').trim()
        }))
      }))
  };
}

function diffDocuments(previous, next) {
  const collect = (document) => {
    const articles = new Map();
    for (const chapter of (document && document.chapters) || []) {
      for (const article of chapter.articles || []) {
        articles.set(article.id, {
          article,
          sectionTitle: chapter.title
        });
      }
    }
    return articles;
  };

  const oldArticles = collect(previous);
  const newArticles = collect(next);
  const ids = new Set([...oldArticles.keys(), ...newArticles.keys()]);
  const changes = [];

  for (const id of ids) {
    const beforeEntry = oldArticles.get(id);
    const afterEntry = newArticles.get(id);

    if (!beforeEntry || !afterEntry) {
      const selected = afterEntry || beforeEntry;
      changes.push({
        type: afterEntry ? 'added' : 'removed',
        articleId: id,
        title: selected.article.title,
        before: beforeEntry ? { article: beforeEntry.article, sectionTitle: beforeEntry.sectionTitle } : null,
        after: afterEntry ? { article: afterEntry.article, sectionTitle: afterEntry.sectionTitle } : null
      });
      continue;
    }

    const contentChanged = JSON.stringify(beforeEntry.article) !== JSON.stringify(afterEntry.article);
    const sectionChanged = beforeEntry.sectionTitle !== afterEntry.sectionTitle;
    if (contentChanged || sectionChanged) {
      changes.push({
        type: sectionChanged && !contentChanged ? 'moved' : 'modified',
        articleId: id,
        title: afterEntry.article.title,
        before: { article: beforeEntry.article, sectionTitle: beforeEntry.sectionTitle },
        after: { article: afterEntry.article, sectionTitle: afterEntry.sectionTitle }
      });
    }
  }

  return changes;
}

module.exports = {
  validateDocument,
  normalizeDocument,
  diffDocuments
};
