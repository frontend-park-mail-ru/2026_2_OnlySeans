const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const policy = require('./src/config/public-cache.json');

async function main() {
  let account = { id: 8 };
  let response = Response.json({ id: 7, username: 'anna', is_private: false });
  const calls = [];
  let offlineReads = 0;
  const publicApi = new RegExp(policy.apiPattern);
  const load = (file, imports) => {
    const context = vm.createContext({ exports: {}, URL, URLSearchParams, FormData, TypeError,
      fetch: async (url, options) => {
        calls.push({ path: url.pathname, ...options });
        if (response instanceof Error) throw response;
        return response.clone();
      },
      require: name => { assert(name in imports, name); return imports[name]; },
    });
    vm.runInContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText, context);
    return context.exports;
  };
  const http = load('src/api/http.ts', {
    './errors.js': { HttpStatus: { NO_CONTENT: 204 } },
    '../config.js': { API_URL: 'https://example.test' },
    '../services/public-api-cache.js': {
      isPublicApi: url => publicApi.test(url.pathname), needsFirstVisitCache: () => false,
    },
    '../services/offline-storage.js': {
      offlineAccount: () => account,
      readOffline: () => { offlineReads++; return { email: 'old-owner@example.test' }; },
      writeOffline: () => assert.fail('Visitor data must not be persisted'),
    },
  });
  const api = load('src/api/profile-privacy.ts', { './http.js': http });
  const controller = new AbortController();
  await api.getProfileIdentity(7, controller.signal);
  await api.getProfileSection(7, 'reviews', 20, controller.signal);
  await api.getProfilePrivacy(controller.signal);
  await api.setProfilePrivacy(true, controller.signal);
  assert.equal(calls[1].path, '/api/users/7/profile/reviews');
  assert.equal(calls[3].body, '{"is_private":true}');
  assert.equal(calls[3].method, 'PUT');
  for (const call of calls) {
    assert.equal(call.credentials, 'include');
    assert.equal(call.cache, 'no-store');
    assert.equal(call.signal, controller.signal);
    assert.equal(publicApi.test(call.path), false);
  }
  for (const code of [401, 403, 404]) {
    response = Response.json({ error: 'access denied' }, { status: code });
    await assert.rejects(api.getProfileSection(7, 'reviews', 0, controller.signal), error => error.status === code);
  }
  account = { id: 9 };
  response = new TypeError('offline');
  await assert.rejects(api.getProfileIdentity(7, controller.signal));
  await assert.rejects(api.getProfilePrivacy(controller.signal));
  assert.equal(offlineReads, 0, 'No stale profile fallback after account changes or access errors');
  const handlebars = require('handlebars').create();
  handlebars.registerHelper('initials', () => 'A');
  handlebars.registerHelper('date', () => 'Сегодня');
  const card = handlebars.compile(fs.readFileSync('src/pages/film/reviews/card/ReviewCard.hbs', 'utf8'));
  const review = { author: { id: 7, name: 'anna' } };
  assert.match(card({ review, avatarUrl: '/static/avatar.jpg' }), /src="\/static\/avatar.jpg"/);
  assert.doesNotMatch(card({ review }), /data-author-avatar/);
  handlebars.registerHelper('eq', (left, right) => left === right);
  const movieCard = handlebars.compile(fs.readFileSync('src/components/movie-card/MovieCard.hbs', 'utf8'));
  const film = { id: 1, title: 'Film', poster: '/poster.jpg' };
  const readOnlyCard = movieCard({ film, readOnly: true });
  assert.match(readOnlyCard, /src="\/poster.jpg"/);
  assert.doesNotMatch(readOnlyCard, /data-slot="actions"/);
  assert.match(movieCard({ film }), /data-slot="actions"/);
  const presentation = load('src/pages/public-profile/profile-presentation.ts', {
    '../../api/http.js': { assetUrl: path => path },
  });
  assert.equal(presentation.profileTab(new URLSearchParams('tab=ratings')), 'ratings');
  assert.equal(presentation.profileTab(new URLSearchParams('tab=password')), 'profile');
  assert.equal(presentation.sectionCount('reviews', 21), '21 отзыв');
  const personal = presentation.profileMovie({ id: 1, title: 'Film', year: 2000, genres: 'драма, криминал', average: 9.5, score: 3 });
  assert.equal(personal.personalScore, 3);
  assert.equal(personal.film.rating, 0, 'Do not substitute audience rating for an owner score');
  assert.match(movieCard({ ...personal, scoreLabel: '3', personalRating: true, scoreTone: 'bad', scoreDescription: 'Оценка пользователя 3 из 10' }), /aria-label="Оценка пользователя 3 из 10"/);
  console.log('Passed: authenticated profile reads, privacy writes, abort propagation, no shared/offline cache, access errors and account change.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
