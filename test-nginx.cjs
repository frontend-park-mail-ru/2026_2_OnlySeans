const assert = require('node:assert/strict');
const base = process.env.BASE_URL || 'http://localhost:8000';

async function check(path, status, type, options = {}) {
  const response = await fetch(new URL(path, base), { redirect: 'manual', signal: AbortSignal.timeout(15000), ...options });
  if (response.status !== status) console.error(await response.clone().text());
  assert.equal(response.status, status, `${options.method || 'GET'} ${path}`);
  if (type) assert.match(response.headers.get('content-type') || '', type, path);
  console.log(`${options.method || 'GET'} ${path}: ${status}`);
  return response;
}

(async () => {
  const home = await check('/', 200, /text\/html/);
  const html = await home.text();
  assert.equal(await (await check('/film/1', 200, /text\/html/)).text(), html);
  const asset = html.match(/(?:src|href)="?(\/assets\/[^" >]+\.js)/)[1];
  const resource = await check(asset, 200, /javascript/);
  assert.match(resource.headers.get('cache-control'), /immutable/);
  const worker = await check('/service-worker.js', 200, /javascript/);
  assert.equal(worker.headers.get('cache-control'), 'no-cache');
  const index = await check('/index.html', 200, /text\/html/);
  assert.equal(index.headers.get('cache-control'), 'no-cache');
  await check('/assets/missing.js', 404);
  await check('/missing.png', 404);
  await check('/static/missing.png', 404);
  await check('/api/missing', 404);
  await check('/api/api/films', 404);
  await check('/api/', 404);
  await check('/api', 308);
  const redirect = await check('/api?check=1', 308, null, { method: 'POST', body: 'probe' });
  assert.equal(new URL(redirect.headers.get('location'), base).origin, new URL(base).origin);
  assert.equal(new URL(redirect.headers.get('location'), base).pathname, '/api/');
  assert.equal(new URL(redirect.headers.get('location'), base).search, '?check=1');
  const films = await check('/api/films?limit=1&offset=0', 200, /application\/json/);
  const page = await films.json();
  assert.equal(page.limit, 1);
  assert.equal(page.offset, 0);
  assert.ok(page.films.length <= 1);
  await check('/api/search/films?q=matrix&limit=1', 200, /application\/json/);
  await check('/api/search/films', 400, /application\/json/);
  const email = `nginx-${Date.now()}@example.test`;
  const password = 'NginxTest123!';
  const headers = { 'Content-Type': 'application/json', Origin: base };
  const signup = await check('/api/register', 201, /application\/json/, {
    method: 'POST', headers, body: JSON.stringify({ email, username: `nginx${Date.now()}`, password }),
  });
  assert.match(signup.headers.get('set-cookie') || '', /HttpOnly/i);
  const login = await check('/api/login', 200, /application\/json/, {
    method: 'POST', headers, body: JSON.stringify({ email, password }),
  });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const authenticated = { ...headers, Cookie: cookie };
  await check('/api/authorised', 200, /application\/json/, { headers: authenticated });
  await check('/api/me/preferences', 204, null, {
    method: 'PUT', headers: authenticated,
    body: JSON.stringify({ key: 'frame:sidebar-collapsed', value: true }),
  });
  const preferences = await check('/api/me/preferences', 200, /application\/json/, { headers: authenticated });
  assert.equal((await preferences.json())['frame:sidebar-collapsed'], true);
  const form = new FormData();
  form.append('avatar', new Blob([require('node:fs').readFileSync(require('node:path').join(__dirname, 'src/assets/images/auth/posters/forrest-gump.jpg'))], { type: 'image/jpeg' }), 'nginx.jpg');
  await check('/api/me/avatar', 200, /application\/json/, {
    method: 'PUT', headers: { Cookie: cookie, Origin: base }, body: form,
  });
  const avatar = await check('/api/me/avatar', 200, /application\/json/, { headers: authenticated });
  const avatarUrl = (await avatar.json()).url;
  assert.match(avatarUrl, /^\/static\//);
  await check(avatarUrl, 200, /image\//);
  await check('/api/me/avatar', 204, null, { method: 'DELETE', headers: authenticated });
  await check('/api/logout', 204, null, { method: 'POST', headers: authenticated });
  await check('/api/authorised', 401, /application\/json/, { headers: authenticated });
  console.log('Passed: nginx paths, cache, JSON API, query validation, login, cookies and persistent write/read.');
})().catch(error => { console.error(error); process.exitCode = 1; });
