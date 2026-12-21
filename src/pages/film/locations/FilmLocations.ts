import './film-locations.css';
import templateSource from './FilmLocations.hbs';
import type { FilmLocation } from '../../../api/film-locations.js';
import { loadAssets } from '../../../core/assets.js';
import { Component } from '../../../core/component.js';
import type { FilmLocationPoint, mountFilmLocationMap } from './film-location-map.js';
import { mountLocationGallery } from './film-location-gallery.js';

type LocationMap = ReturnType<typeof mountFilmLocationMap>;

const template = await loadAssets({ template: templateSource });
const MAX_MAP_LATITUDE = 85.051129;

function photoUrl(value?: string) {
  if (!value) return '';
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.href;
  } catch {
    return '';
  }
  return '';
}

function toPlace(location: FilmLocation) {
  const photos = (location.photos ?? []).map(photoUrl).filter(Boolean);
  const fallbackPhoto = photoUrl(location.photo_url);
  if (!photos.length && fallbackPhoto) photos.push(fallbackPhoto);
  const coordinates = location.coordinates;
  const point: [number, number] | null =
    coordinates &&
    Number.isFinite(coordinates.longitude) &&
    Number.isFinite(coordinates.latitude) &&
    Math.abs(coordinates.longitude) <= 180 &&
    Math.abs(coordinates.latitude) <= 90
      ? [
          coordinates.longitude,
          Math.max(-MAX_MAP_LATITUDE, Math.min(MAX_MAP_LATITUDE, coordinates.latitude)),
        ]
      : null;

  return {
    id: location.id,
    name: location.name,
    address: location.address,
    description: location.description,
    photo: photos[0],
    photos,
    multiplePhotos: photos.length > 1,
    filming: location.kind === 'filming' || location.kind === 'both',
    story: location.kind === 'story' || location.kind === 'both',
    point,
  };
}

export class FilmLocations extends Component<{ locations: FilmLocation[]; catalog?: boolean }> {
  static template = template;

  #filter?: (ids: Set<number>, filtered: boolean) => void;

  setMapFilter(ids: Set<number>, filtered: boolean) {
    this.#filter?.(ids, filtered);
  }

  context() {
    const catalog = Boolean(this.props.catalog);
    const films = new Map<number, FilmLocation[]>();
    if (catalog) {
      for (const location of this.props.locations) {
        if (!location.film_id) continue;
        const places = films.get(location.film_id) ?? [];
        places.push(location);
        films.set(location.film_id, places);
      }
    }
    const places = this.props.locations.map((location) => {
      const place = toPlace(location);
      const facts = [];
      if (catalog && location.address) facts.push({ iconName: 'map', text: location.address });
      if (catalog && location.coordinates && place.point) {
        const { latitude, longitude } = location.coordinates;
        facts.push({ iconName: 'info', text: `${latitude.toFixed(4)}, ${longitude.toFixed(4)}` });
      }
      if (catalog && location.visitable) facts.push({ iconName: 'check', text: 'Можно посетить' });
      const destination = place.point && location.coordinates
        ? `${location.coordinates.latitude},${location.coordinates.longitude}`
        : '';
      return {
        ...place,
        facts,
        routeHref: catalog && destination && location.visitable
          ? `https://yandex.ru/maps/?rtext=~${encodeURIComponent(destination)}`
          : '',
        filmTitle: catalog ? location.film_title : '',
        filmYear: catalog ? location.film_year : undefined,
        filmHref: catalog && location.film_id ? `/film/${location.film_id}#film-locations-title` : '',
        related: films.get(location.film_id)?.filter(({ id }) => id !== location.id),
      };
    });
    return { catalog, places, hasMap: catalog || places.some(({ point }) => point !== null) };
  }

