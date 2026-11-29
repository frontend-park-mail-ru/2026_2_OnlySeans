/**
 * Shared current-account avatar state with stale account response protection.
 * @module
 */
import { getMyAvatar, uploadAvatar } from '../api/profile.js';
import { assetUrl } from '../api/http.js';
import { store } from '../core/store.js';

let generation = 0;

async function refreshAvatar() {
  const visit = ++generation;
  const url = await getMyAvatar();
  if (visit === generation) store.set({ avatarUrl: assetUrl(url) });
}

let accountId;
store.watch('user', (user) => {
  if (user?.id === accountId) return;
  accountId = user?.id;
  generation += 1;
  store.set({ avatarUrl: '' });
  if (user) void refreshAvatar().catch(() => {});
});

/**
 * Uploads a File and refreshes the shared avatar only if the original account generation is still
 * current.
 *
 * @param file - Validated avatar image selected in the profile.
 * @returns Completion after upload and any applicable avatar refresh.
 * @throws {ApiError} When upload or avatar lookup is rejected.
 * @throws {TypeError} When no network response is available.
 */
export async function saveAvatar(file) {
  const visit = generation;
  await uploadAvatar(file);
  if (visit === generation) await refreshAvatar();
}
