import { useEffect, useMemo, useRef, type ComponentType, type Ref } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { WebView } from 'react-native-webview';

import { buildSandboxHtml, SANDBOX_BASE_URL } from './page';
import { injectionFor, type SandboxCommand } from './protocol';

export type SandboxFrameProps = {
  /** Receives the transport once the frame is mounted, and null when it goes away. */
  onTransport: (send: ((cmd: SandboxCommand) => void) | null) => void;
  onMessage: (raw: string) => void;
  onCrash: () => void;
};

type WebViewHandle = { injectJavaScript: (script: string) => void };

/**
 * The exact WebView props this frame relies on. The library's own prop type
 * (an intersection of its iOS, Android and Windows props) collapses to
 * `never` against React Native 0.88's types, so the component is narrowed to
 * this explicit list instead of using a loose cast at each prop.
 */
type SandboxWebViewProps = {
  ref?: Ref<WebViewHandle>;
  source: { html: string; baseUrl: string };
  originWhitelist: string[];
  onShouldStartLoadWithRequest: (req: { url: string }) => boolean;
  onMessage: (e: { nativeEvent: { data: string } }) => void;
  onRenderProcessGone: () => void;
  onContentProcessDidTerminate: () => void;
  javaScriptEnabled: boolean;
  domStorageEnabled: boolean;
  allowFileAccess: boolean;
  allowFileAccessFromFileURLs: boolean;
  allowUniversalAccessFromFileURLs: boolean;
  cacheEnabled: boolean;
  cacheMode: 'LOAD_NO_CACHE';
  incognito: boolean;
  thirdPartyCookiesEnabled: boolean;
  sharedCookiesEnabled: boolean;
  geolocationEnabled: boolean;
  mediaPlaybackRequiresUserAction: boolean;
  mixedContentMode: 'never';
  javaScriptCanOpenWindowsAutomatically: boolean;
  saveFormDataDisabled: boolean;
  webviewDebuggingEnabled: boolean;
  style: StyleProp<ViewStyle>;
};
const SandboxWebView = WebView as unknown as ComponentType<SandboxWebViewProps>;

const ALLOWED = new Set(['about:blank', SANDBOX_BASE_URL]);

/**
 * Hidden WebView hosting the sandbox page (Android and iOS).
 *
 * Everything the page could use to reach outside is off: no file or content
 * access, no storage, no cookies, no geolocation, no media autoplay, no
 * navigation away from the page. The page itself forbids all network
 * requests with its CSP. Remounting this component destroys the WebView.
 */
export function SandboxFrame({ onTransport, onMessage, onCrash }: SandboxFrameProps) {
  const ref = useRef<WebViewHandle>(null);
  const html = useMemo(() => buildSandboxHtml(), []);

  useEffect(() => {
    onTransport((cmd) => ref.current?.injectJavaScript(injectionFor(cmd)));
    return () => onTransport(null);
  }, [onTransport]);

  return (
    <View
      style={styles.hidden}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <SandboxWebView
        ref={ref}
        source={{ html, baseUrl: SANDBOX_BASE_URL }}
        originWhitelist={['*']}
        onShouldStartLoadWithRequest={(req) => ALLOWED.has(req.url)}
        onMessage={(e) => onMessage(e.nativeEvent.data)}
        onRenderProcessGone={onCrash}
        onContentProcessDidTerminate={onCrash}
        javaScriptEnabled
        domStorageEnabled={false}
        allowFileAccess={false}
        allowFileAccessFromFileURLs={false}
        allowUniversalAccessFromFileURLs={false}
        cacheEnabled={false}
        cacheMode="LOAD_NO_CACHE"
        incognito
        thirdPartyCookiesEnabled={false}
        sharedCookiesEnabled={false}
        geolocationEnabled={false}
        mediaPlaybackRequiresUserAction
        mixedContentMode="never"
        javaScriptCanOpenWindowsAutomatically={false}
        saveFormDataDisabled
        webviewDebuggingEnabled={false}
        style={styles.web}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  hidden: {
    position: 'absolute',
    width: 1,
    height: 1,
    opacity: 0,
    overflow: 'hidden',
    left: -10,
    top: -10,
  },
  web: { width: 1, height: 1, backgroundColor: 'transparent' },
});
