import { requireOptionalNativeModule, type EventSubscription } from 'expo';

type NativeModule = {
  enable(): Promise<void>;
  isPressed(): boolean;
  addListener(event: 'onButtonChange', listener: (e: { pressed: boolean }) => void): EventSubscription;
};

/**
 * Stylus side-button state (Android). Null on iOS, web and Expo Go, where pens
 * have no side button the app can read.
 */
export const EmeraldStylus = requireOptionalNativeModule<NativeModule>('EmeraldStylus');
