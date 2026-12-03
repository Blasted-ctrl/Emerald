import { LoadSkiaWeb } from '@shopify/react-native-skia/lib/module/web';

/**
 * The browser preview needs Skia's WebAssembly build (CanvasKit) loaded
 * before anything draws. `npm run web` copies canvaskit.wasm into public/.
 */
export async function loadSkia(): Promise<void> {
  await LoadSkiaWeb({ locateFile: () => '/canvaskit.wasm' });
}
