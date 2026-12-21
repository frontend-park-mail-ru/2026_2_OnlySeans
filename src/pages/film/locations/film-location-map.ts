type Point = [number, number];
type Polygon = Point[][];
type Geometry = { type: 'Polygon'; coordinates: Polygon } | { type: 'MultiPolygon'; coordinates: Polygon[] };

// Web Mercator in fractions of the world width, shared by countries and markers.
function project([longitude, latitude]: Point): Point {
  const rad = Math.max(-85.051129, Math.min(85.051129, latitude)) * Math.PI / 180;
  return [longitude / 360 + 0.5, 0.5 - Math.asinh(Math.tan(rad)) / (2 * Math.PI)];
}

async function loadCountries(signal: AbortSignal) {
  const response = await fetch(new URL('../../../assets/maps/world-countries.geojson', import.meta.url), { signal });
  if (!response.ok) throw new Error('Не удалось загрузить границы стран');
  const data: { features: { geometry: Geometry }[] } = await response.json();
  return data.features.map(({ geometry }) => {
    const path = new Path2D();
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
    for (const polygon of polygons) {
      for (const [first, ...rest] of polygon) {
        path.moveTo(...project(first));
        for (const point of rest) path.lineTo(...project(point));
        path.closePath();
      }
    }
    return path;
  });
}

export interface FilmLocationPoint {
  id: number;
  name: string;
  photo: string;
  point: [number, number];
}

