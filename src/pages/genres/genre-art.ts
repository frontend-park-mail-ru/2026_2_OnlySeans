const desktopOrder = ['драма', 'криминал', 'комедия', 'триллер', 'фантастика', 'приключения', 'семейный', 'мультфильм', 'мелодрама'];
const mobileOrder = ['драма', 'комедия', 'фантастика', 'триллер', 'ужасы', 'мультфильм', 'криминал', 'мелодрама'];
const image = (name: string) => String(new URL(`./art/${name}.webp`, import.meta.url));

export function genrePosition(name: string, mobile: boolean) {
  const order = mobile ? mobileOrder : desktopOrder;
  const index = order.indexOf(name.toLocaleLowerCase('ru'));
  return index === -1 ? order.length : index;
}

/** Landscape illustration for a genre tile. */
export function genreArt(slug: string) {
  return ['drama', 'crime', 'comedy', 'thriller', 'sci-fi', 'adventure', 'family', 'animation', 'romance', 'horror'].includes(slug) ? image(slug) : '';
}
