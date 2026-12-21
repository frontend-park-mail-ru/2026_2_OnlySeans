import { LngLat, LngLatBounds, Map as MapLibreMap, Marker, NavigationControl, setWorkerUrl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';

setWorkerUrl(new URL('maplibre-gl/dist/maplibre-gl-worker.mjs', import.meta.url).href);

const worldSizeAtZoomZero = 512;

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
  const map = new MapLibreMap({
    container,
    cooperativeGestures: true,
    scrollZoom: false,
    dragRotate: false,
    touchPitch: false,
    renderWorldCopies: !catalog,
    maxZoom: 7,
    locale: {
      'Map.Title': 'Карта мест фильма',
      'AttributionControl.ToggleAttribution': 'Источник данных карты',
      'NavigationControl.ZoomIn': 'Приблизить',
      'NavigationControl.ZoomOut': 'Отдалить',
      'CooperativeGesturesHandler.MobileHelpText': 'Перемещайте карту двумя пальцами',
      'CooperativeGesturesHandler.WindowsHelpText': 'Перемещайте карту двумя пальцами',
      'CooperativeGesturesHandler.MacHelpText': 'Перемещайте карту двумя пальцами',
    },
    style: {
      version: 8,
      sources: {
        countries: {
          type: 'geojson',
          data: new URL('../../../assets/maps/world-countries.geojson', import.meta.url).href,
          attribution: 'Natural Earth',
        },
      },
      layers: [
        {
          id: 'water',
          type: 'background',
          paint: { 'background-color': '#0f1117' },
        },
        {
          id: 'land',
          type: 'fill',
          source: 'countries',
          paint: { 'fill-color': '#20242e' },
        },
        {
          id: 'borders',
          type: 'line',
          source: 'countries',
          paint: { 'line-color': '#303541', 'line-width': 0.65 },
        },
      ],
    },
  });
  map.touchZoomRotate.disableRotation();

  const buttons = new Map<number, HTMLButtonElement>();
  const clusters: Marker[] = [];
  let visible = places;
  let selected: number | null = null;
  let ready = false;
  let worldZoom = 0;

  const fit = (points: FilmLocationPoint[]) => {
    if (!points.length) {
      const worldWidth = Math.min(container.clientWidth, container.clientHeight * 2.2);
      worldZoom = Math.log2(worldWidth / worldSizeAtZoomZero);
      map.jumpTo({ center: [0, 20], zoom: worldZoom });
      return;
    }
    if (points.length === 1) {
      map.jumpTo({ center: points[0].point, zoom: 5 });
      return;
    }
    const bounds = new LngLatBounds();
    const reference = points[0].point[0];
    for (const { point: [longitude, latitude] } of points) {
      const wrappedLongitude = catalog
        ? longitude
        : longitude + 360 * Math.round((reference - longitude) / 360);
      bounds.extend([wrappedLongitude, latitude]);
    }
    map.fitBounds(bounds, {
      padding: { top: 48, right: 68, bottom: 48, left: 48 },
      maxZoom: 5,
      duration: 0,
    });
  };

  const updateMarkers = () => {
    for (const cluster of clusters.splice(0)) cluster.remove();
    for (const [id, button] of buttons) button.hidden = id !== selected;
    const groups = new Map<string, { anchor: LngLat; places: FilmLocationPoint[] }>();
    for (const place of visible) {
      const button = buttons.get(place.id);
      if (!button) continue;
      if (!catalog || place.id === selected || map.getZoom() >= 7) {
        button.hidden = false;
        continue;
      }
      const anchor = new LngLat(...place.point);
      const pixel = map.project(anchor);
      const key = `${Math.round(pixel.x / 52)},${Math.round(pixel.y / 52)}`;
      const group = groups.get(key);
      if (group) group.places.push(place);
      else groups.set(key, { anchor, places: [place] });
    }
    for (const { anchor, places: group } of groups.values()) {
      if (group.length === 1) {
        buttons.get(group[0].id).hidden = false;
        continue;
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'film-locations__cluster';
      button.textContent = String(group.length);
      button.setAttribute('aria-label', `Группа мест, ${group.length}. Приблизить`);
      button.addEventListener('click', () => map.easeTo({ center: anchor, zoom: map.getZoom() + 2 }));
      clusters.push(new Marker({ element: button, anchor: 'bottom', offset: [0, -6] }).setLngLat(anchor).addTo(map));
    }
  };

  const reportZoom = () => onZoom(Math.max(1, Math.round(2 ** (map.getZoom() - worldZoom))));

  const controls = {
    destroy: () => map.remove(),
    select(locationId: number | null) {
      selected = locationId;
      buttons.forEach((button, id) => button.setAttribute('aria-pressed', String(id === locationId)));
      if (ready && catalog) updateMarkers();
    },
    setVisible(ids: Set<number>) {
      if (!catalog) return;
      visible = places.filter(({ id }) => ids.has(id));
      updateMarkers();
    },
    showBorders(shown: boolean) {
      map.setLayoutProperty('borders', 'visibility', shown ? 'visible' : 'none');
    },
    showWorld() {
      fit([]);
    },
    showLocation(locationId: number) {
      if (!catalog) return;
      const place = places.find(({ id }) => id === locationId);
      if (!place) return;
      map.easeTo({ center: place.point, duration: 300 });
    },
  };

  map.on('error', () => onError());
  map.once('load', () => {
    try {
      for (const place of places) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'film-locations__marker';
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
        new Marker({ element: button, anchor: 'bottom', offset: [0, -6] })
          .setLngLat(place.point)
          .addTo(map);
      }
      if (catalog) {
        fit([]);
        map.on('moveend', updateMarkers);
        map.on('zoomend', reportZoom);
        reportZoom();
      } else fit(places);
      map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
      ready = true;
      onReady();
    } catch {
      onError();
    }
  });

  return controls;
}
