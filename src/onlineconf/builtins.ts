import { homeBlocksFlag, homeBlocksKey } from '../configured-ui/home-blocks.js';
import { audienceKeys, defaults, descriptions, type ShowcaseKey } from '../configured-ui/showcase.js';
import { libraryAddKey } from '../api/onlineconf.js';
import type { Resources } from './ui.js';

export const scopeTitles: Record<string, string> = {
  'reviews': 'Отзывы',
  'frontend': 'Фронтенд',
  'backend': 'Сервер продукта',
  'catalog': 'Справочники кинотеатра',
  'database': 'PostgreSQL',
  'redis': 'Redis',
  's3': 'Файловое хранилище',
  'onlineconf': 'Сервис OnlineConf',
  'logger': 'Журнал сервера',
  'onlineconf-logger': 'Журнал OnlineConf',
  'validation': 'Валидация',
  'auth': 'Авторизация',
  'review': 'Модель отзыва',
  'library': 'Библиотека',
  'config': 'Настройки запуска',
};
export const runtimeKeys: {
  name: string;
  kind: Resources;
  title: string;
  value: unknown;
  source: string;
}[] = [
  { name: libraryAddKey, kind: 'flags', title: 'Добавление фильмов в личные списки', value: true, source: 'internal/services/onlineconf/runtime_snapshot.go' },
  ...(Object.keys(audienceKeys) as (keyof typeof audienceKeys)[]).map(key => ({
    name: audienceKeys[key], kind: 'flags' as const, title: 'Аудитория · ' + descriptions[key][0],
    value: true, source: 'src/configured-ui/showcase.ts',
  })),
  ...(Object.keys(defaults) as ShowcaseKey[]).map(key => ({
    name: 'frontend.' + key, kind: 'configs' as const, title: descriptions[key][0],
    value: defaults[key], source: 'src/configured-ui/showcase.ts',
  })),
  {
    name: 'reviews.max_length',
    kind: 'configs',
    title: 'Максимальная длина отзыва',
    value: 20000,
    source: 'internal/domain/review.go',
  },
  {
    name: 'reviews.write_enabled',
    kind: 'flags',
    title: 'Публикация отзывов',
    value: false,
    source: 'internal/services/onlineconf/runtime_snapshot.go',
  },
  {
    name: homeBlocksKey,
    kind: 'configs',
    title: 'Блоки на главной странице',
    value: [],
    source: 'src/configured-ui/home-blocks.ts',
  },
  {
    name: homeBlocksFlag,
    kind: 'flags',
    title: 'Показ дополнительных блоков',
    value: false,
    source: 'src/configured-ui/home-blocks.ts',
  },
];
