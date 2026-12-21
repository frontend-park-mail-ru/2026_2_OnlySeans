import { request } from '../api/http.js';

export const photoTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/bmp'];

export function isPhoto(file: File) {
  return file.size > 0 && photoTypes.includes(file.type);
}

export function photoError(files: File[]) {
  if (!files.every(isPhoto)) return 'Можно прикреплять только фотографии.';
  if (files.length > 10 || files.reduce((sum, file) => sum + file.size, 0) > 3 * 1024 * 1024) {
    return 'Можно отправить до 10 фотографий общим размером до 3 МБ.';
  }
  return '';
}

export function pastedImages(data: DataTransfer | null): File[] {
  if (!data) return [];
  const images = Array.from(data.files).filter(file => file.type.startsWith('image/'));
  if (images.length) return images;
  return Array.from(data.items)
    .filter(item => item.kind === 'file' && item.type.startsWith('image/'))
    .map(item => item.getAsFile())
    .filter(file => file !== null);
}

export function encodePhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export async function readMedia(id: string): Promise<File[]> {
  const images = await request<string[]>(`/discussion-messages/${id}/photos`);
  return images.map((image, i) => {
    const bytes = Uint8Array.from(atob(image), ch => ch.charCodeAt(0));
    const type = ({ 255: 'image/jpeg', 137: 'image/png', 71: 'image/gif', 82: 'image/webp', 66: 'image/bmp' })[bytes[0]];
    return new File([bytes], 'Фото ' + (i + 1), { type: type || 'application/octet-stream' });
  });
}
