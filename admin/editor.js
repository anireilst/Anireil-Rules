'use strict';

const state = {
  document: null,
  updatedAt: null,
  publishedEdition: 0,
  selectedChapter: 0,
  dirty: false,
  revisions: []
};

const $ = (selector) => document.querySelector(selector);
const elements = {
  authScreen: $('#authScreen'),
  editorApp: $('#editorApp'),
  loginForm: $('#loginForm'),
  passwordInput: $('#passwordInput'),
  loginButton: $('#loginButton'),
  loginMessage: $('#loginMessage'),
  chapterList: $('#chapterList'),
  chapterCount: $('#chapterCount'),
  addChapterButton: $('#addChapterButton'),
  emptyAddChapterButton: $('#emptyAddChapterButton'),
  emptyChapterState: $('#emptyChapterState'),
  activeChapterEditor: $('#activeChapterEditor'),
  documentTitle: $('#documentTitle'),
  documentDescription: $('#documentDescription'),
  chapterHeading: $('#chapterHeading'),
  chapterEyebrow: $('#chapterEyebrow'),
  chapterTitle: $('#chapterTitle'),
  chapterNumber: $('#chapterNumber'),
  articleEditorList: $('#articleEditorList'),
  addArticleButton: $('#addArticleButton'),
  moveChapterUp: $('#moveChapterUp'),
  moveChapterDown: $('#moveChapterDown'),
  deleteChapterButton: $('#deleteChapterButton'),
  saveDraftButton: $('#saveDraftButton'),
  publishButton: $('#publishButton'),
  saveState: $('#saveState'),
  publicationInfo: $('#publicationInfo'),
  revisionList: $('#revisionList'),
  reloadHistoryButton: $('#reloadHistoryButton'),
  logoutButton: $('#logoutButton'),
  publishDialog: $('#publishDialog'),
  publishForm: $('#publishForm'),
  publishSummary: $('#publishSummary'),
  confirmPublishButton: $('#confirmPublishButton'),
  toast: $('#toast')
};

async function api(path, options = {}) {
  const response = await fetch(path, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && path !== '/api/admin/login') showLogin();
    throw new Error(payload.error || 'Не удалось выполнить запрос.');
  }
  return payload;
}

function showToast(message) {
  elements.toast.textContent = message;
  elements.toast.hidden = false;
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => { elements.toast.hidden = true; }, 2600);
}

function markDirty() {
  state.dirty = true;
  elements.saveState.textContent = 'Есть несохранённые изменения';
  elements.saveState.classList.add('is-dirty');
}

function showLogin() {
  elements.authScreen.hidden = false;
  elements.editorApp.hidden = true;
  elements.passwordInput.value = '';
}

function showEditor() {
  elements.authScreen.hidden = true;
  elements.editorApp.hidden = false;
}

async function login(event) {
  event.preventDefault();
  elements.loginButton.disabled = true;
  elements.loginMessage.textContent = '';
  try {
    await api('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ password: elements.passwordInput.value })
    });
    await loadEditor();
  } catch (error) {
    elements.loginMessage.textContent = error.message;
  } finally {
    elements.loginButton.disabled = false;
  }
}

async function loadEditor() {
  const result = await api('/api/admin/draft');
  state.document = result.document;
  state.updatedAt = result.updatedAt;
  state.publishedEdition = result.publishedEdition || 0;
  state.selectedChapter = Math.min(state.selectedChapter, Math.max(0, state.document.chapters.length - 1));
  state.dirty = false;
  showEditor();
  renderAll();
  await loadRevisions();
}

function renderAll() {
  elements.documentTitle.value = state.document.title || 'База правил Anireil';
  elements.documentDescription.value = state.document.description || '';
  elements.chapterCount.textContent = String(state.document.chapters.length);
  elements.publicationInfo.textContent = state.publishedEdition
    ? 'Опубликована редакция № ' + state.publishedEdition
    : 'Опубликованная редакция пока отсутствует';
  elements.saveState.textContent = 'Все изменения сохранены';
  elements.saveState.classList.remove('is-dirty');
  renderChapterList();
  renderActiveChapter();
}

