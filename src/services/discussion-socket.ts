import { API_URL } from '../config.js';
import { DiscussionError } from './discussions.js';

type Command =
  | { type: 'reply'; threadId: string; text: string; quoteId?: string; images: string[] }
  | { type: 'edit'; messageId: string; text: string }
  | { type: 'delete'; messageId: string }
  | { type: 'reaction'; messageId: string; emoji: string };

const errors: Record<number, string> = {
  400: 'Проверьте текст сообщения или реакцию.',
  401: 'Войдите в аккаунт и повторите действие.',
  403: 'Изменить или удалить сообщение может только автор.',
  404: 'Сообщение уже недоступно.',
  409: 'Обсуждение закрыто или достигнут лимит реакций.',
};

export class DiscussionSocket {
  #ws: WebSocket;
  #retry: number;
  #heartbeat: number;
  #delay = 1000;
  #seq = 0;
  #pending = new Map<string, (status: number) => void>();
  #changed: (messageId?: string, threadId?: string) => void;

  constructor(changed: (messageId?: string, threadId?: string) => void) {
    this.#changed = changed;
    this.#connect();
  }

  #connect() {
    const url = new URL('/api/discussions/ws', API_URL);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(url);
    this.#ws = ws;
    ws.onopen = () => {
      this.#delay = 1000;
      let waiting = false;
      this.#heartbeat = window.setInterval(() => {
        if (waiting) return ws.close();
        waiting = true;
        if (ws.readyState === WebSocket.OPEN) ws.send('{"type":"ping"}');
      }, 25000);
      ws.onmessage = event => {
        const data = JSON.parse(event.data);
        if (data.type === 'pong') waiting = false;
        else if (data.type === 'result') this.#pending.get(data.requestId)?.(data.status);
        else if (data.type === 'reply') this.#changed(undefined, data.threadId);
        else if (['edit', 'delete', 'reaction'].includes(data.type)) this.#changed(data.messageId);
      };
      this.#changed();
    };
    ws.onclose = () => {
      this.#reset();
      this.#retry = window.setTimeout(() => this.#connect(), this.#delay);
      this.#delay = Math.min(30000, this.#delay * 2);
    };
  }

  send(command: Command) {
    if (this.#ws.readyState !== WebSocket.OPEN) {
      throw new DiscussionError('Нет связи с обсуждением. Повторите действие после подключения.');
    }
    const requestId = String(++this.#seq);
    return new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.#pending.get(requestId)?.(0);
        this.#ws.close();
      }, command.type === 'reply' ? 60000 : 12000);
      this.#pending.set(requestId, status => {
        clearTimeout(timer);
        this.#pending.delete(requestId);
        if (status === (command.type === 'reply' ? 201 : 204)) resolve();
        else reject(new DiscussionError(errors[status] ?? 'Изменение не подтверждено. Обновите обсуждение.'));
      });
      this.#ws.send(JSON.stringify({ ...command, requestId }));
    });
  }

  #reset() {
    clearInterval(this.#heartbeat);
    for (const finish of this.#pending.values()) finish(0);
  }

  close() {
    clearTimeout(this.#retry);
    this.#ws.onclose = null;
    this.#ws.onopen = null;
    this.#ws.onmessage = null;
    this.#ws.close();
    this.#reset();
  }
}
