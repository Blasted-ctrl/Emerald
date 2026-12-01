import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';

import { createId } from '@/utils/id';

/**
 * Card images live in the app's document directory; the card stores the file
 * URI. Picked photos are copied in so the original can be deleted from the
 * gallery without breaking the card.
 */
const DIR = 'flashcard-images';

function imagesDir(): Directory {
  const dir = new Directory(Paths.document, DIR);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

/** Opens the photo library; resolves the stored image URI, or null when cancelled. */
export async function pickCardImage(): Promise<string | null> {
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
  const asset = result.canceled ? null : result.assets[0];
  if (!asset) return null;
  const ext = /\.(jpe?g|png|webp|gif|heic)$/i.exec(asset.fileName ?? asset.uri)?.[1]?.toLowerCase() ?? 'jpg';
  const dest = new File(imagesDir(), `${createId()}.${ext}`);
  // copy() is asynchronous in SDK 58.
  await new File(asset.uri).copy(dest);
  if (!dest.exists) throw new Error('The image could not be copied into Emerald');
  return dest.uri;
}

/** Deletes stored card images. Only touches files inside Emerald's card image folder. */
export function deleteCardImages(uris: readonly (string | null | undefined)[]): void {
  for (const uri of uris) {
    if (!uri || !uri.includes(`/${DIR}/`)) continue;
    try {
      const file = new File(uri);
      if (file.exists) file.delete();
    } catch (e) {
      console.warn('[flashcards] could not delete image', e);
    }
  }
}
