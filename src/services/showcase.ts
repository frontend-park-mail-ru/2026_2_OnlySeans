import { getCollection, getCollections } from '../api/collections.js';
import { ApiError } from '../api/http.js';
import type { Component } from '../core/component.js';
import { store } from '../core/store.js';
import { visible, type ShowcaseKey } from '../configured-ui/showcase.js';
import { loadCatalog } from './catalog.js';

export const showcase = () => store.get('onlineconf').showcase;
export function watchShowcase(owner: Component, ...keys: ShowcaseKey[]) {
  const signature = () => JSON.stringify(keys.map((key) => showcase()[key]));
  let previous = signature();
  owner.watch(
    store.watch('onlineconf', () => {
      if (owner.element && signature() !== previous) {
        previous = signature();
        owner.update();
      }
    }),
  );
}

export async function showcaseFilms() {
  const films = await loadCatalog();
  return films.filter((film) => visible(showcase().country_visibility, film.countryCodes));
}

type Collection = Awaited<ReturnType<typeof getCollection>>;
async function present(item: Collection) {
  const ids = showcase().collection_contents[item.id];
  let films = item.films;
  if (ids) {
    const byId = new Map((await loadCatalog()).map((film) => [film.id, film] as const));
    films = ids.map((id) => byId.get(id)).filter((film) => film !== undefined);
  }
  return {
    ...item,
    films: films.filter((film) => visible(showcase().country_visibility, film.countryCodes)),
  };
}
export async function showcaseCollections() {
  const items = await getCollections();
  return Promise.all(
    items.filter((item) => visible(showcase().collection_visibility, [item.id])).map(present),
  );
}
export async function showcaseCollection(id: string) {
  if (!visible(showcase().collection_visibility, [Number(id)]))
    throw new ApiError(404, 'Collection is hidden');
  return present(await getCollection(id));
}
