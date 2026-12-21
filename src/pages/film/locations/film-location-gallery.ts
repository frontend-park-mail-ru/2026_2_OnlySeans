export function mountLocationGallery(gallery: HTMLElement, photos: string[], name: string) {
  const photo = gallery.querySelector<HTMLImageElement>('[data-gallery-photo]');
  const error = gallery.querySelector<HTMLElement>('[data-gallery-error]');
  const dots = gallery.querySelectorAll('[data-gallery-dot]');
  const status = gallery.querySelector('[data-gallery-status]');
  if (!photo || !error || !photos.length) return;
  let index = 0;

  const render = () => {
    photo.hidden = false;
    error.hidden = true;
    photo.alt = photos.length > 1 ? `${name}, фото ${index + 1}` : name;
    photo.src = photos[index];
    dots.forEach((dot, position) => dot.classList.toggle('is-active', position === index));
    if (status) status.textContent = `Фото ${index + 1} из ${photos.length}`;
  };

  photo.addEventListener('error', () => {
    photo.hidden = true;
    error.hidden = false;
  });
  render();
  if (photos.length < 2) return;

  const step = (direction: number) => {
    index = (index + direction + photos.length) % photos.length;
    render();
  };

  gallery.querySelector('[data-gallery-previous]')?.addEventListener('click', () => step(-1));
  gallery.querySelector('[data-gallery-next]')?.addEventListener('click', () => step(1));
  gallery.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    step(event.key === 'ArrowLeft' ? -1 : 1);
  });

  let lastWheelEvent = -Infinity;
  let wheelDistance = 0;
  let wheelHandled = false;

  gallery.addEventListener('wheel', (event) => {
    if (event.ctrlKey || !event.cancelable) return;
    const deltaMode = event.deltaMode;
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    if (!delta) return;

    event.preventDefault();
    if (event.timeStamp - lastWheelEvent > 180) {
      wheelDistance = 0;
      wheelHandled = false;
    }
    lastWheelEvent = event.timeStamp;
    if (wheelHandled) return;

    if (deltaMode === WheelEvent.DOM_DELTA_LINE) wheelDistance += delta * 16;
    else if (deltaMode === WheelEvent.DOM_DELTA_PAGE) wheelDistance += delta * gallery.clientHeight;
    else wheelDistance += delta;

    if (Math.abs(wheelDistance) >= 30) {
      step(Math.sign(wheelDistance));
      wheelHandled = true;
    }
  }, { passive: false });

  let start: { x: number; y: number; pointerId: number } | undefined;
  const resetSwipe = () => {
    start = undefined;
    photo.style.removeProperty('translate');
  };

  gallery.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    if (event.target instanceof Element && event.target.closest('button')) return;
    start = { x: event.clientX, y: event.clientY, pointerId: event.pointerId };
    gallery.setPointerCapture(event.pointerId);
  });

  gallery.addEventListener('pointermove', (event) => {
    if (start?.pointerId !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) > Math.abs(dy)) photo.style.translate = `${dx / 3}px`;
    else photo.style.removeProperty('translate');
  });

  gallery.addEventListener('lostpointercapture', (event) => {
    if (start?.pointerId === event.pointerId) resetSwipe();
  });

  gallery.addEventListener('pointerup', (event) => {
    if (!start || event.pointerId !== start.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    resetSwipe();
    if (Math.abs(dx) >= 36 && Math.abs(dx) > Math.abs(dy)) step(dx < 0 ? 1 : -1);
  });
}