export function mountFilmLocationMap(
  container: HTMLElement,
  places: FilmLocationPoint[],
  onSelect: (id: number, trigger: HTMLButtonElement) => void,
  onReady: () => void,
  onError: () => void,
  catalog: boolean,
  onZoom: (scale: number) => void,
) {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-label', 'Карта мест фильма');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas недоступен');
  const navigation = document.createElement('div');
  navigation.className = 'film-locations__navigation';
  const credit = document.createElement('small');
  credit.textContent = 'Natural Earth';
  container.append(canvas, navigation, credit);

  const request = new AbortController();
  const buttons = new Map<number, HTMLButtonElement>();
  const clusters: HTMLButtonElement[] = [];
  const maxSize = 512 * 2 ** 7;
  let countries: Path2D[] = [];
  let visible = places;
  let selected: number | null = null;
  let borders = true;
  let width = 0;
  let height = 0;
  let worldSize = 1;
  let size = 1;
  let center = project([0, 20]);
  let frame = 0;
  let initialView = true;

  // For a film spanning the date line, use the closest copy of each longitude.
  function position(place: FilmLocationPoint) {
    const [x, y] = project(place.point);
    return [catalog ? x : x + Math.round(center[0] - x), y];
  }

  function fit() {
    center = project([0, 20]);
    size = worldSize;
    if (catalog || !places.length) return;
    center = project(places[0].point);
    const points = places.map(position);
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => y);
    const left = Math.min(...xs);
    const top = Math.min(...ys);
    const dx = Math.max(...xs) - left;
    const dy = Math.max(...ys) - top;
    const fitWidth = dx ? Math.max(1, width - 136) / dx : Infinity;
    const fitHeight = dy ? Math.max(1, height - 112) / dy : Infinity;
    size = Math.max(worldSize, Math.min(512 * 2 ** 5, fitWidth, fitHeight));
    center = [left + dx / 2, top + dy / 2];
  }

  function placeButton(button: HTMLButtonElement, x: number, y: number) {
    button.style.left = x + 'px';
    button.style.top = y + 'px';
    button.hidden = false;
  }

  function updateMarkers() {
    for (const cluster of clusters.splice(0)) cluster.remove();
    for (const button of buttons.values()) button.hidden = true;
    const groups: { x: number; y: number; places: FilmLocationPoint[] }[] = [];
    const expand = !catalog || size >= maxSize - 1;
    const occupied: { x: number; y: number }[] = [];
    const spacing = 58;
    for (const place of visible) {
      const button = buttons.get(place.id);
      if (!button) continue;
      const [px, py] = position(place);
      const x = width / 2 + (px - center[0]) * size;
      const y = height / 2 + (py - center[1]) * size;
      if (x < -spacing || x > width + spacing || y < 0 || y > height + spacing) continue;
      if (expand) {
        // Keep the geographic anchor and move only the hit target to the nearest free ring.
        let dx = 0;
        let dy = 0;
        let slot = 0;
        let ring = 1;
        while (occupied.some((p) => Math.hypot(p.x - x - dx, p.y - y - dy) < spacing - 0.1)) {
          const angle = slot * Math.PI / (3 * ring);
          dx = Math.cos(angle) * spacing * ring;
          dy = Math.sin(angle) * spacing * ring;
          if (++slot === 6 * ring) {
            ring++;
            slot = 0;
          }
        }
        occupied.push({ x: x + dx, y: y + dy });
        placeButton(button, x + dx, y + dy);
        continue;
      }
      const group = groups.find((p) => Math.hypot(p.x - x, p.y - y) < spacing);
      if (group) group.places.push(place);
      else groups.push({ x, y, places: [place] });
    }
    for (const { x, y, places: group } of groups) {
      if (group.length === 1) {
        placeButton(buttons.get(group[0].id), x, y);
        continue;
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'film-locations__cluster';
      button.textContent = String(group.length);
      button.classList.toggle('is-selected', group.some(({ id }) => id === selected));
      button.setAttribute('aria-label', `Группа мест, ${group.length}. Приблизить`);
      button.onclick = () => move(project(group[0].point), size * 4);
      placeButton(button, x, y);
      container.append(button);
      clusters.push(button);
    }
  }

  function draw() {
    const ratio = canvas.width / width;
    ctx.resetTransform();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#20242e';
    ctx.strokeStyle = '#303541';
    ctx.lineWidth = 0.65 / size;
    const left = center[0] - width / (2 * size);
    const right = center[0] + width / (2 * size);
    for (let copy = catalog ? 0 : Math.floor(left); copy <= (catalog ? 0 : Math.floor(right)); copy++) {
      ctx.setTransform(size * ratio, 0, 0, size * ratio,
        (copy - left) * size * ratio, (height / 2 - center[1] * size) * ratio);
      for (const country of countries) {
        ctx.fill(country, 'evenodd');
        if (borders) ctx.stroke(country);
      }
    }
    updateMarkers();
    zoomIn.disabled = size >= maxSize;
    zoomOut.disabled = size <= worldSize;
    if (catalog) onZoom(Math.max(1, Math.round(size / worldSize)));
  }

  function move(target: Point, nextSize: number) {
    cancelAnimationFrame(frame);
    initialView = false;
    const start = performance.now();
    const from = center;
    const scale = size;
    const to = Math.min(maxSize, Math.max(worldSize, nextSize));
    const animate = (time: number) => {
      const t = 1 - (1 - Math.min(1, Math.max(0, time - start) / 300)) ** 3;
      size = scale + (to - scale) * t;
      center = [from[0] + (target[0] - from[0]) * t, from[1] + (target[1] - from[1]) * t];
      draw();
      if (t < 1) frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
  }

  function zoomButton(label: string, text: string, factor: number) {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-label', label);
    button.textContent = text;
    button.onclick = () => move(center, size * factor);
    navigation.append(button);
    return button;
  }
  const zoomIn = zoomButton('Приблизить', '+', 2);
  const zoomOut = zoomButton('Отдалить', '−', 0.5);

  // Keep the map point beneath the mouse or the midpoint of the two fingers.
  function pan(x: number, y: number, dx: number, dy: number, factor = 1) {
    cancelAnimationFrame(frame);
    initialView = false;
    const next = Math.max(worldSize, Math.min(maxSize, size * factor));
    const shift = (value: number, delta: number, offset: number) => value + (offset - delta) / size - offset / next;
    const bounds = canvas.getBoundingClientRect();
    const cx = shift(center[0], dx, x - bounds.left - width / 2);
    const cy = shift(center[1], dy, y - bounds.top - height / 2);
    center = [catalog ? Math.max(0, Math.min(1, cx)) : cx, Math.max(0, Math.min(1, cy))];
    size = next;
    frame = requestAnimationFrame(draw);
  }

  canvas.onpointerdown = (event) => {
    if (event.pointerType !== 'touch' && event.button === 0) canvas.setPointerCapture(event.pointerId);
  };
  canvas.onpointermove = (event) => {
    if (event.pointerType !== 'touch' && canvas.hasPointerCapture(event.pointerId)) {
      pan(event.clientX, event.clientY, event.movementX, event.movementY);
    }
  };
  let pinch: { x: number; y: number; distance: number } | undefined;
  function gesture(event: TouchEvent) {
    if (event.touches.length !== 2) {
      pinch = undefined;
      return;
    }
    event.preventDefault();
    const [a, b] = event.touches;
    const x = (a.clientX + b.clientX) / 2;
    const y = (a.clientY + b.clientY) / 2;
    const distance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    if (pinch?.distance) pan(x, y, x - pinch.x, y - pinch.y, distance / pinch.distance);
    pinch = { x, y, distance };
  }
  for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const) {
    container.addEventListener(type, gesture, { passive: false, signal: request.signal });
  }

  let ready = false;
  const observer = new ResizeObserver(() => {
    if (!canvas.clientWidth || !canvas.clientHeight) return;
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    canvas.width = Math.round(width * devicePixelRatio);
    canvas.height = Math.round(height * devicePixelRatio);
    worldSize = Math.min(width, height * 2.2);
    if (initialView) fit();
    else size = Math.max(worldSize, size);
    draw();
    if (!ready) {
      ready = true;
      onReady();
    }
  });

  void loadCountries(request.signal).then((paths) => {
    if (request.signal.aborted) return;
    countries = paths;
    for (const place of places) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'film-locations__marker';
      button.hidden = true;
      button.setAttribute('aria-label', place.name);
      button.setAttribute('aria-pressed', 'false');
      button.setAttribute('aria-controls', 'film-location-popup');
      if (place.photo) {
        const photo = document.createElement('img');
        photo.src = place.photo;
        photo.alt = '';
        photo.addEventListener('error', () => photo.remove(), { once: true });
        button.append(photo);
      }
      button.addEventListener('click', () => onSelect(place.id, button));
      buttons.set(place.id, button);
      container.append(button);
    }
    observer.observe(canvas);
  }).catch(() => {
    if (!request.signal.aborted) onError();
  });

  return {
    destroy() {
      request.abort();
      observer.disconnect();
      cancelAnimationFrame(frame);
      container.replaceChildren();
    },
    select(id: number | null) {
      selected = id;
      buttons.forEach((button, key) => button.setAttribute('aria-pressed', String(key === id)));
      if (catalog && width) updateMarkers();
    },
    setVisible(ids: Set<number>) {
      if (!catalog) return;
      visible = places.filter(({ id }) => ids.has(id));
      if (width) updateMarkers();
    },
    showBorders(shown: boolean) {
      borders = shown;
      if (width) draw();
    },
    showWorld() {
      cancelAnimationFrame(frame);
      initialView = true;
      fit();
      draw();
    },
    showLocation(id: number) {
      const place = places.find((item) => item.id === id);
      if (catalog && place) move(project(place.point), size);
    },
  };
}
