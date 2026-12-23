const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const storage = new Map();
let user = { id: 7 };
const context = vm.createContext({
  exports: {},
  history: { state: { routeScroll: 420 }, replaceState(state) { this.state = state; } },
  sessionStorage: {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  },
  require: () => ({ store: { get: () => user } }),
});
const source = fs.readFileSync('src/services/film-discussion-state.ts', 'utf8');
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
function reload() {
  context.exports = {};
  vm.runInContext('(() => {' + code + '})();', context);
  return context.exports;
}

const state = reload();
state.rememberDiscussion(1, { open: true, thread: '42' });
state.rememberDiscussion(1, { scroll: 55 });
const reply = state.discussionDraft(1, '42');
const data = { text: 'Привет!\n🎥', quoteId: '23', field: 'message', start: 2, end: 4 };
reply.save(data);
state.discussionDraft(1, '').save({ topic: 'Финал', text: 'Новая тема' });

const next = reload();
const view = next.discussionView(1);
assert.equal(view.open, true);
assert.equal(view.thread, '42');
assert.equal(view.scroll, 55);
assert.equal(context.history.state.routeScroll, 420);
assert.equal(next.discussionView(2).open, undefined);
assert.deepEqual({ ...next.discussionDraft(1, '42').read() }, data);
assert.equal(next.discussionDraft(1, '').read().topic, 'Финал');
assert.equal(next.discussionDraft(1, '43').read(), undefined);
assert.equal(next.discussionDraft(2, '42').read(), undefined);
user = { id: 9 };
assert.equal(next.discussionView(1).thread, undefined);
assert.equal(next.discussionDraft(1, '42').read(), undefined);
user = { id: 7 };
reply.save({ text: 'Следующее сообщение' });
reply.clearSubmitted(data);
assert.equal(reply.read().text, 'Следующее сообщение');
reply.clearSubmitted(reply.read());
assert.equal(reply.read(), undefined);
assert.equal(next.discussionDraft(1, '').read().topic, 'Финал');
// /discussions has no film id. Reload must restore the thread and its own draft.
next.rememberDiscussion('all', { thread: '42' });
next.discussionDraft('all', '42').save(data);
next.rememberDiscussion('all', { scroll: 90 });
const general = reload();
assert.equal(general.discussionView('all').thread, '42');
assert.equal(general.discussionView('all').scroll, 90);
assert.equal(general.discussionView(1).thread, undefined);
assert.deepEqual({ ...general.discussionDraft('all', '42').read() }, data);
assert.equal(general.discussionDraft('all', '43').read(), undefined);
assert.equal(general.discussionDraft(1, '42').read(), undefined);
general.rememberDiscussion('all', { thread: '', scroll: undefined });
assert.equal(reload().discussionView('all').thread, '');
user = { id: 9 };
assert.equal(general.discussionDraft('all', '42').read(), undefined);
user = { id: 7 };
context.sessionStorage = null;
assert.doesNotThrow(() => reply.save(data));
assert.equal(reply.read(), undefined);
console.log('Film discussion state tests passed');