function renderChapterList() {
  elements.chapterList.replaceChildren();
  state.document.chapters.forEach((chapter, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'chapter-item' + (index === state.selectedChapter ? ' active' : '');
    const number = document.createElement('span');
    number.className = 'chapter-item-index';
    number.textContent = String(chapter.number).padStart(2, '0');
    const title = document.createElement('span');
    title.className = 'chapter-item-name';
    title.textContent = chapter.title || 'Без названия';
    const count = document.createElement('span');
    count.className = 'chapter-item-count';
    count.textContent = String(chapter.articles.length);
    button.append(number, title, count);
    button.addEventListener('click', () => {
      state.selectedChapter = index;
      renderChapterList();
      renderActiveChapter();
    });
    elements.chapterList.append(button);
  });
}

function renderActiveChapter() {
  const chapter = state.document.chapters[state.selectedChapter];
  const empty = !chapter;
  elements.emptyChapterState.hidden = !empty;
  elements.activeChapterEditor.hidden = empty;
  if (empty) return;

  elements.chapterHeading.textContent = 'Глава ' + chapter.number;
  elements.chapterEyebrow.textContent = 'CHAPTER ' + String(chapter.number).padStart(2, '0');
  elements.chapterTitle.value = chapter.title;
  elements.chapterNumber.value = chapter.number;
  elements.moveChapterUp.disabled = state.selectedChapter === 0;
  elements.moveChapterDown.disabled = state.selectedChapter >= state.document.chapters.length - 1;
  renderArticles();
}

function bindTextInput(element, onInput) {
  element.addEventListener('input', onInput);
}

function renderArticles() {
  const chapter = state.document.chapters[state.selectedChapter];
  elements.articleEditorList.replaceChildren();

  chapter.articles.forEach((article, index) => {
    const card = document.createElement('article');
    card.className = 'article-editor-card';

    const head = document.createElement('div');
    head.className = 'article-card-head';
    const label = document.createElement('span');
    label.className = 'article-card-label';
    label.textContent = 'ARTICLE ' + String(index + 1).padStart(2, '0');

    const actions = document.createElement('div');
    actions.className = 'article-card-actions';
    const up = makeIconButton('↑', 'Переместить статью выше', () => moveArticle(index, -1));
    const down = makeIconButton('↓', 'Переместить статью ниже', () => moveArticle(index, 1));
    up.disabled = index === 0;
    down.disabled = index === chapter.articles.length - 1;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'button button-danger-quiet';
    remove.textContent = 'Удалить';
    remove.addEventListener('click', () => {
      if (!confirm('Удалить статью ' + article.id + '?')) return;
      chapter.articles.splice(index, 1);
      markDirty();
      renderActiveChapter();
      renderChapterList();
    });
    actions.append(up, down, remove);
    head.append(label, actions);

    const fields = document.createElement('div');
    fields.className = 'article-fields';

    const idLabel = document.createElement('label');
    idLabel.textContent = 'Номер';
    const idInput = document.createElement('input');
    idInput.value = article.id;
    idInput.maxLength = 6;
    idInput.setAttribute('aria-label', 'Номер статьи');
    idInput.addEventListener('input', () => { article.id = idInput.value; markDirty(); });
    idLabel.append(idInput);

    const titleLabel = document.createElement('label');
    titleLabel.textContent = 'Название';
    const titleInput = document.createElement('input');
    titleInput.value = article.title;
    titleInput.maxLength = 200;
    titleInput.setAttribute('aria-label', 'Название статьи');
    titleInput.addEventListener('input', () => { article.title = titleInput.value; markDirty(); });
    titleLabel.append(titleInput);

    const textLabel = document.createElement('label');
    textLabel.textContent = 'Полный текст правила';
    const textArea = document.createElement('textarea');
    textArea.value = article.text;
    textArea.rows = 4;
    textArea.maxLength = 12000;
    textArea.setAttribute('aria-label', 'Полный текст статьи');
    textArea.addEventListener('input', () => { article.text = textArea.value; markDirty(); });
    textLabel.append(textArea);

    fields.append(idLabel, titleLabel);
    card.append(head, fields, textLabel);
    elements.articleEditorList.append(card);
  });
}

