const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

let ws;
let reconnect;
class Socket {
  static OPEN = 1;
  readyState = Socket.OPEN;
  constructor(url) {
    assert.equal(url.href, 'wss://frame.test/api/discussions/ws?threadId=4');
    ws = this;
  }
  send(data) { this.command = JSON.parse(data); }
  receive(data) { this.onmessage({ data: JSON.stringify(data) }); }
  close() { this.onclose?.(); }
}

const context = {
  exports: {}, URL, WebSocket: Socket,
  window: { setInterval() {}, setTimeout(fn) { reconnect = fn; } },
  clearInterval() {}, clearTimeout() {},
  require: () => ({ API_URL: 'https://frame.test', DiscussionError: Error }),
};
const source = fs.readFileSync('src/services/discussion-socket.ts', 'utf8');
vm.runInNewContext(ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, context);

async function test() {
  const events = [];
  const client = new context.exports.DiscussionSocket('4', (...args) => events.push(args));
  ws.onopen();
  assert.deepEqual(events.pop(), []);
  ws.receive({ type: 'reply', threadId: '5', messageId: '12' });
  assert.equal(events.length, 0);
  ws.receive({ type: 'reply', threadId: '4', messageId: '12' });
  assert.deepEqual(events.pop(), ['12', '4', 'reply']);
  for (const type of ['edit', 'delete', 'reaction']) {
    ws.receive({ type, threadId: '4', messageId: '12' });
    assert.deepEqual(events.pop(), ['12', '4', type]);
  }
  const reply = client.send({ type: 'reply', threadId: '4', text: 'Привет 😂', images: [] });
  assert.equal(ws.command.text, 'Привет 😂');
  const first = ws.command.requestId;
  const read = client.send({ type: 'message', threadId: '4', messageId: '12' });
  const message = { id: '12', text: 'Ответ' };
  ws.receive({ type: 'result', requestId: ws.command.requestId, status: 200, message });
  assert.equal((await read).message.text, message.text);
  ws.receive({ type: 'result', requestId: first, status: 201, messageId: '13' });
  assert.equal((await reply).messageId, '13');
  const edit = client.send({ type: 'edit', messageId: '13', text: 'правка' });
  ws.close();
  await assert.rejects(edit);
  reconnect();
  ws.onopen();
  assert.deepEqual(events, [[]]);
  client.close();
  console.log('Discussion WebSocket tests passed');
}
test().catch(error => { console.error(error); process.exitCode = 1; });
