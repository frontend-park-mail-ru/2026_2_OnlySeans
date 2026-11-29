/**
 * Full-width navigation shell for not-found pages.
 * @module
 */
import './bare-layout.css';
import { AppLayout } from '../app-layout/AppLayout.js';

/**
 * AppLayout variant that renders full-width content and omits the site header.
 */
export class BareLayout extends AppLayout {
  protected readonly bare = true;
}
