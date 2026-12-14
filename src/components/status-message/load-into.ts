import { ApiError } from '../../api/http.js';
import { StatusMessage } from './StatusMessage.js';
import { Skeleton } from '../skeleton/Skeleton.js';
import { readJson, StorageKey } from '../../services/storage.js';

const defaultFailure: (error: unknown) => string = () => 'Не удалось загрузить данные.';

export function loadInto(owner, target, options) {
  const settings = { loading: 'Загружаем...', failure: defaultFailure, ...options };
  const placeholder = owner.insert(target, loadingComponent(settings));
  return attempt(owner, placeholder, settings);
}

async function attempt(owner, placeholder, settings) {
  let data;
  try {
    data = await settings.load();
  } catch (error) {
    if (placeholder.element) showFailure(owner, placeholder, settings, error);
    return null;
  }
  if (!placeholder.element) return null;
  const result = settings.render(data);
  if (result) owner.swap(placeholder, result);
  else owner.remove(placeholder);
  return result;
}

function showFailure(owner, placeholder, settings, error) {
  const failure = error instanceof ApiError && error.message === 'offline cache miss'
    ? 'Эти данные ещё не загружались. Подключитесь к сети и повторите.'
    : settings.failure(error);
  const { text, retry = true, title = 'Не удалось загрузить данные', variant = 'card' } = typeof failure === 'string' ? { text: failure } : failure;
  const message = new StatusMessage({
    text,
    title,
    variant,
    retry: retry
      ? () =>
          attempt(
            owner,
            owner.swap(message, loadingComponent(settings)),
            settings,
          )
      : null,
  });
  owner.swap(placeholder, message);
}

function loadingComponent(settings) {
  const variant = settings.skeleton?.variant || 'films';
  const view = ['films', 'feed', 'collection'].includes(variant) && readJson(StorageKey.CATALOG_VIEW, 'grid') === 'list' ? 'list' : 'grid';
  return new Skeleton({ label: settings.loading, view, ...settings.skeleton });
}
