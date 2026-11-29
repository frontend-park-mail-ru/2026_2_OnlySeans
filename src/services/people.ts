/**
 * Page-level entry points for film credits and person details.
 * @module
 */
import { getFilmPeople, getPerson } from '../api/people.js';

/**
 * Loads normalized credits for a UI film.
 *
 * @param film - Film object containing its identifier.
 * @returns Film credits, or an empty array for an unavailable credits route.
 * @throws {ApiError} When a credits request fails with a status other than 404.
 */
export const loadFilmPeople = (film) => getFilmPeople(film.id);
/**
 * Loads person details and filmography through the people API.
 *
 * @param id - Person identifier.
 * @returns Normalized person and credited films.
 * @throws {ApiError} When the person cannot be loaded.
 */
export const loadPerson = (id) => getPerson(id);
