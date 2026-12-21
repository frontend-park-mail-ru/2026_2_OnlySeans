const assert = require('node:assert/strict');
const fs = require('node:fs');

const base = process.env.BASE_URL;
assert(base && process.env.PROFILE_PRIVACY_E2E === '1', 'Set BASE_URL and PROFILE_PRIVACY_E2E=1 for an isolated test stack');
const sections = ['reviews', 'ratings', 'favorites', 'watched', 'watch-later'];

async function call(path, { cookie, method = 'GET', body, status = 200, origin = base } = {}) {
  const response = await fetch(new URL('/api' + path, base), {
    method,
    headers: { Origin: origin, ...(cookie ? { Cookie: cookie } : {}), ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}) },
    body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const text = await response.text();
  assert.equal(response.status, status, `${method} ${path}: ${text}`);
  return { data: text && response.headers.get('content-type')?.includes('application/json') ? JSON.parse(text) : text || null, response };
}

async function main() {
  const suffix = Date.now();
  const password = 'ProfilePrivacy123!';
  const accounts = [];
  for (const role of ['owner', 'viewer']) {
    const email = `privacy-${role}-${suffix}@example.test`;
    const username = `privacy_${role}_${suffix}`;
    const signup = await call('/register', { method: 'POST', status: 201, body: { email, username, password } });
    const cookie = signup.response.headers.get('set-cookie').split(';')[0];
    const { data } = await call('/authorised', { cookie });
    accounts.push({ id: data.user.id, email, username, cookie });
  }
  const [owner, viewer] = accounts;
  const avatar = new FormData();
  avatar.append('avatar', new Blob([fs.readFileSync(require('node:path').join(__dirname, 'src/assets/images/auth/posters/forrest-gump.jpg'))], { type: 'image/jpeg' }), 'privacy.jpg');
  await call('/me/avatar', { cookie: owner.cookie, method: 'PUT', body: avatar });
  const profile = `/users/${owner.id}/profile`;
  assert.equal((await call('/me/profile/privacy', { cookie: owner.cookie })).data.is_private, false);
  const films = (await call('/films?limit=100&offset=0')).data.films.filter(film => film.release_year < new Date().getFullYear()).slice(0, 2);
  assert(films.length >= 2, 'Seed the isolated stack before this test');
  for (const film of films) {
    await call(`/films/${film.id}/rating`, { cookie: owner.cookie, method: 'PUT', body: { score: 8 } });
    await call(`/films/${film.id}/reviews`, { cookie: owner.cookie, method: 'POST', status: 201,
      body: { title: 'Отзыв для проверки приватности', content: 'Проверяем доступ к профилю автора и сохранение опубликованных отзывов на странице фильма.', contains_spoilers: false } });
    for (const list of ['favorite', 'watched', 'watchlater']) {
      await call(`/me/library/lists/${list}/${film.id}`, { cookie: owner.cookie, method: 'PUT', body: { saved: true } });
    }
  }
  const identity = await call(profile, { cookie: viewer.cookie });
  assert.deepEqual(Object.keys(identity.data).sort(), ['avatar_filename', 'id', 'is_private', 'username']);
  const avatarLink = await call('/avatars/' + encodeURIComponent(identity.data.avatar_filename), { cookie: viewer.cookie });
  assert.match((await fetch(new URL(avatarLink.data.url, base))).headers.get('content-type'), /image\//);
  assert.equal(identity.data.is_private, false);
  assert.match(identity.response.headers.get('cache-control'), /no-store/);
  for (const section of sections) {
    const first = (await call(`${profile}/${section}?limit=1&offset=0`, { cookie: viewer.cookie })).data;
    const second = (await call(`${profile}/${section}?limit=1&offset=1`, { cookie: viewer.cookie })).data;
    assert.equal(first.total, 2);
    assert.equal(first.entries[0].film.score, 8, 'The badge must use the profile owner rating');
    assert.equal(second.total, 2);
    assert.notEqual(first.entries[0].film.id, second.entries[0].film.id);
  }
  await call('/me/profile/privacy', { cookie: owner.cookie, method: 'PUT', body: { is_private: true } });
  assert.equal((await call(profile, { cookie: viewer.cookie })).data.is_private, true);
  for (const section of sections) {
    const denied = await call(`${profile}/${section}?viewer_id=${owner.id}`, { cookie: viewer.cookie, status: 403 });
    assert.deepEqual(Object.keys(denied.data), ['error']);
    assert.equal((await call(`${profile}/${section}`, { cookie: owner.cookie })).data.total, 2);
  }
  await call(profile, { status: 401 });
  await call('/users/9223372036854775807/profile', { cookie: viewer.cookie, status: 404 });
  await call(`${profile}/reviews?limit=101`, { cookie: owner.cookie, status: 400 });
  await call('/me/profile/privacy', { cookie: viewer.cookie, method: 'PUT', origin: 'https://untrusted.example', body: { is_private: false }, status: 403 });
  await call('/me/profile/privacy?owner_id=' + owner.id, { cookie: viewer.cookie, method: 'PUT', body: { is_private: false, viewer_id: owner.id } });
  assert.equal((await call('/me/profile/privacy', { cookie: owner.cookie })).data.is_private, true);
  await call(`/users/${owner.id}/library/lists/favorite/${films[0].id}`, { cookie: viewer.cookie, method: 'PUT', body: { saved: false }, status: 404 });
  const published = (await call(`/films/${films[0].id}/reviews?limit=100`)).data.reviews;
  assert(published.some(review => review.author_id === owner.id));
  await call('/logout', { cookie: owner.cookie, method: 'POST', status: 204 });
  const signedIn = await call('/login', { method: 'POST', body: { email: owner.email, password } });
  owner.cookie = signedIn.response.headers.get('set-cookie').split(';')[0];
  assert.equal((await call('/me/profile/privacy', { cookie: owner.cookie })).data.is_private, true);
  await call('/me/profile/privacy', { cookie: owner.cookie, method: 'PUT', body: { is_private: false } });
  for (const section of sections) assert.equal((await call(`${profile}/${section}`, { cookie: viewer.cookie })).data.total, 2);
  if (process.env.PROFILE_PRIVACY_FIXTURE) fs.writeFileSync(process.env.PROFILE_PRIVACY_FIXTURE, JSON.stringify({ owner, viewer, password, film: films[0].id, base }));
  console.log('Passed: two registered accounts through nginx, five profile sections, pagination, close/open, owner access, relogin persistence, session identity, CSRF, public reviews and denied guest access.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
