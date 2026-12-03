import { ImageFormat, Skia } from '@shopify/react-native-skia';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';

import { createId } from '@/utils/id';

import { IMAGE_FOLDER, imageFolder, rememberImage } from './images';

/**
 * Large photos are scaled down on import: a page is 1000 units wide, so more
 * than this many pixels only costs memory and storage. Anything that is not
 * already JPEG or PNG (HEIC, WebP) is re-encoded, because PDF export can only
 * embed those two.
 */
const MAX_SIDE = 2400;

export type ImportedImage = { file: string; width: number; height: number };

/** Copies (and if needed scales down and re-encodes) a picked image into Emerald's storage. */
export async function importImage(sourceUri: string, mimeType?: string | null): Promise<ImportedImage> {
  const data = await Skia.Data.fromURI(sourceUri);
  const decoded = Skia.Image.MakeImageFromEncoded(data);
  if (!decoded) throw new Error('This image could not be read. Try a JPEG or PNG.');
  const w = decoded.width();
  const h = decoded.height();
  if (!w || !h) throw new Error('This image is empty.');
  const k = Math.min(1, MAX_SIDE / Math.max(w, h));
  const tw = Math.max(1, Math.round(w * k));
  const th = Math.max(1, Math.round(h * k));
  const isPng = /png/i.test(mimeType ?? '') || /\.png$/i.test(sourceUri);
  const isJpeg = /jpe?g/i.test(mimeType ?? '') || /\.jpe?g$/i.test(sourceUri);
  const dest = new File(imageFolder(), `${createId()}.${isPng ? 'png' : 'jpg'}`);
  let image = decoded;
  if (k < 1 || (!isPng && !isJpeg)) {
    const surface = Skia.Surface.Make(tw, th);
    if (!surface) throw new Error('Not enough memory to prepare this image.');
    const paint = Skia.Paint();
    paint.setAntiAlias(true);
    surface.getCanvas().drawImageRect(decoded, Skia.XYWHRect(0, 0, w, h), Skia.XYWHRect(0, 0, tw, th), paint);
    surface.flush();
    image = surface.makeImageSnapshot();
    const bytes = image.encodeToBytes(isPng ? ImageFormat.PNG : ImageFormat.JPEG, 88);
    if (!bytes.length) throw new Error('The image could not be saved.');
    dest.create({ intermediates: true, overwrite: true });
    await dest.write(bytes);
  } else {
    await new File(sourceUri).copy(dest);
  }
  if (!dest.exists) throw new Error('The image could not be copied into Emerald.');
  const file = `${IMAGE_FOLDER}/${dest.name}`;
  rememberImage(file, image);
  return { file, width: tw, height: th };
}

export type ImageSource = 'library' | 'camera' | 'files';

/** Lets the user pick or take a photo. Resolves null when cancelled. */
export async function pickImage(source: ImageSource): Promise<{ uri: string; mimeType: string | null } | null> {
  if (source === 'files') {
    const result = await DocumentPicker.getDocumentAsync({ type: 'image/*', copyToCacheDirectory: true, multiple: false });
    if (result.canceled) return null;
    const asset = result.assets[0];
    return asset ? { uri: asset.uri, mimeType: asset.mimeType ?? null } : null;
  }
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) throw new Error('Emerald needs camera access to take a photo. You can allow it in Android settings.');
  }
  const result =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
  const asset = result.canceled ? null : result.assets[0];
  return asset ? { uri: asset.uri, mimeType: asset.mimeType ?? null } : null;
}