function makeIconButton(text, label, callback) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'icon-button';
  button.textContent = text;
  button.title = label;
  button.setAttribute('aria-label', label);
  button.addEventListener('click', callback);
  return button;
}

function addChapter() {
  const used = new Set(state.document.chapters.map((chapter) => Number(chapter.number)));
  let number = 1;
  while (used.has(number)) number += 1;
  state.document.chapters.push({
    number,
    title: 'Новая глава',
    articles: []
  });
  state.document.chapters.sort((a, b) => a.number - b.number);
  state.selectedChapter = state.document.chapters.findIndex((chapter) => chapter.number === number);
  markDirty();
  renderAll();
}

function addArticle() {
  const chapter = state.document.chapters[state.selectedChapter];
  if (!chapter) return;
  const prefix = Number(chapter.number) + '.';
  const existing = chapter.articles
    .map((article) => Number(String(article.id).split('.')[1]))
    .filter(Number.isFinite);
  let next = 1;
  while (existing.includes(next)) next += 1;
  chapter.articles.push({
    id: prefix + next,
    title: '',
    text: ''
  });
  markDirty();
  renderActiveChapter();
  renderChapterList();
}

function moveArticle(index, offset) {
  const articles = state.document.chapters[state.selectedChapter].articles;
  const target = index + offset;
  if (target < 0 || target >= articles.length) return;
  [articles[index], articles[target]] = [articles[target], articles[index]];
  markDirty();
  renderActiveChapter();
}

function moveChapter(offset) {
  const target = state.selectedChapter + offset;
  if (target < 0 || target >= state.document.chapters.length) return;
  const chapters = state.document.chapters;
  [chapters[state.selectedChapter], chapters[target]] = [chapters[target], chapters[state.selectedChapter]];
  chapters.forEach((chapter, index) => {
    const nextNumber = index + 1;
    chapter.number = nextNumber;
    chapter.articles.forEach((article, articleIndex) => {
      const suffix = String(article.id).split('.')[1] || String(articleIndex + 1);
      article.id = nextNumber + '.' + suffix;
    });
  });
  state.selectedChapter = target;
  markDirty();
  renderChapterList();
  renderActiveChapter();
}

