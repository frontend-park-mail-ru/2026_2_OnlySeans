import type { View } from './ui.js';

export function governanceCommand(view: View, name: string, body: Record<string, unknown>) {
  return view.api('/governance/' + name, { method: 'POST', body, signal: view.signal });
}
