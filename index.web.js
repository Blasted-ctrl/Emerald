// `@expo/metro-runtime` must be the first import for Fast Refresh on web.
import '@expo/metro-runtime';
import { LoadSkiaWeb } from '@shopify/react-native-skia/lib/module/web';

// Skia binds to the global CanvasKit when its module is first evaluated, and
// Expo Router evaluates route modules (many of which draw with Skia) as it
// mounts. So the WebAssembly build has to be on the page before the router
// is even required. canvaskit.wasm is copied into public/ by `npm run web`.
LoadSkiaWeb({ locateFile: () => '/canvaskit.wasm' }).then(() => {
  const { App } = require('expo-router/build/qualified-entry');
  const { renderRootComponent } = require('expo-router/build/renderRootComponent');
  renderRootComponent(App);
});
