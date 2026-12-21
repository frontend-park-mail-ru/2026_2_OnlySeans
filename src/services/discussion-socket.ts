import { API_URL } from '../config.js';
import { DiscussionError, type WireMessage } from './discussions.js';

interface Result {
  status: number;
  messageId?: string;
  message?: WireMessage;
}

type Command =
  | { type: 'message'; threadId: string; messageId: string }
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
  #threadId: string;
  #delay = 1000;
  #seq = 0;
  #pending = new Map<string, (result: Result) => void>();
  #changed: (messageId?: string, threadId?: string, type?: string) => void;

  constructor(threadId: string, changed: (messageId?: string, threadId?: string, type?: string) => void) {
    this.#threadId = threadId;
    this.#changed = changed;
    this.#connect();
  }

  #connect() {
    const url = new URL('/api/discussions/ws', API_URL);
    url.searchParams.set('threadId', this.#threadId);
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
        else if (data.type === 'result') this.#pending.get(data.requestId)?.(data);
        else if (data.threadId === this.#threadId && ['reply', 'edit', 'delete', 'reaction'].includes(data.type)) {
          this.#changed(data.messageId, data.threadId, data.type);
        }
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
    return new Promise<Result>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.#pending.get(requestId)?.({ status: 0 });
        this.#ws.close();
      }, command.type === 'reply' ? 60000 : 12000);
      this.#pending.set(requestId, result => {
        const { status } = result;
        clearTimeout(timer);
        this.#pending.delete(requestId);
        const expected = command.type === 'message' ? 200 : command.type === 'reply' ? 201 : 204;
        if (status === expected || (command.type === 'message' && status === 404)) resolve(result);
        else reject(new DiscussionError(errors[status] ?? 'Изменение не подтверждено. Перезагрузите страницу.'));
      });
      this.#ws.send(JSON.stringify({ ...command, requestId }));
    });
  }

  #reset() {
    clearInterval(this.#heartbeat);
    for (const finish of this.#pending.values()) finish({ status: 0 });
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
