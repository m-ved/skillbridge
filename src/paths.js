import path from 'node:path';

/** Both paths must be absolute and normalised. A folder contains itself. */
export function isWithin(child, folder) {
  return child === folder || child.startsWith(folder.endsWith(path.sep) ? folder : folder + path.sep);
}

/** Join and insist that the result is below `root`. The last check before a write. */
export function resolveInside(root, ...parts) {
  const place = path.join(root, ...parts);
  if (place === root || !isWithin(place, root)) throw new Error(`Refusing to write outside ${root}: ${place}`);
  return place;
}