  onRender() {
    this.#filter = undefined;
    const tiles = this.findAll<HTMLButtonElement>('[data-location-id]');
    const popup = this.find<HTMLElement>('#film-location-popup');
    const popupContent = this.find('[data-location-popup-content]');
    const closeButton = this.find<HTMLButtonElement>('[data-close-location]');
    const resizeHandle = this.find<HTMLElement>('[data-popup-resize]');
    const resetView = this.find<HTMLButtonElement>('[data-map-reset-view]');
    const legend = this.find('[data-map-legend]');
    const gestureHint = this.find('[data-map-gesture-hint]');
    const layers = this.find<HTMLButtonElement>('[data-map-layers]');
    const zoom = this.find('[data-map-zoom]');
    const empty = this.find('[data-map-empty]');
    const list = this.find('.film-locations__list');
    const listTitle = this.find('.film-locations__list-title');
    let visibleIds = new Set(this.props.locations.map(({ id }) => id));
    let filtered = false;
    let popupTrigger: HTMLButtonElement | undefined;
    let selectedId: number | null = null;
    let map: LocationMap | undefined;
    const places = this.props.locations.map(toPlace);

    if (resizeHandle) this.#enablePopupResize(resizeHandle, popup);

    const select = (id: number | null) => {
      selectedId = id;
      map?.select(id);
      for (const tile of tiles) {
        tile.setAttribute('aria-pressed', String(Number(tile.dataset.locationId) === id));
      }
    };

    const closePopup = (restoreFocus = true) => {
      popup.hidden = true;
      popupContent.replaceChildren();
      select(null);
      if (restoreFocus) {
        if (matchMedia('(max-width: 760px)').matches) popupTrigger?.scrollIntoView({ block: 'nearest' });
        popupTrigger?.focus({ preventScroll: true });
      }
      popupTrigger = undefined;
    };

    const syncRelated = (content: ParentNode) => {
      const related = content.querySelector<HTMLElement>('.film-locations__related');
      if (!related) return;
      const buttons = [...related.querySelectorAll<HTMLButtonElement>('[data-related-location]')];
      for (const button of buttons) {
        button.hidden = filtered && !visibleIds.has(Number(button.dataset.relatedLocation));
      }
      related.hidden = buttons.every((button) => button.hidden);
    };

    const showPopup = (id: number, trigger: HTMLButtonElement) => {
      const details = this.element.querySelector<HTMLTemplateElement>(
        `[data-location-details="${id}"]`,
      );
      if (!details) return;
      const content = details.content.cloneNode(true) as DocumentFragment;
      const gallery = content.querySelector<HTMLElement>('[data-location-gallery]');
      const place = places.find((location) => location.id === id);
      if (gallery && place) mountLocationGallery(gallery, place.photos, place.name);
      if (this.props.catalog) syncRelated(content);
      popupContent.replaceChildren(content);
      popupTrigger = trigger;
      popup.hidden = false;
      select(id);
      map?.showLocation(id);
      popup.scrollIntoView({ block: matchMedia('(max-width: 760px)').matches ? 'start' : 'nearest' });
      closeButton.focus({ preventScroll: true });
    };

    for (const photo of this.findAll<HTMLImageElement>('.film-locations__thumbnail')) {
      this.on('error', () => photo.remove(), photo, { once: true });
    }
    for (const tile of tiles) {
      this.on('click', () => showPopup(Number(tile.dataset.locationId), tile), tile);
    }
    if (closeButton) this.on('click', () => closePopup(), closeButton);
    if (resetView) this.on('click', () => map?.showWorld(), resetView);
    if (layers) this.on('click', () => {
      const shown = layers.getAttribute('aria-pressed') !== 'true';
      map?.showBorders(shown);
      layers.setAttribute('aria-pressed', String(shown));
    }, layers);
    this.delegate('click', '[data-related-location]', (_, button) => {
      const id = Number(button.dataset.relatedLocation);
      const tile = tiles.find((item) => Number(item.dataset.locationId) === id);
      if (tile) showPopup(id, tile);
    });
    this.on('keydown', (event) => {
      if (event.key !== 'Escape' || !popup || popup.hidden) return;
      event.preventDefault();
      closePopup();
    });

    if (this.props.catalog) {
      this.#filter = (ids, nextFiltered) => {
        visibleIds = ids;
        filtered = nextFiltered;
        empty.hidden = !filtered || ids.size > 0;
        for (const tile of tiles) {
          tile.closest('li').hidden = !ids.has(Number(tile.dataset.locationId));
        }
        if (list) list.hidden = ids.size === 0;
        listTitle.hidden = ids.size === 0;
        listTitle.textContent = filtered ? 'Найденные места' : 'Все места';
        if (selectedId !== null) {
          if (ids.has(selectedId)) syncRelated(popupContent);
          else closePopup(false);
        }
        map?.setVisible(ids);
      };
    }