async function saveDraft() {
  elements.saveDraftButton.disabled = true;
  try {
    const result = await api('/api/admin/draft', {
      method: 'PUT',
      body: JSON.stringify({ document: state.document, expectedUpdatedAt: state.updatedAt })
    });
    state.updatedAt = result.updatedAt;
    state.dirty = false;
    elements.saveState.textContent = 'Сохранено ' + new Date(result.updatedAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    elements.saveState.classList.remove('is-dirty');
    showToast('Черновик сохранён в базе данных.');
  } catch (error) {
    showToast(error.message);
    throw error;
  } finally {
    elements.saveDraftButton.disabled = false;
  }
}

async function publishDraft(event) {
  if (event) event.preventDefault();
  elements.confirmPublishButton.disabled = true;
  try {
    if (state.dirty) await saveDraft();
    const summary = elements.publishSummary.value.trim();
    const result = await api('/api/admin/publish', {
      method: 'POST',
      body: JSON.stringify({ summary, expectedUpdatedAt: state.updatedAt })
    });
    state.publishedEdition = result.edition;
    state.dirty = false;
    elements.publishDialog.close();
    elements.publishSummary.value = '';
    await loadEditor();
    showToast('Опубликована редакция № ' + result.edition + '.');
  } catch (error) {
    showToast(error.message);
  } finally {
    elements.confirmPublishButton.disabled = false;
  }
}

async function loadRevisions() {
  try {
    const result = await api('/api/admin/revisions');
    state.revisions = result.revisions || [];
    elements.revisionList.replaceChildren();
    if (!state.revisions.length) {
      const message = document.createElement('p');
      message.className = 'muted small';
      message.textContent = 'Архив появится после первой публикации.';
      elements.revisionList.append(message);
      return;
    }

    state.revisions.forEach((revision) => {
      const card = document.createElement('article');
      card.className = 'revision-item';
      const title = document.createElement('strong');
      title.textContent = 'Редакция № ' + revision.edition;
      const description = document.createElement('p');
      description.textContent = (revision.summary || 'Без описания') + ' · ' +
        new Date(revision.publishedAt).toLocaleDateString('ru-RU');
      const restore = document.createElement('button');
      restore.type = 'button';
      restore.textContent = 'Восстановить как черновик';
      restore.addEventListener('click', () => restoreRevision(revision));
      card.append(title, description, restore);
      elements.revisionList.append(card);
    });
  } catch (error) {
    showToast(error.message);
  }
}

async function restoreRevision(revision) {
  if (!confirm('Загрузить редакцию № ' + revision.edition + ' в черновик? Текущий черновик будет заменён.')) return;
  try {
    const result = await api('/api/admin/restore/' + encodeURIComponent(revision.id), {
      method: 'POST',
      body: JSON.stringify({ expectedUpdatedAt: state.updatedAt })
    });
    await loadEditor();
    showToast('Редакция № ' + result.restoredEdition + ' загружена в черновик.');
  } catch (error) {
    showToast(error.message);
  }
}

async function logout() {
  try { await api('/api/admin/logout', { method: 'POST', body: JSON.stringify({}) }); } catch {}
  showLogin();
}

elements.loginForm.addEventListener('submit', login);
elements.documentTitle.addEventListener('input', () => { state.document.title = elements.documentTitle.value; markDirty(); });
elements.documentDescription.addEventListener('input', () => { state.document.description = elements.documentDescription.value; markDirty(); });
elements.addChapterButton.addEventListener('click', addChapter);
elements.emptyAddChapterButton.addEventListener('click', addChapter);
elements.addArticleButton.addEventListener('click', addArticle);
elements.saveDraftButton.addEventListener('click', () => saveDraft().catch(() => {}));
elements.publishButton.addEventListener('click', () => {
  if (!state.document.chapters.length) {
    showToast('Сначала добавь главы и статьи.');
    return;
  }
  elements.publishDialog.showModal();
});
elements.publishForm.addEventListener('submit', (event) => {
  if (event.submitter && event.submitter.value === 'cancel') return;
  publishDraft(event);
});
elements.moveChapterUp.addEventListener('click', () => moveChapter(-1));
elements.moveChapterDown.addEventListener('click', () => moveChapter(1));
elements.deleteChapterButton.addEventListener('click', () => {
  const chapter = state.document.chapters[state.selectedChapter];
  if (!chapter || !confirm('Удалить главу «' + chapter.title + '» вместе со всеми статьями?')) return;
  state.document.chapters.splice(state.selectedChapter, 1);
  state.selectedChapter = Math.max(0, state.selectedChapter - 1);
  markDirty();
  renderAll();
});
elements.chapterTitle.addEventListener('input', () => {
  const chapter = state.document.chapters[state.selectedChapter];
  if (!chapter) return;
  chapter.title = elements.chapterTitle.value;
  elements.chapterHeading.textContent = 'Глава ' + chapter.number + ' · ' + chapter.title;
  renderChapterList();
  markDirty();
});
elements.chapterNumber.addEventListener('change', () => {
  const chapter = state.document.chapters[state.selectedChapter];
  if (!chapter) return;
  const number = Number(elements.chapterNumber.value);
  if (!Number.isInteger(number) || number < 1 || number > 99) {
    elements.chapterNumber.value = chapter.number;
    showToast('Номер главы должен быть от 1 до 99.');
    return;
  }
  chapter.number = number;
  chapter.articles.forEach((article, index) => {
    const tail = String(article.id).split('.')[1] || String(index + 1);
    article.id = number + '.' + tail;
  });
  state.document.chapters.sort((a, b) => a.number - b.number);
  state.selectedChapter = state.document.chapters.indexOf(chapter);
  markDirty();
  renderAll();
});
elements.reloadHistoryButton.addEventListener('click', loadRevisions);
elements.logoutButton.addEventListener('click', logout);

window.addEventListener('beforeunload', (event) => {
  if (!state.dirty) return;
  event.preventDefault();
  event.returnValue = '';
});

(async function init() {
  try {
    await api('/api/admin/me');
    await loadEditor();
  } catch (error) {
    showLogin();
  }
})();
