import { store } from '../core/store.js';

export type DiscussionScope = number | 'all';

interface View {
  open?: boolean;
  thread?: string;
  creating?: boolean;
  scroll?: number;
}

export function discussionView(filmId: DiscussionScope): View {
  const view = history.state?.filmDiscussion;
  return view?.filmId === filmId && view.userId === store.get('user')?.id ? view : {};
}

// Keep navigation in the current history entry. Text belongs only in tab storage.
export function rememberDiscussion(filmId: DiscussionScope, patch: View) {
  const filmDiscussion = { ...discussionView(filmId), filmId, userId: store.get('user')?.id, ...patch };
  try {
    history.replaceState({ ...history.state, filmDiscussion }, '');
  } catch { /* The discussion remains usable when history changes are blocked. */ }
}

interface Draft {
  text: string;
  topic?: string;
  quoteId?: string;
  field?: string;
  start?: number;
  end?: number;
}

export function discussionDraft(filmId: DiscussionScope, thread: string) {
  const userId = store.get('user')?.id;
  if (!userId) return;
  const key = `frame:discussion:${userId}:${filmId}:${thread || 'new'}`;
  return {
    read(): Draft | undefined {
      try {
        const draft = JSON.parse(sessionStorage.getItem(key));
        if (typeof draft?.text === 'string') return draft;
      } catch { /* Ignore inaccessible or malformed drafts. */ }
    },
    // A user may already be typing the next message when the server responds.
    clearSubmitted(submitted?: Draft) {
      const current = this.read();
      if (current && current.text === submitted?.text && current.topic === submitted.topic &&
        current.quoteId === submitted.quoteId) this.save();
    },
    save(draft?: Draft) {
      try {
        if (draft?.text || draft?.topic || draft?.quoteId) sessionStorage.setItem(key, JSON.stringify(draft));
        else sessionStorage.removeItem(key);
      } catch { /* Storage is optional. */ }
    },
  };
}
