/**
 * Stable backend error codes and Russian messages for API failures.
 * @module
 */
/**
 * HTTP status constants used when interpreting API responses.
 */
export const HttpStatus = Object.freeze({
  NO_CONTENT: 204,
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  PAYLOAD_TOO_LARGE: 413,
});

/**
 * Backend error messages that have a dedicated user-facing translation.
 */
export const ServerError = Object.freeze({
  DISCUSSION_NOT_FOUND: 'discussion or message not found',
  DISCUSSION_CLOSED: 'discussion closed',
  MESSAGE_OWNER_REQUIRED: 'message author required',
  REACTION_LIMIT: 'message reaction limit reached',
  EMPTY_MESSAGE: 'empty discussion message',
  DISCUSSION_INVALID: 'invalid discussion data',
  DISCUSSION_PHOTO_INVALID: 'invalid discussion photos',
  ADMIN_REQUIRED: 'administrator access required',
  FILM_UNRELEASED: 'film has not premiered',
  FILM_NOT_FOUND: 'film not found',
  PERSON_NOT_FOUND: 'person not found',
  REVIEW_CHANGED: 'review was changed by someone else, reload it',
  REVIEW_EXISTS: 'review already exists',
  REVIEW_NOT_FOUND: 'review not found',
});

const SERVER_ERROR_TEXT = {
  [ServerError.DISCUSSION_NOT_FOUND]: 'Фильм, тема или сообщение не найдены.',
  [ServerError.DISCUSSION_CLOSED]: 'Обсуждение закрыто.',
  [ServerError.MESSAGE_OWNER_REQUIRED]: 'Изменить или удалить можно только своё сообщение.',
  [ServerError.REACTION_LIMIT]: 'Достигнут лимит реакций. Сначала снимите одну из них.',
  [ServerError.EMPTY_MESSAGE]: 'Введите текст сообщения.',
  [ServerError.DISCUSSION_INVALID]: 'Проверьте данные сообщения или темы.',
  [ServerError.DISCUSSION_PHOTO_INVALID]: 'Проверьте формат фотографий и их общий размер.',
  [ServerError.ADMIN_REQUIRED]: 'Это действие доступно только администратору.',
  [ServerError.FILM_UNRELEASED]: 'Это действие доступно со дня премьеры.',
  [ServerError.FILM_NOT_FOUND]: 'Фильм не найден.',
  [ServerError.PERSON_NOT_FOUND]: 'Человек не найден.',
  [ServerError.REVIEW_CHANGED]: 'Отзыв изменён в другой вкладке. Обновите страницу.',
  [ServerError.REVIEW_EXISTS]: 'Вы уже написали отзыв на этот фильм. Обновите страницу.',
  [ServerError.REVIEW_NOT_FOUND]: 'Отзыв не найден. Обновите страницу.',
};

const STATUS_TEXT = {
  [HttpStatus.PAYLOAD_TOO_LARGE]: 'Слишком большой запрос. Уменьшите размер вложений.',
  [HttpStatus.BAD_REQUEST]: 'Проверьте заполнение полей.',
  [HttpStatus.UNAUTHORIZED]: 'Сессия завершилась. Войдите снова, чтобы продолжить.',
  [HttpStatus.FORBIDDEN]: 'Недостаточно прав для этого действия.',
  [HttpStatus.NOT_FOUND]: 'Запись больше недоступна.',
  [HttpStatus.CONFLICT]: 'Это действие уже выполнено. Обновите страницу.',
};

/**
 * Selects a Russian message from a server error code or HTTP status.
 *
 * @param error - Failure object with status and message fields.
 * @returns A session-expired message, specific translation or generic connection error.
 */
export const errorMessage = (error) =>
  (error.status !== HttpStatus.UNAUTHORIZED && Object.hasOwn(SERVER_ERROR_TEXT, error.message) && SERVER_ERROR_TEXT[error.message]) ||
  STATUS_TEXT[error.status] ||
  'Не удалось связаться с сервером. Попробуйте ещё раз.';
