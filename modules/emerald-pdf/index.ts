import { requireOptionalNativeModule } from 'expo';

export type PdfInfo = {
  pageCount: number;
  /** Page sizes in PDF points. */
  pages: { width: number; height: number }[];
  /** Whether this OS can extract page text (Android 15+, all iOS). */
  textSupported: boolean;
};

export type RenderedPage = { uri: string; width: number; height: number };

type NativeModule = {
  getInfo(uri: string): Promise<PdfInfo>;
  renderPage(uri: string, pageIndex: number, pixelWidth: number, outPath: string): Promise<RenderedPage>;
  extractText(uri: string, pageIndex: number): Promise<{ supported: boolean; text: string }>;
};

/**
 * Native PDF renderer. Null on web and in Expo Go, where documents explain
 * that the Android app is needed instead of failing.
 */
export const EmeraldPdf = requireOptionalNativeModule<NativeModule>('EmeraldPdf');
