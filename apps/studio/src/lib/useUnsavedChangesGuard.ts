import { useCallback, useContext, useEffect, useState } from 'react';
import { UNSAFE_NavigationContext, type Navigator } from 'react-router-dom';

export interface UnsavedChangesGuard {
  /** True while a move to another page waits for the person's answer. */
  blocked: boolean;
  /** Give up the waiting move and keep the page. */
  stay: () => void;
  /** Make the waiting move. The page's unsaved entries are lost. */
  leave: () => void;
}

/**
 * Holds a move to another page while `dirty`, so the page can ask first. Closing or reloading the
 * tab gets the browser's own question.
 *
 * Studio mounts a plain BrowserRouter, and react-router's useBlocker needs a data router. So this
 * wraps the router's `push`, which links and `navigate()` both use. `replace` passes: sign-in and
 * route redirects use it and must not wait. The browser's Back button is not held.
 */
export function useUnsavedChangesGuard(dirty: boolean): UnsavedChangesGuard {
  const { navigator } = useContext(UNSAFE_NavigationContext);
  const [pending, setPending] = useState<(() => void) | null>(null);

  useEffect(() => {
    if (!dirty) return;
    const push = navigator.push;
    const held: Navigator['push'] = (...args) => {
      setPending(() => () => push.apply(navigator, args));
    };
    navigator.push = held;
    return () => { if (navigator.push === held) navigator.push = push; };
  }, [dirty, navigator]);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  const stay = useCallback(() => setPending(null), []);
  const leave = useCallback(() => {
    setPending(null);
    pending?.();
  }, [pending]);

  return { blocked: pending !== null, stay, leave };
}
