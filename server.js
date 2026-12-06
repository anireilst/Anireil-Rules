'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { MongoClient, ObjectId } = require('mongodb');

const PORT = Number(process.env.PORT || 10000);
const DATABASE_NAME = process.env.DATABASE_NAME || 'anireil_rules';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const ADMIN_COOKIE = 'anireil_rules_admin';
const SESSION_TTL_SECONDS = 8 * 60 * 60;
const MAX_BODY_BYTES = 1024 * 1024;
const ALLOWED_ORIGINS = new Set(
  String(process.env.ALLOWED_ORIGINS || 'https://anireilst.github.io')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
);

const ROOT = __dirname;
const ADMIN_DIR = path.join(ROOT, 'admin');
const SEED_DOCUMENT = {
  _id: 'bpa',
  title: 'База правил Anireil',
  shortTitle: 'БПА',
  description: 'Единый официальный документ, определяющий правила сообщества и ресурсов Anireil.',
  chapters: [],
  status: 'draft',
  edition: 0,
  updatedAt: null,
  publishedAt: null
};

let mongoClient;
let database;
const loginAttempts = new Map();

function sendJson(response, statusCode, payload, extraHeaders = {}) {
  response.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders
  });
  response.end(JSON.stringify(payload));
}

function setCors(request, response) {
  const origin = request.headers.origin;
  if (!origin || !ALLOWED_ORIGINS.has(origin)) return true;

  response.setHeader('Access-Control-Allow-Origin', origin);
  response.setHeader('Vary', 'Origin');
  response.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  return true;
}

function parseCookies(header = '') {
  return Object.fromEntries(
    header.split(';').map((part) => {
      const index = part.indexOf('=');
      if (index < 0) return ['', ''];
      return [part.slice(0, index).trim(), decodeURIComponent(part.slice(index + 1).trim())];
    }).filter(([key]) => key)
  );
}

function signSession(expiresAt) {
  return crypto.createHmac('sha256', ADMIN_PASSWORD).update(String(expiresAt)).digest('base64url');
}

function createSessionCookie() {
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const value = String(expiresAt) + '.' + signSession(expiresAt);
  return ADMIN_COOKIE + '=' + encodeURIComponent(value) + '; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=' + SESSION_TTL_SECONDS;
}

function clearSessionCookie() {
  return ADMIN_COOKIE + '=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0';
}

function isAuthenticated(request) {
  if (!ADMIN_PASSWORD) return false;

  const token = parseCookies(request.headers.cookie || '')[ADMIN_COOKIE];
  if (!token) return false;

  const parts = token.split('.');
  const timestamp = Number(parts[0]);
  const signature = parts[1];
  if (!Number.isInteger(timestamp) || timestamp <= Math.floor(Date.now() / 1000) || !signature) return false;

  const expected = signSession(timestamp);
  const suppliedBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  return suppliedBuffer.length === expectedBuffer.length &&
    crypto.timingSafeEqual(suppliedBuffer, expectedBuffer);
}

function sameOrigin(request) {
  const origin = request.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === request.headers.host;
  } catch {
    return false;
  }
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    let body = '';
    let size = 0;

    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Запрос слишком большой.'), { statusCode: 413 }));
        request.destroy();
        return;
      }
      body += chunk;
    });

    request.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(Object.assign(new Error('Некорректный JSON.'), { statusCode: 400 }));
      }
    });
    request.on('error', reject);
  });
}

function getClientAddress(request) {
  return String(request.headers['x-forwarded-for'] || request.socket.remoteAddress || '')
    .split(',')[0].trim();
}

function checkLoginRateLimit(request) {
  const key = getClientAddress(request);
  const now = Date.now();
  const recent = (loginAttempts.get(key) || []).filter((time) => now - time < 15 * 60 * 1000);
  loginAttempts.set(key, recent);
  return recent.length < 5;
}

function recordLoginFailure(request) {
  const key = getClientAddress(request);
  const recent = loginAttempts.get(key) || [];
  recent.push(Date.now());
  loginAttempts.set(key, recent);
}

