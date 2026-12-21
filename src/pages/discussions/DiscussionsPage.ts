import { Component } from '../../core/component.js';
import { loadInto } from '../../components/status-message/load-into.js';
import type { DiscussionFilm } from '../../services/discussions.js';

export function loadDiscussions(owner: Component, film?: DiscussionFilm) {
  return loadInto(owner, 'discussions', {
    loading: 'Загружаем обсуждения…',
    skeleton: { count: 1 },
    load: () => import('./Discussions.js'),
    render: ({ Discussions }) => new Discussions({
      film,
      threadId: film ? null : owner.props.query.get('thread'),
      navigate: owner.props.navigate,
    }),
    failure: () => 'Не удалось загрузить обсуждения.',
  });
}

export class DiscussionsPage extends Component {
  static template = () => '<div><div data-slot="discussions"></div></div>';

  onRender() {
    document.title = 'Обсуждения | Frame';
    void loadDiscussions(this);
  }
}
