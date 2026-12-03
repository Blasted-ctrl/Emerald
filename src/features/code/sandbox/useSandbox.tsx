import { useCallback, useEffect, useState, useSyncExternalStore, type ReactElement } from 'react';

import { SandboxFrame } from './SandboxFrame';
import type { SandboxCommand } from './protocol';
import { SandboxSession, type SessionState } from './session';

/**
 * One sandbox per screen. Returns the session (run, stop, limits), its
 * state, and the hidden frame element the screen must render. Leaving the
 * screen unmounts the frame, which destroys the WebView and anything still
 * running in it.
 */
export function useSandbox(): {
  session: SandboxSession;
  state: SessionState;
  frame: ReactElement;
} {
  const [session] = useState(() => new SandboxSession());
  const state = useSyncExternalStore(session.subscribe, session.getState, session.getState);

  useEffect(() => () => session.dispose(), [session]);

  const onTransport = useCallback(
    (send: ((cmd: SandboxCommand) => void) | null) => session.attach(send ? { send } : null),
    [session],
  );
  const onMessage = useCallback((raw: string) => session.handleMessage(raw), [session]);
  const onCrash = useCallback(() => session.handleCrash(), [session]);

  const frame = (
    <SandboxFrame
      key={state.generation}
      onTransport={onTransport}
      onMessage={onMessage}
      onCrash={onCrash}
    />
  );
  return { session, state, frame };
}
