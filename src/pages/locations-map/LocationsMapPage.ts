import templateSource from './LocationsMapPage.hbs';
import { getPublishedLocations } from '../../api/film-locations.js';
import { loadInto } from '../../components/status-message/load-into.js';
import { loadAssets } from '../../core/assets.js';
import { Component } from '../../core/component.js';
import { MapCatalog } from './MapCatalog.js';

const template = await loadAssets({ template: templateSource });

export class LocationsMapPage extends Component {
  static template = template;

  onRender() {
    document.title = 'Места из кадров | Frame';
    const request = new AbortController();
    this.watch(() => request.abort());
    void loadInto(this, 'locations', {
      loading: 'Загружаем места съёмок…',
      load: () => getPublishedLocations(request.signal),
      render: (locations) => new MapCatalog({ locations }),
      failure: () => ({
        title: 'Не получилось загрузить места',
        text: 'Не удалось получить данные о съёмках. Попробуйте обновить раздел чуть позже.',
        variant: 'card',
      }),
    });
  }
}
