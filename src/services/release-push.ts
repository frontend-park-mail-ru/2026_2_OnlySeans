import { request } from '../api/http.js';

interface PushConfig {
  enabled: boolean;
  public_key: string;
}

export async function prepareReleasePush(signal: AbortSignal) {
  if (!window.isSecureContext || !('serviceWorker' in navigator) ||
      !('PushManager' in window) || !('Notification' in window)) {
    return null;
  }

  const config = await request<PushConfig>('/push/config', { signal });
  if (!config.enabled || !config.public_key) return null;

  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration?.active) return null;

  const manager = registration.pushManager;
  return async function enableReleasePush() {
    signal.throwIfAborted();
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      throw new Error('Для уведомлений нужно разрешение браузера.');
    }

    signal.throwIfAborted();
    const subscription = await manager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: config.public_key,
    });

    await request('/me/push-subscriptions', {
      method: 'PUT',
      body: subscription.toJSON(),
      signal,
    });
  };
}

export async function disableReleasePush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;

  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;

  await request('/me/push-subscriptions', {
    method: 'DELETE',
    body: { endpoint: subscription.endpoint },
  });
  await subscription.unsubscribe();
}
