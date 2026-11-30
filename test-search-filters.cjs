const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
function load(path, imports = {}) {
  const require = name => {
    assert.ok(Object.hasOwn(imports, name), name);
    return imports[name];
  };
  const context = vm.createContext({ exports: {}, require, URLSearchParams, Date, window: {}, console });
  const { outputText } = ts.transpileModule(fs.readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  vm.runInContext(outputText, context);
  return context.exports;
}

const urls = load('src/services/search-state.ts');
const filters = load('src/services/search-filter-state.ts', {
  './search-state.js': urls,
  '../config/filter-countries.json': { default: require('./src/config/filter-countries.json') },
});
const query = new URLSearchParams([
  ['q', 'test'],
  ['genre_include', 'drama'], ['genre_include', 'comedy'], ['genre_include', 'drama'],
  ['genre_exclude', 'comedy'],
  ['country_include', 'US'], ['country_include', 'GB'], ['country_mode', 'any'],
  ['age_rating', '16'], ['age_rating', '12'], ['age_rating', 'bad'],
  ['year_from', '2020'], ['year_to', '1990'], ['rating_from', '12'],
  ['list_favorite', 'only'], ['list_watched', 'all'], ['sort', 'relevance'],
]);
const canonical = filters.canonicalFilters(query);
assert.equal(canonical.getAll('genre_include').join(','), 'drama');
assert.equal(canonical.getAll('genre_exclude').join(','), 'comedy');
assert.equal(canonical.getAll('country_include').join(','), 'GB,US');
assert.equal(canonical.get('country_mode'), null);
assert.equal(canonical.get('year_from'), '1990');
assert.equal(canonical.get('year_to'), '2020');
assert.equal(canonical.get('rating_from'), '10');
assert.equal(canonical.getAll('age_rating').join(','), '12,16');
assert.equal(canonical.get('list_watched'), null);
assert.equal(canonical.get('sort'), null);
assert.equal(filters.apiFilterParams(canonical).get('country_mode'), 'any');
assert.equal(filters.apiFilterParams(canonical).has('list_favorite'), false);
assert.equal(filters.resetFilters(canonical, 'genres').has('country_include'), true);
assert.equal(filters.resetFilters(canonical, 'genres').has('genre_exclude'), false);
assert.equal(filters.resetFilters(canonical).toString(), 'q=test');
assert.equal(filters.activeFilterCount(canonical), 6);
assert.equal(filters.canonicalFilters(canonical).toString(), canonical.toString());
console.log('Passed: repeated values, include/exclude precedence, ranges, country/genre modes, API allowlist, list modes, reset and canonical history URLs.');

async function testPersonalSearch() {
  let account = 1;
  let hideAdult = false;
  let beforeResponse = () => {};
  const calls = [];
  class ApiError extends Error {
    constructor(status) {
      super(String(status));
      this.status = status;
    }
  }
  const http = {
    ApiError,
    async request(path) {
      calls.push(new URL(path, 'https://example.test'));
      beforeResponse();
      return { films: [{ id: account }], counts: { movies: 1, series: 0, persons: 0, total: 1 } };
    },
  };
  const api = load('src/api/search.ts', {
    './http.js': http,
    './films.js': { toFilm: film => film },
    './people.js': {},
    './genres.js': {},
    '../core/format.js': {},
    '../services/search-filter-state.js': filters,
  });
  const service = load('src/services/filtered-search.ts', {
    '../api/http.js': http,
    '../api/search.js': api,
    '../core/store.js': { store: { get: () => account && { id: account } } },
    './search-filter-state.js': filters,
    './storage.js': { StorageKey: { HIDE_ADULT_SEARCH: 'hide' }, readJson: () => hideAdult },
  });

  const query = new URLSearchParams('list_favorite=only&list_watchlater=hide');
  const signal = new AbortController().signal;
  const read = () => service.filteredSearch(query, 'movies', 12, signal, 8);
  for (const id of [1, 2]) {
    account = id;
    const result = await read();
    const { pathname, searchParams } = calls.at(-1);
    assert.equal(pathname, '/me/search/films');
    assert.equal(searchParams.get('list_favorite'), 'only');
    assert.equal(searchParams.get('list_watchlater'), 'hide');
    assert.equal(searchParams.get('type'), 'movie');
    assert.equal(searchParams.get('limit'), '8');
    assert.equal(searchParams.get('offset'), '12');
    assert.equal(result.films[0].id, id);
  }
  account = null;
  await assert.rejects(read, service.SearchLoginRequired);
  assert.equal(calls.length, 2);

  account = 1;
  beforeResponse = () => { account = 2; };
  await assert.rejects(read, service.SearchLoginRequired);
  beforeResponse = () => { throw new ApiError(401); };
  await assert.rejects(read, service.SearchLoginRequired);
  beforeResponse = () => { throw new ApiError(503); };
  await assert.rejects(read, error => error.status === 503);
  beforeResponse = () => {};
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(service.filteredSearch(query, 'movies', 0, controller.signal), error => error.name === 'AbortError');

  hideAdult = true;
  await service.filteredSearch(new URLSearchParams('q=test&age_rating=18'), 'movies', 0, signal);
  assert.equal(calls.at(-1).pathname, '/search/films');
  assert.deepEqual(calls.at(-1).searchParams.getAll('age_rating'), ['0', '6', '12', '16']);
  console.log('Passed: server-side list filters, pagination, account isolation, cancellation and age policy.');
}

testPersonalSearch().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
