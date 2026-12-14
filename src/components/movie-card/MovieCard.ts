import './movie-card.css';
import templateSource from './MovieCard.hbs';
import { Component } from '../../core/component.js';
import { MovieActions } from '../movie-actions/MovieActions.js';
import { loadAssets } from '../../core/assets.js';

const formatScore = new Intl.NumberFormat('ru', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const template = await loadAssets({ template: templateSource });

export class MovieCard extends Component {
  static template = template;

  context() {
    const { film, scoreLabel, personalScore } = this.props;
    const personalRating = typeof personalScore === 'number' && personalScore > 0;
    const label = personalRating ? String(personalScore) : scoreLabel || (film.rating > 0 ? formatScore.format(film.rating) : '');
    return { ...this.props, scoreLabel: label, personalRating,
      scoreDescription: personalRating ? `Оценка пользователя ${personalScore} из 10` : `Зрительский рейтинг ${label}`,
      scoreTone: personalRating ? personalScore >= 7 ? 'good' : personalScore >= 5 ? 'neutral' : 'bad' : '',
    };
  }

  onRender() {
    if (!this.props.readOnly) this.insert('actions', new MovieActions({ film: this.props.film, variant: 'card' }));
  }
}