    const container = this.find('[data-locations-map]');
    if (!container) return;

    const points = places.filter(
      (place): place is ReturnType<typeof toPlace> & FilmLocationPoint => place.point !== null,
    );
    void this.#showMap(container, points, showPopup, (nextMap) => {
      map = nextMap;
      map?.select(selectedId);
      map?.setVisible(visibleIds);
      if (resetView) resetView.hidden = !map;
      if (legend) legend.hidden = !map;
      if (gestureHint) gestureHint.hidden = !map;
      if (layers) layers.hidden = !map;
      if (zoom) zoom.hidden = !map;
    }, (scale) => {
      if (zoom) zoom.textContent = `${scale}×`;
    });
  }

  #enablePopupResize(handle: HTMLElement, popup: HTMLElement) {
    const layout = popup.parentElement;
    let drag: { pointerId: number; x: number; width: number } | undefined;

    const limits = () => {
      const style = getComputedStyle(popup);
      return { min: parseFloat(style.minWidth), max: parseFloat(style.maxWidth) };
    };

    const syncWidth = () => {
      if (!handle.offsetWidth) return;
      const { min, max } = limits();
      const width = popup.offsetWidth;
      handle.setAttribute('aria-valuemin', String(Math.ceil(min)));
      handle.setAttribute('aria-valuemax', String(Math.floor(max)));
      handle.setAttribute('aria-valuenow', String(width));
      handle.setAttribute('aria-valuetext', `${width} px`);
    };

    const resize = (width: number) => {
      const { min, max } = limits();
      layout.style.setProperty('--popup-width', `${Math.min(max, Math.max(min, width))}px`);
      syncWidth();
    };

    this.on('pointerdown', (event) => {
      if (!event.isPrimary || event.button !== 0) return;
      drag = { pointerId: event.pointerId, x: event.clientX, width: popup.offsetWidth };
      handle.focus({ preventScroll: true });
      handle.setPointerCapture(event.pointerId);
      handle.setAttribute('data-resizing', '');
      event.preventDefault();
    }, handle);

    this.on('pointermove', (event) => {
      if (drag?.pointerId === event.pointerId) resize(drag.width + drag.x - event.clientX);
    }, handle);

    this.on('lostpointercapture', (event) => {
      if (drag?.pointerId !== event.pointerId) return;
      drag = undefined;
      handle.removeAttribute('data-resizing');
    }, handle);

    this.on('keydown', (event) => {
      const { min, max } = limits();
      const widths: Record<string, number> = {
        ArrowLeft: popup.offsetWidth + 24,
        ArrowRight: popup.offsetWidth - 24,
        Home: min,
        End: max,
      };
      const width = widths[event.key];
      if (typeof width !== 'number') return;
      event.preventDefault();
      resize(width);
    }, handle);

    const observer = new ResizeObserver(syncWidth);
    observer.observe(popup);
    this.watch(() => observer.disconnect());
  }

  async #showMap(
    container: HTMLElement,
    points: FilmLocationPoint[],
    onSelect: (id: number, trigger: HTMLButtonElement) => void,
    onMapReady: (map?: LocationMap) => void,
    onZoom: (scale: number) => void,
  ) {
    const status = this.find('[data-map-status]');
    let map: LocationMap | undefined;
    let active = true;

    const fail = () => {
      if (!active) return;
      const failedMap = map;
      map = undefined;
      onMapReady();
      failedMap?.destroy();
      container.hidden = true;
      status.hidden = false;
      status.textContent = 'Не удалось загрузить карту.';
    };

    this.watch(() => {
      active = false;
      map?.destroy();
    });

    try {
      const { mountFilmLocationMap } = await import('./film-location-map.js');
      if (!active || !container.isConnected) return;
      if (!container.clientWidth) {
        await new Promise<void>((resolve) => {
          const observer = new ResizeObserver(() => {
            if (container.clientWidth) finish();
          });
          const finish = () => {
            observer.disconnect();
            resolve();
          };
          observer.observe(container);
          this.watch(finish);
        });
        if (!active || !container.isConnected) return;
      }

      map = mountFilmLocationMap(
        container,
        points,
        onSelect,
        () => {
          status.hidden = true;
          onMapReady(map);
        },
        fail,
        Boolean(this.props.catalog),
        onZoom,
      );
    } catch {
      fail();
    }
  }
}
