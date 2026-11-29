/** Virtual-feed adapter for a normalized person search hit. @module */
import source from './SearchPerson.hbs';
import { Component } from '../../core/component.js';
import { loadAssets } from '../../core/assets.js';

const template = await loadAssets({ template: source });

/** Renders a person hit with its preserved search return link. */
export class SearchPerson extends Component { static template = template; }
