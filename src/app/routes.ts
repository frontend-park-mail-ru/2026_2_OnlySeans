import { SettingsPage } from '../pages/settings/SettingsPage.js';
import { PublicProfilePage } from '../pages/public-profile/PublicProfilePage.js';
import { HomePage } from '../pages/home/HomePage.js';
import { DiscussionsPage } from '../pages/discussions/DiscussionsPage.js';
import { SearchPage } from '../pages/search/SearchPage.js';
import { ReleasesPage } from '../pages/releases/ReleasesPage.js';
import { GenresPage } from '../pages/genres/GenresPage.js';
import { GenrePage } from '../pages/genres/GenrePage.js';
import { CatalogPage } from '../pages/catalog/CatalogPage.js';
import { CollectionsPage } from '../pages/collections/CollectionsPage.js';
import { CollectionPage } from '../pages/collection/CollectionPage.js';
import { LibraryListPage } from '../pages/library-list/LibraryListPage.js';
import { AuthPage } from '../pages/auth/AuthPage.js';
import { FilmPage } from '../pages/film/FilmPage.js';
import { PersonPage } from '../pages/person/PersonPage.js';
import { ProfilePage } from '../pages/profile/ProfilePage.js';
import { NotFoundPage } from '../pages/not-found/NotFoundPage.js';
import { LocationsMapPage } from '../pages/locations-map/LocationsMapPage.js';

const GUEST_ONLY = { layout: 'auth', access: 'guest' };

export const routes = [
  { path: '/', page: HomePage },
  { path: '/discussions', page: DiscussionsPage },
  { path: '/search', mobileBack: '/', page: SearchPage },
  { path: '/releases', page: ReleasesPage },
  { path: '/map', page: LocationsMapPage },
  { path: '/genres', page: GenresPage },
  { path: '/genres/:slug', mobileBack: '/genres', page: GenrePage },
  { path: '/discover', redirect: '/' },
  { path: '/films', page: CatalogPage, props: { type: 'movie' } },
  { path: '/series', page: CatalogPage, props: { type: 'series' } },
  { path: '/collections', page: CollectionsPage },
  { path: '/collections/:id', mobileBack: '/collections', page: CollectionPage },
  { path: '/film/:id', mobileBack: '/films', page: FilmPage },
  { path: '/person/:id', mobileBack: '/search', page: PersonPage },
  { path: '/watch-later', mobileBack: '/profile', page: LibraryListPage, props: { list: 'watchlater' } },
  { path: '/favorites', mobileBack: '/profile', page: LibraryListPage, props: { list: 'favorite' } },
  { path: '/watched', mobileBack: '/profile', page: LibraryListPage, props: { list: 'watched' } },
  { path: '/settings', mobileBack: '/', page: SettingsPage },
  { path: '/profile', page: ProfilePage, access: 'user' },
  { path: '/users/:id', page: PublicProfilePage, access: 'user', mobileBack: '/' },
  { path: '/login', page: AuthPage, props: { mode: 'login' }, ...GUEST_ONLY },
  { path: '/register', page: AuthPage, props: { mode: 'register' }, ...GUEST_ONLY },
];

export const notFound = { page: NotFoundPage, layout: 'bare' };
