import { readMedia } from '../../services/discussion-media.js';

export function renderMedia(container: HTMLElement, files: File[], preview = false) {
  const urls: string[] = [];
  for (const [index, file] of files.entries()) {
    const url = URL.createObjectURL(file);
    urls.push(url);
    const item = document.createElement('div');
    // Older conversations may still contain videos.
    const savedVideo = !preview && file.type.startsWith('video/');
    const media = document.createElement(savedVideo ? 'video' : 'img');
    media.onerror = () => {
      const error = document.createElement('span');
      error.textContent = 'Не удалось открыть «' + file.name + '»';
      item.dataset.invalid = 'true';
      media.replaceWith(error);
    };
    if (media instanceof HTMLVideoElement) {
      media.controls = true;
      media.playsInline = true;
      media.preload = 'metadata';
      media.setAttribute('aria-label', file.name);
      item.append(media);
    } else {
      media.alt = file.name;
      const link = document.createElement('a');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener';
      link.append(media);
      item.append(link);
    }
    media.src = url;
    if (preview) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.dataset.removeFile = String(index);
      remove.setAttribute('aria-label', 'Убрать ' + file.name);
      remove.textContent = '×';
      item.append(remove);
    }
    container.append(item);
  }
  return () => {
    container.replaceChildren();
    for (const url of urls) URL.revokeObjectURL(url);
  };
}

export function loadMessageMedia(container: HTMLElement) {
  let disposed = false;
  let clear: () => void;
  const log = container.closest<HTMLElement>('[role="log"]');
  container.textContent = 'Загрузка…';
  void readMedia(container.dataset.media).then(files => {
    if (disposed) return;
    if (!files?.length) throw new Error('Вложения отсутствуют');
    const atBottom = log.scrollHeight - log.clientHeight - log.scrollTop < 10;
    container.replaceChildren();
    clear = renderMedia(container, files);
    if (atBottom) log.scrollTop = log.scrollHeight;
  }).catch(() => {
    if (!disposed) container.textContent = 'Не удалось загрузить вложения.';
  });
  return () => {
    disposed = true;
    clear?.();
  };
}