function safeEqual(left, right) {
  const leftBuffer = Buffer.from(String(left));
  const rightBuffer = Buffer.from(String(right));
  return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function validateDocument(document) {
  if (!document || typeof document !== 'object' || Array.isArray(document)) {
    return 'Документ имеет неверный формат.';
  }
  if (typeof document.title !== 'string' || !document.title.trim() || document.title.length > 160) {
    return 'Укажи корректное название документа.';
  }
  if (typeof document.description !== 'string' || document.description.length > 500) {
    return 'Описание слишком длинное.';
  }
  if (!Array.isArray(document.chapters) || document.chapters.length > 60) {
    return 'Количество глав должно быть от 0 до 60.';
  }

  const chapterNumbers = new Set();
  const articleIds = new Set();

  for (const chapter of document.chapters) {
    if (!chapter || typeof chapter !== 'object' || Array.isArray(chapter)) return 'Найдена некорректная глава.';
    const number = Number(chapter.number);
    if (!Number.isInteger(number) || number < 1 || number > 99 || chapterNumbers.has(number)) {
      return 'Номер каждой главы должен быть целым, уникальным числом от 1 до 99.';
    }
    chapterNumbers.add(number);

    if (typeof chapter.title !== 'string' || !chapter.title.trim() || chapter.title.length > 180) {
      return 'У главы ' + number + ' некорректное название.';
    }
    if (!Array.isArray(chapter.articles) || chapter.articles.length < 1 || chapter.articles.length > 200) {
      return 'В главе ' + number + ' должна быть хотя бы одна статья (не более 200).';
    }

    for (const article of chapter.articles) {
      if (!article || typeof article !== 'object') return 'В главе ' + number + ' найдена некорректная статья.';
      const id = String(article.id || '').trim();
      if (!/^\d{1,2}\.\d{1,3}$/.test(id) || articleIds.has(id)) {
        return 'Номер статьи «' + (id || 'пусто') + '» неверен или повторяется.';
      }
      articleIds.add(id);
      if (typeof article.title !== 'string' || !article.title.trim() || article.title.length > 200) {
        return 'У статьи ' + id + ' некорректное название.';
      }
      if (typeof article.text !== 'string' || !article.text.trim() || article.text.length > 12000) {
        return 'У статьи ' + id + ' отсутствует текст или он слишком длинный.';
      }
    }
  }

  return null;
}

function normalizeDocument(document) {
  return {
    _id: 'bpa',
    title: document.title.trim(),
    shortTitle: 'БПА',
    description: document.description.trim(),
    chapters: document.chapters
      .slice()
      .sort((a, b) => Number(a.number) - Number(b.number))
      .map((chapter) => ({
        number: Number(chapter.number),
        title: chapter.title.trim(),
        articles: chapter.articles.map((article) => ({
          id: String(article.id).trim(),
          title: article.title.trim(),
          text: article.text.trim()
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

function toPublicRules(document) {
  const publication = {
    edition: document.edition,
    revisionId: String(document.revisionId || ''),
    updatedAt: document.publishedAt,
    documents: {
      bpa: {
        edition: document.edition,
        revisionId: String(document.revisionId || ''),
        updatedAt: document.publishedAt
      }
    }
  };

  return {
    meta: {
      documents: [{
        id: 'bpa',
        title: document.title,
        shortTitle: 'БПА',
        description: document.description
      }],
      publication
    },
    bpa: {
      chapters: document.chapters.map((chapter) => ({
        chapter: chapter.number,
        title: chapter.title,
        articles: chapter.articles
      }))
    }
  };
}

async function getDraftCollection() {
  return database.collection('bpa_drafts');
}

async function getPublishedCollection() {
  return database.collection('bpa_documents');
}

async function getRevisionCollection() {
  return database.collection('bpa_revisions');
}

async function ensureDraft() {
  const drafts = await getDraftCollection();
  let draft = await drafts.findOne({ _id: 'bpa' });
  if (draft) return draft;

  const published = await (await getPublishedCollection()).findOne({ _id: 'bpa' });
  const now = new Date();
  const initial = {
    ...(published || SEED_DOCUMENT),
    status: 'draft',
    updatedAt: now,
    sourceEdition: published ? published.edition : 0
  };

  try {
    await drafts.insertOne(initial);
    return initial;
  } catch (error) {
    if (error.code === 11000) return drafts.findOne({ _id: 'bpa' });
    throw error;
  }
}

async function handleApi(request, response, url) {
  setCors(request, response);

  if (request.method === 'OPTIONS') {
    if (request.headers.origin && !ALLOWED_ORIGINS.has(request.headers.origin)) {
      return sendJson(response, 403, { error: 'Origin is not allowed.' });
    }
    response.writeHead(204, {
      'Access-Control-Allow-Origin': request.headers.origin || '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Vary': 'Origin'
    });
    return response.end();
  }

  if (url.pathname === '/api/health' && request.method === 'GET') {
    return sendJson(response, 200, {
      ok: true,
      database: DATABASE_NAME,
      configured: Boolean(process.env.MONGODB_URI && ADMIN_PASSWORD)
    });
  }

  if (url.pathname === '/api/rules' && request.method === 'GET') {
    if (request.headers.origin && !ALLOWED_ORIGINS.has(request.headers.origin)) {
      return sendJson(response, 403, { error: 'Origin is not allowed.' });
    }
    const published = await (await getPublishedCollection()).findOne({ _id: 'bpa' });
    if (!published) return sendJson(response, 404, { error: 'БПА ещё не опубликована.' });
    return sendJson(response, 200, toPublicRules(published), {
      'Access-Control-Allow-Origin': request.headers.origin || '*'
    });
  }

  if (url.pathname === '/api/history' && request.method === 'GET') {
    if (request.headers.origin && !ALLOWED_ORIGINS.has(request.headers.origin)) {
      return sendJson(response, 403, { error: 'Origin is not allowed.' });
    }
    const revisions = await (await getRevisionCollection())
      .find({ documentId: 'bpa' }, { projection: { snapshot: 0 } })
      .sort({ edition: -1 })
      .limit(100)
      .toArray();
    return sendJson(response, 200, {
      documents: {
        bpa: {
          revisions: revisions.map((item) => ({
            id: String(item._id),
            edition: item.edition,
            publishedAt: item.publishedAt,
            summary: item.summary,
            changeCount: item.changeCount || 0,
            articleCount: item.articleCount || 0,
            changes: item.changes || [],
            snapshot: 'api/revisions/' + String(item._id) + '/snapshot'
          }))
        }
      }
    }, { 'Access-Control-Allow-Origin': request.headers.origin || '*' });
  }

  const snapshotMatch = url.pathname.match(/^\/api\/revisions\/([a-f0-9]{24})\/snapshot$/i);
  if (snapshotMatch && request.method === 'GET') {
    if (request.headers.origin && !ALLOWED_ORIGINS.has(request.headers.origin)) {
      return sendJson(response, 403, { error: 'Origin is not allowed.' });
    }
    const revision = await (await getRevisionCollection()).findOne({
      _id: new ObjectId(snapshotMatch[1]),
      documentId: 'bpa'
    });
    if (!revision) return sendJson(response, 404, { error: 'Архивная редакция не найдена.' });
    return sendJson(response, 200, {
      edition: revision.edition,
      publishedAt: revision.publishedAt,
      content: {
        sections: revision.snapshot.chapters.map((chapter) => ({
          title: chapter.title,
          articles: chapter.articles
        }))
      }
    }, { 'Access-Control-Allow-Origin': request.headers.origin || '*' });
  }

  if (url.pathname.startsWith('/api/admin/')) {
    if (!sameOrigin(request)) return sendJson(response, 403, { error: 'Недопустимый источник запроса.' });

    if (url.pathname === '/api/admin/login' && request.method === 'POST') {
      if (!ADMIN_PASSWORD) return sendJson(response, 503, { error: 'Пароль администратора ещё не настроен.' });
      if (!checkLoginRateLimit(request)) {
        return sendJson(response, 429, { error: 'Слишком много попыток. Попробуй позже.' });
      }
      const body = await readJson(request);
      if (!safeEqual(body && body.password || '', ADMIN_PASSWORD)) {
        recordLoginFailure(request);
        return sendJson(response, 401, { error: 'Неверный пароль.' });
      }
      loginAttempts.delete(getClientAddress(request));
      return sendJson(response, 200, { ok: true }, { 'Set-Cookie': createSessionCookie() });
    }

    if (url.pathname === '/api/admin/logout' && request.method === 'POST') {
      return sendJson(response, 200, { ok: true }, { 'Set-Cookie': clearSessionCookie() });
    }

    if (!isAuthenticated(request)) {
      return sendJson(response, 401, { error: 'Требуется авторизация.' });
    }

    if (url.pathname === '/api/admin/me' && request.method === 'GET') {
      return sendJson(response, 200, { authenticated: true });
    }

    if (url.pathname === '/api/admin/draft' && request.method === 'GET') {
      const draft = await ensureDraft();
      const published = await (await getPublishedCollection()).findOne({ _id: 'bpa' });
      return sendJson(response, 200, {
        document: normalizeDocument(draft),
        updatedAt: draft.updatedAt || null,
        publishedEdition: published ? published.edition : 0
      });
    }

    if (url.pathname === '/api/admin/draft' && request.method === 'PUT') {
      const body = await readJson(request);
      const validationError = validateDocument(body.document);
      if (validationError) return sendJson(response, 400, { error: validationError });

      const drafts = await getDraftCollection();
      const current = await drafts.findOne({ _id: 'bpa' });
      if (!current) return sendJson(response, 409, { error: 'Черновик ещё не создан. Обнови страницу.' });

      const expected = body.expectedUpdatedAt ? new Date(body.expectedUpdatedAt) : null;
      if (expected && current.updatedAt && expected.getTime() !== new Date(current.updatedAt).getTime()) {
        return sendJson(response, 409, {
          error: 'Черновик изменился в другой сессии. Обнови страницу, чтобы не затереть чужие изменения.'
        });
      }

      const now = new Date();
      const next = normalizeDocument(body.document);
      const updateResult = await drafts.updateOne(
        { _id: 'bpa', updatedAt: current.updatedAt },
        { $set: { ...next, status: 'draft', updatedAt: now } }
      );
      if (!updateResult.modifiedCount) {
        return sendJson(response, 409, { error: 'Черновик уже изменён в другой сессии. Обнови страницу.' });
      }
      return sendJson(response, 200, { ok: true, updatedAt: now });
    }

    if (url.pathname === '/api/admin/revisions' && request.method === 'GET') {
      const revisions = await (await getRevisionCollection())
        .find({ documentId: 'bpa' }, { projection: { snapshot: 0, changes: 0 } })
        .sort({ edition: -1 })
        .limit(100)
        .toArray();
      return sendJson(response, 200, {
        revisions: revisions.map((item) => ({
          id: String(item._id),
          edition: item.edition,
          publishedAt: item.publishedAt,
          summary: item.summary,
          articleCount: item.articleCount || 0
        }))
      });
    }

    if (url.pathname === '/api/admin/publish' && request.method === 'POST') {
      const body = await readJson(request);
      const drafts = await getDraftCollection();
      const draft = await drafts.findOne({ _id: 'bpa' });
      if (!draft) return sendJson(response, 404, { error: 'Черновик не найден.' });
      const validationError = validateDocument(draft);
      if (validationError) return sendJson(response, 400, { error: validationError });
      if (!draft.chapters.length) return sendJson(response, 400, { error: 'Добавь хотя бы одну главу перед публикацией.' });

      const publishedCollection = await getPublishedCollection();
      const revisions = await getRevisionCollection();
      const session = mongoClient.startSession();
      let publication;

      try {
        await session.withTransaction(async () => {
          const currentDraft = await drafts.findOne({ _id: 'bpa' }, { session });
          if (!currentDraft) throw Object.assign(new Error('Черновик не найден.'), { statusCode: 404 });
          if (body.expectedUpdatedAt && currentDraft.updatedAt &&
              new Date(body.expectedUpdatedAt).getTime() !== new Date(currentDraft.updatedAt).getTime()) {
            throw Object.assign(new Error('Черновик изменился в другой сессии. Обнови страницу перед публикацией.'), { statusCode: 409 });
          }
          const currentValidationError = validateDocument(currentDraft);
          if (currentValidationError) throw Object.assign(new Error(currentValidationError), { statusCode: 400 });
          const previous = await publishedCollection.findOne({ _id: 'bpa' }, { session });
          const edition = previous ? previous.edition + 1 : 1;
          const publishedAt = new Date();
          const snapshot = normalizeDocument(currentDraft);
          const changes = diffDocuments(previous, snapshot);
          const revisionId = new ObjectId();

          await revisions.insertOne({
            _id: revisionId,
            documentId: 'bpa',
            edition,
            publishedAt,
            summary: String(body.summary || '').trim().slice(0, 300) || ('Опубликована редакция № ' + edition + '.'),
            articleCount: snapshot.chapters.reduce((count, chapter) => count + chapter.articles.length, 0),
            changeCount: changes.length,
            changes,
            snapshot
          }, { session });

          await publishedCollection.updateOne(
            { _id: 'bpa' },
            { $set: { ...snapshot, edition, revisionId: String(revisionId), status: 'published', publishedAt } },
            { upsert: true, session }
          );

          await drafts.updateOne(
            { _id: 'bpa' },
            { $set: { sourceEdition: edition, updatedAt: new Date(), status: 'draft' } },
            { session }
          );

          publication = { edition, publishedAt };
        });
      } finally {
        await session.endSession();
      }

      return sendJson(response, 200, { ok: true, ...publication });
    }

    const restoreMatch = url.pathname.match(/^\/api\/admin\/restore\/([a-f0-9]{24})$/i);
    if (restoreMatch && request.method === 'POST') {
      const body = await readJson(request);
      const revision = await (await getRevisionCollection()).findOne({ _id: new ObjectId(restoreMatch[1]), documentId: 'bpa' });
      if (!revision) return sendJson(response, 404, { error: 'Редакция не найдена.' });
      const drafts = await getDraftCollection();
      const current = await drafts.findOne({ _id: 'bpa' });
      if (!current) return sendJson(response, 409, { error: 'Черновик не найден. Обнови страницу.' });
      if (body.expectedUpdatedAt && current.updatedAt &&
          new Date(body.expectedUpdatedAt).getTime() !== new Date(current.updatedAt).getTime()) {
        return sendJson(response, 409, { error: 'Черновик изменился в другой сессии. Обнови страницу.' });
      }
      const now = new Date();
      const result = await drafts.updateOne(
        { _id: 'bpa', updatedAt: current.updatedAt },
        { $set: { ...revision.snapshot, _id: 'bpa', status: 'draft', updatedAt: now, sourceEdition: revision.edition } },
        { upsert: false }
      );
      if (!result.modifiedCount) return sendJson(response, 409, { error: 'Черновик уже изменился. Обнови страницу.' });
      return sendJson(response, 200, { ok: true, restoredEdition: revision.edition, updatedAt: now });
    }

    return sendJson(response, 404, { error: 'Метод панели управления не найден.' });
  }

  return sendJson(response, 404, { error: 'Маршрут API не найден.' });
}

function serveStatic(request, response, url) {
  const relative = url.pathname === '/admin' || url.pathname === '/admin/'
    ? 'index.html'
    : url.pathname.replace(/^\/admin\/?/, '');
  const filePath = path.resolve(ADMIN_DIR, relative);
  if (!filePath.startsWith(ADMIN_DIR + path.sep) && filePath !== path.join(ADMIN_DIR, 'index.html')) {
    response.writeHead(403);
    return response.end('Forbidden');
  }

  fs.readFile(filePath, (error, content) => {
    if (error) {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return response.end('Not found');
    }

    const extension = path.extname(filePath);
    const types = {
      '.html': 'text/html; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.svg': 'image/svg+xml'
    };
    response.writeHead(200, {
      'Content-Type': types[extension] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': extension === '.html' ? 'no-store' : 'public, max-age=3600',
      'Content-Security-Policy': "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
    });
    response.end(content);
  });
}

async function start() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required.');
  if (!ADMIN_PASSWORD || ADMIN_PASSWORD.length < 16) {
    throw new Error('ADMIN_PASSWORD must contain at least 16 characters.');
  }

  mongoClient = new MongoClient(process.env.MONGODB_URI, {
    serverSelectionTimeoutMS: 10000,
    maxPoolSize: 10,
    retryWrites: true
  });
  await mongoClient.connect();
  database = mongoClient.db(DATABASE_NAME);

  const server = http.createServer(async (request, response) => {
    const url = new URL(request.url, 'http://' + (request.headers.host || 'localhost'));
    try {
      if (url.pathname.startsWith('/api/')) {
        await handleApi(request, response, url);
        return;
      }
      if (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) {
        serveStatic(request, response, url);
        return;
      }
      if (url.pathname === '/') {
        response.writeHead(302, { Location: '/admin/' });
        return response.end();
      }
      response.writeHead(404);
      response.end('Not found');
    } catch (error) {
      console.error('[Anireil Rules API]', error);
      if (!response.headersSent) {
        sendJson(response, error.statusCode || 500, {
          error: error.statusCode ? error.message : 'Внутренняя ошибка сервера.'
        });
      } else {
        response.destroy();
      }
    }
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log('[Anireil Rules API] Listening on port ' + PORT);
  });

  const shutdown = async () => {
    server.close();
    if (mongoClient) await mongoClient.close();
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

start().catch((error) => {
  console.error('[Anireil Rules API] Startup failed:', error);
  process.exit(1);
});
