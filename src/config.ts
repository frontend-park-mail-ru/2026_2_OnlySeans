export const API_URL: string = window.location.origin;

/** The production session gateway shares the site's cookies and allows credentialed CORS. */
export const SESSION_API_URL = API_URL === 'https://onlyseans.ru'
  ? 'https://onlyseans.ru:8443'
  : API_URL;
