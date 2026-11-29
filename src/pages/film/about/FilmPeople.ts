import './film-people.css';
import templateSource from './FilmPeople.hbs';
import { Component } from '../../../core/component.js';
import { ROLE_LABELS } from '../../../api/people.js';
import { loadAssets } from '../../../core/assets.js';

const template = await loadAssets({ template: templateSource });

const ROLE_ORDER = ['director', 'creator', 'actor', 'voice', 'writer', 'producer'];

export class FilmPeople extends Component {
  static template = template;

  /** Combines credits by person ID while preserving role priority and distinct character names. */
  context() {
    const byPerson = new Map();
    const priority = role => {
      const index = ROLE_ORDER.indexOf(role);
      return index < 0 ? ROLE_ORDER.length : index;
    };
    const credits = [...this.props.people].sort((a, b) => priority(a.role) - priority(b.role));
    for (const { person, role, character } of credits) {
      const key = String(person.id);
      if (!byPerson.has(key)) byPerson.set(key, { person, roles: new Set<string>(), characters: new Set<string>() });
      const item = byPerson.get(key);
      item.roles.add(ROLE_LABELS[role] || role);
      if (character) item.characters.add(character);
      if (!item.person.photo && person.photo) item.person = person;
    }
    return { people: [...byPerson.values()].map(({ person, roles, characters }) => ({
      person, caption: [...roles, ...characters].join(' · '),
    })) };
  }
}
