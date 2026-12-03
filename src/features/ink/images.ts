import { Skia, type SkImage } from '@shopify/react-native-skia';

import { imageUri } from './imageFiles';

export { IMAGE_FOLDER, imageFolder, imageUri, removeUnusedImages } from './imageFiles';

/** Decoded page images, shared by every editor and thumbnail. */
const CACHE_LIMIT = 32;

const cache = new Map<string, SkImage>();
const pending = new Set<string>();
const failed = new Set<string>();
const listeners = new Set<(file: string) => void>();

export function rememberImage(file: string, image: SkImage) {
  cache.delete(file);
  cache.set(file, image);
  failed.delete(file);
  // Least recently used first; pictures already recorded keep their own reference.
  while (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
}

/** The decoded image if it is ready. Starts loading it otherwise (see onImageReady). */
export function decodedImage(file: string): SkImage | null {
  const hit = cache.get(file);
  if (hit) {
    rememberImage(file, hit);
    return hit;
  }
  if (!pending.has(file) && !failed.has(file)) {
    pending.add(file);
    Skia.Data.fromURI(imageUri(file))
      .then((data) => {
        const image = Skia.Image.MakeImageFromEncoded(data);
        if (!image) throw new Error('undecodable');
        rememberImage(file, image);
      })
      .catch(() => failed.add(file))
      .finally(() => {
        pending.delete(file);
        listeners.forEach((l) => l(file));
      });
  }
  return null;
}

/** True when the file could not be read (missing or damaged); the page shows a placeholder. */
export function imageFailed(file: string): boolean {
  return failed.has(file);
}

/** Called when an image finishes loading (or fails), so pages that show it can redraw. */
export function onImageReady(fn: (file: string) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
