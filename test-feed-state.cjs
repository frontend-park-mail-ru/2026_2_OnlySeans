const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

let user = null;
let accountChanged;
const context = vm.createContext({
  exports: {}, URLSearchParams, Date,
  location: { pathname: '/films', search: '?sort=title&page=3' },
  history: { state: { existing: true }, replaceState(state) { this.state = state; } },
  require: () => ({ store: { get: () => user, watch: (_, handler) => { accountChanged = handler; } } }),
});
const code = ts.transpileModule(fs.readFileSync('src/services/feed-state.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
vm.runInContext(code, context);
const state = context.exports;
const position = () => ({ visit: state.feedVisit(), index: 80, key: 'movie-81', offset: 12, scroll: 3000, revealed: 120, columns: 3, width: 900, heights: [400, 410] });

state.beginFeedVisit(false);
const key = state.feedKey('catalog');
state.saveFeedPosition(key, position());
assert.equal(state.readFeedPosition(key).index, 80);
assert.equal(context.history.state.existing, true);
assert.equal(context.history.state.virtualFeeds[key].heights.length, 0);
context.location.search = '?page=8&sort=title';
assert.equal(state.feedKey('catalog'), key, 'old page numbers must not fragment the dataset');
state.beginFeedVisit(false);
assert.equal(state.readFeedPosition(key), null, 'fresh navigation starts at the beginning');
state.beginFeedVisit(true);
assert.equal(state.readFeedPosition(key).key, 'movie-81', 'return navigation restores its card');
context.location.search = '?sort=rating';
assert.notEqual(state.feedKey('catalog'), key, 'different filters have separate positions');

user = { id: 7 };
accountChanged();
assert.equal(context.history.state.virtualFeeds, undefined);
const privateKey = state.feedKey('library');
state.saveFeedPosition(privateKey, position());
state.saveFeedCache(privateKey, { items: [{ id: 1 }], offset: 1, total: 3, at: Date.now() });
assert.equal(context.history.state.virtualFeeds, undefined, 'private snapshots never enter browser history');
assert.equal(state.readFeedCache(privateKey).offset, 1);
user = { id: 9 };
accountChanged();
assert.equal(state.readFeedCache(privateKey), null, 'account changes clear old results');
assert.equal(state.readFeedPosition(privateKey), null, 'account changes clear old positions');
state.saveFeedPosition(privateKey, position(), true);
state.saveFeedCache(privateKey, { items: [{ id: 99 }], total: 1, offset: 1, at: Date.now() });
assert.equal(state.readFeedPosition(privateKey), null, 'a late teardown cannot restore another account snapshot');
assert.equal(state.readFeedCache(privateKey), null, 'a late response cannot restore another account cache');
state.saveFeedCache('9:expired', { items: [], total: 0, offset: 0, at: Date.now() - 61_000 });
assert.equal(state.readFeedCache('9:expired'), null);
for (let i = 0; i < 25; i++) state.saveFeedCache('9:' + i, { items: [], total: 0, offset: 0, at: Date.now() });
assert.equal(state.readFeedCache('9:0'), null, 'result caches must remain bounded');
assert.ok(state.readFeedCache('9:24'));
assert.equal(state.currentPageNumber(new URLSearchParams('page=-3')), 1);
assert.equal(state.currentPageNumber(new URLSearchParams('page=1.5')), 1);
assert.equal(state.currentPageNumber(new URLSearchParams('page=3')), 3);
user = null;
context.history.replaceState = () => { throw new Error('History quota'); };
state.beginFeedVisit(true);
state.saveFeedPosition('0:restricted', position(), true);
assert.equal(state.readFeedPosition('0:restricted').index, 80, 'restricted history must not break in-memory restoration');
console.log('Passed: feed returns, filter separation, private history, account isolation, expiry and bounded caches.');
