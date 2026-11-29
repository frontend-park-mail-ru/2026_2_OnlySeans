/**
 * Best-effort JSON persistence and isolation of account-specific offline state.
 * @module
 */
/**
 * Minimal account identity kept for restoring a previously used account while offline.
 */
export interface Account {
  id: number;
  username: string;
  email: string;
  created_at?: string;
}

const ACCOUNT_KEY = 'frame:offline:account';
const PRIVATE_PREFIX = 'frame:offline:private:';

/**
 * Reads a JSON value without failing when storage is inaccessible or JSON is invalid.
 *
 * @param key - Exact local storage key.
 * @returns The decoded value, or undefined on a missing or unreadable entry.
 */
export function readOffline<T>(key: string): T | undefined {
  try {
    const value = localStorage.getItem(key);
    return value === null ? undefined : JSON.parse(value);
  } catch {
    return undefined;
  }
}

/**
 * Serializes and stores a value without propagating quota or storage failures.
 *
 * @param key - Exact local storage key.
 * @param value - JSON-serializable value.
 * @returns Whether the write completed successfully.
 */
export function writeOffline(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/**
 * Removes an entry on a best-effort basis.
 *
 * @param key - Exact local storage key.
 */
export function removeOffline(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    return;
  }
}

/**
 * Reads the last successfully persisted account identity.
 *
 * @returns The saved account, or null.
 */
export function offlineAccount(): Account | null {
  return readOffline<Account>(ACCOUNT_KEY) ?? null;
}

/**
 * Persists the account identity and clears private snapshots and edits on logout or an owner change.
 *
 * @param account - Account to remember, or null to clear the saved identity.
 */
export function saveOfflineAccount(account: Account | null) {
  const previous = offlineAccount();
  if (!account || previous?.id !== account.id) {
    for (const key of offlineKeys(PRIVATE_PREFIX)) removeOffline(key);
  }
  if (account) {
    const { id, username, email, created_at } = account;
    writeOffline(ACCOUNT_KEY, { id, username, email, created_at });
  } else {
    removeOffline(ACCOUNT_KEY);
  }
}

/**
 * Builds the common storage namespace used to isolate private account data.
 *
 * @param accountId - Owner account identifier.
 * @param name - Data or pending-edit suffix.
 * @returns A local storage key scoped to that account.
 */
export const privateKey = (accountId: number, name: string) => PRIVATE_PREFIX + accountId + ':' + name;

/**
 * Lists stored keys in one namespace while tolerating storage access failures.
 *
 * @param prefix - Required key prefix.
 * @returns Matching keys, or an empty array when storage is unavailable.
 */
export function offlineKeys(prefix: string): string[] {
  try {
    return Object.keys(localStorage).filter(key => key.startsWith(prefix));
  } catch {
    return [];
  }
}
