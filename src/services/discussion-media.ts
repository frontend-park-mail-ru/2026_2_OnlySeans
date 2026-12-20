import { request } from '../api/http.js';

export const photoTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/bmp'];

export function isPhoto(file: File) {
  return file.size > 0 && photoTypes.includes(file.type);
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
