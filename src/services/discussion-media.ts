const table = 'attachments';

export const photoTypes = [
  'image/jpeg', 'image/png', 'image/gif', 'image/webp',
  'image/avif', 'image/bmp', 'image/heic', 'image/heif',
];

export function isPhoto(file: File) {
  return file.size > 0 && photoTypes.includes(file.type);
}

function openMedia(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('frame.discussion-media', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(table);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function transaction<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await openMedia();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(table, mode);
      const request = run(tx.objectStore(table));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export function readMedia(id: string): Promise<File[]> {
  return transaction('readonly', store => store.get(id));
}

// Commit the message only after its files are durable. Undo the upload on a failed metadata write.
export async function saveMedia(id: string, files: File[], commit: () => Promise<void> | void) {
  await transaction('readwrite', store => store.add(files, id));
  try {
    await commit();
  } catch (error) {
    await transaction('readwrite', store => store.delete(id));
    throw error;
  }
}
