type Selection<T> = { mode: 'include' | 'exclude'; items: T[] };
export const defaults = {
  collection_visibility: { mode: 'exclude', items: [] } as Selection<number>,
  country_visibility: { mode: 'exclude', items: [] } as Selection<string>,
  collection_contents: {} as Record<string, number[]>,
  home_spotlight: true,
  home_watch_later: true,
  home_feed: true,
  home_collection_limit: 3,
  feed_page_size: 40,
};
export type ShowcaseKey = keyof typeof defaults;
export type Showcase = typeof defaults;

export const audienceKeys = {
  home_spotlight: 'frontend.home_spotlight_enabled',
  home_watch_later: 'frontend.home_watch_later_enabled',
  home_feed: 'frontend.home_feed_enabled',
} as const;

export const descriptions: Record<ShowcaseKey, [string, string]> = {
  collection_visibility: [
    'Видимость подборок',
    'Выберите подборки, которые нужно показывать или скрывать на витрине.',
  ],
  country_visibility: [
    'Страны производства на витрине',
    'Выберите страны производства фильмов. При совместном производстве достаточно совпадения с одной выбранной страной.',
  ],
  collection_contents: [
    'Состав и порядок фильмов в подборках',
    'Задайте фильмы в нужном порядке. Для остальных подборок используется состав из базы Frame.',
  ],
  home_spotlight: [
    'Карусель «Фильм недели»',
    'Показывать большую карусель рекомендаций в начале главной страницы.',
  ],
  home_watch_later: [
    'Блок «Смотреть позже» на главной',
    'Показывать список отложенных фильмов вошедшему пользователю.',
  ],
  home_feed: ['Лента фильмов на главной', 'Показывать раздел «Лента» под подборками.'],
  home_collection_limit: [
    'Число подборок на главной',
    'От 0 до 30. Ноль скрывает весь раздел подборок на главной.',
  ],
  feed_page_size: [
    'Карточек на странице ленты',
    'От 1 до 100. Применяется к ленте, фильмам, сериалам, подборкам и личным спискам.',
  ],
};

export function isShowcaseKey(key: string): key is ShowcaseKey {
  return Object.hasOwn(defaults, key);
}
const isId = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const uniqueList = (v: unknown, check: (item: unknown) => boolean) =>
  Array.isArray(v) && v.every(check) && new Set(v).size === v.length;

export function validateSetting(key: ShowcaseKey, value: unknown) {
  if (key === 'collection_visibility' || key === 'country_visibility') {
    const valid =
      key === 'collection_visibility'
        ? isId
        : (v: unknown) => typeof v === 'string' && /^[A-Z]{2}$/.test(v);
    if (
      !record(value) ||
      Object.keys(value).length !== 2 ||
      (value.mode !== 'include' && value.mode !== 'exclude') ||
      !uniqueList(value.items, valid)
    )
      throw new Error(
        'Выберите режим include или exclude и список items без повторов: ID подборок либо двухбуквенные коды стран.',
      );
  } else if (key === 'collection_contents') {
    if (
      !record(value) ||
      !Object.entries(value).every(
        ([id, ids]) => /^[1-9]\d*$/.test(id) && isId(Number(id)) && uniqueList(ids, isId),
      )
    )
      throw new Error('Для каждого ID подборки укажите список положительных ID фильмов без повторов.');
  } else if (typeof defaults[key] === 'boolean') {
    if (typeof value !== 'boolean') throw new Error('Выберите «Показывать» или «Скрыть».');
  } else {
    const [min, max] = key === 'home_collection_limit' ? [0, 30] : [1, 100];
    if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max)
      throw new Error(`Введите целое число от ${min} до ${max}.`);
  }
}

export function readShowcase(configs: Record<string, unknown>, flags: Record<string, unknown> = {}): Showcase {
  const settings = { ...defaults };
  for (const key of Object.keys(defaults) as ShowcaseKey[]) {
    const value = configs['frontend.' + key];
    if (value === undefined) continue;
    try {
      validateSetting(key, value);
      Object.assign(settings, { [key]: value });
    } catch {
      /* A malformed legacy setting uses its own default. */
    }
  }
  for (const key of Object.keys(audienceKeys) as (keyof typeof audienceKeys)[]) {
    if (flags[audienceKeys[key]] === false) settings[key] = false;
  }
  return settings;
}

export function visible<T>(rule: Selection<T>, values: T[]) {
  const match = values.some((value) => rule.items.includes(value));
  return rule.mode === 'include' ? match : !match;
}
