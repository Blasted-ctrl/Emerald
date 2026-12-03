import { useEffect, useMemo, useRef, type CSSProperties } from 'react';

import { buildSandboxHtml } from './page';
import type { SandboxCommand } from './protocol';
import type { SandboxFrameProps } from './SandboxFrame';

/**
 * Web build: the sandbox page in an `<iframe sandbox="allow-scripts">`.
 * Without `allow-same-origin` the frame has an opaque origin, so it cannot
 * read the app's DOM, storage or cookies; the page's CSP blocks the network
 * and user code runs in a Worker inside it. Messages are accepted only from
 * this frame's window.
 */
export function SandboxFrame({ onTransport, onMessage }: SandboxFrameProps) {
  const ref = useRef<HTMLIFrameElement | null>(null);
  const html = useMemo(() => buildSandboxHtml(), []);

  useEffect(() => {
    const listener = (e: MessageEvent) => {
      if (ref.current && e.source === ref.current.contentWindow && typeof e.data === 'string')
        onMessage(e.data);
    };
    window.addEventListener('message', listener);
    onTransport((cmd: SandboxCommand) =>
      ref.current?.contentWindow?.postMessage(JSON.stringify(cmd), '*'),
    );
    return () => {
      window.removeEventListener('message', listener);
      onTransport(null);
    };
  }, [onTransport, onMessage]);

  return (
    <iframe
      ref={ref}
      title="Code sandbox"
      sandbox="allow-scripts"
      srcDoc={html}
      referrerPolicy="no-referrer"
      aria-hidden
      tabIndex={-1}
      style={HIDDEN}
    />
  );
}

const HIDDEN: CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  opacity: 0,
  border: 0,
  left: -10,
  top: -10,
  pointerEvents: 'none',
};
