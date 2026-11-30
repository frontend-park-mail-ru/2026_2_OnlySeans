/** Accessible, non-interactive loading layouts shared by pages and incremental results. @module */
import './skeleton.css';
import '../movie-grid/movie-grid.css';
import source from './Skeleton.hbs';
import { Component } from '../../core/component.js';
import { loadAssets } from '../../core/assets.js';

const template = await loadAssets({ template: source });
export type SkeletonVariant = 'page' | 'feed' | 'films' | 'collections' | 'collection' | 'spotlight' | 'hero' | 'film' |
  'person' | 'people' | 'genres' | 'calendar' | 'releases' | 'reviews' | 'rating' | 'lines' | 'suggestions' | 'profile';

/** Decorative loaders defer announcements to an existing live status on their parent. */
export interface SkeletonProps {
  variant?: SkeletonVariant;
  count?: number;
  label?: string;
  view?: 'grid' | 'list';
  rowClass?: string;
  decorative?: boolean;
}

function context({ variant = 'films', count, label = 'Загружаем…', view = 'grid', rowClass = 'movie-grid', decorative = false }: SkeletonProps) {
  const compact = ['reviews', 'releases', 'suggestions'].includes(variant);
  const detail = ['film', 'person'].includes(variant);
  const defaults = compact ? 3 : variant === 'collections' ? 3 : 10;
  return { variant, label, view, decorative, detail,
    heading: ['page', 'feed'].includes(variant),
    spotlight: variant === 'spotlight', featured: variant === 'hero',
    filmCards: ['page', 'films', 'feed', 'collection', 'person'].includes(variant),
    profile: variant === 'profile', collection: variant === 'collection', reviews: variant === 'reviews', releases: variant === 'releases',
    collections: variant === 'collections', genres: variant === 'genres', people: variant === 'people',
    detailClass: { film: 'film-hero', person: 'person-profile__hero' }[variant],
    portraitClass: { film: 'film-hero__cover', person: 'person-profile__photo' }[variant],
    calendar: variant === 'calendar', weekdays: Array.from({ length: 7 }), posterFrames: Array.from({ length: 3 }),
    lines: ['lines', 'rating'].includes(variant),
    cards: !['spotlight', 'hero', 'film', 'calendar', 'lines', 'rating'].includes(variant),
    grid: compact ? 'skeleton__grid skeleton__grid--rows' : 'skeleton__grid ' + rowClass,
    items: Array.from({ length: Math.min(40, Math.max(1, count ?? defaults)) }),
    days: Array.from({ length: Math.min(42, Math.max(28, count ?? 35)) }),
  };
}

/** Renders the same stateless layout for containers whose existing controller owns their DOM. */
export function skeletonMarkup(props: SkeletonProps = {}): string { return template(context(props)); }

/** Component form for loadInto slots, with normal ownership and teardown. */
export class Skeleton extends Component<SkeletonProps> {
  static template = template;
  context() { return context(this.props); }
}
