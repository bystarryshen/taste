import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { StStatus, StUser } from '../../shared/types';
import { demoApi } from './api/demo';
import { ApiError, fetchStatus, liveApi, type PinterestApi } from './api/pinterest';
import { beginConnect, clearSession, getSession, type ConnectOutcome } from './api/session';
import { loadProgress, saveProgress, type Progress } from './lib/progress';

export interface Toast {
  text: string;
  action?: { label: string; href: string };
}

export interface Notice {
  text: string;
  tone: 'info' | 'error';
}

interface AppState {
  /** undefined while checking; null when there is no Taste server (e.g. the GitHub Pages copy). */
  status: StStatus | null | undefined;
  demo: boolean;
  /** Demo mode can't be turned off when the server has no Pinterest keys. */
  demoLocked: boolean;
  setDemo(on: boolean): void;
  connection: 'checking' | 'connected' | 'disconnected';
  user: StUser | null;
  /** The Pinterest API to use right now: demo, live, or null when not connected. */
  api: PinterestApi | null;
  connect(returnRoute?: string): void;
  disconnect(): Promise<void>;
  /** Call when a live request says the connection ended. */
  connectionLost(): void;
  progress: Progress;
  setProgress(p: Progress): void;
  onboarded: boolean;
  markOnboarded(): void;
  notice: Notice | null;
  setNotice(n: Notice | null): void;
  toast: Toast | null;
  showToast(t: Toast | null): void;
}

const Ctx = createContext<AppState | null>(null);

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}
function writeFlag(key: string, on: boolean) {
  try {
    if (on) localStorage.setItem(key, '1');
    else localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

export function AppProvider({ outcome, children }: { outcome: ConnectOutcome; children: ReactNode }) {
  const [status, setStatus] = useState<StStatus | null | undefined>(undefined);
  const [demoPref, setDemoPref] = useState(() => readFlag('st.demo'));
  const [connection, setConnection] = useState<AppState['connection']>(() => (getSession() ? 'checking' : 'disconnected'));
  const [user, setUser] = useState<StUser | null>(null);
  const [progress, setProgressState] = useState<Progress>(loadProgress);
  const [onboarded, setOnboarded] = useState(() => readFlag('st.onboarded'));
  const [notice, setNotice] = useState<Notice | null>(() =>
    outcome.kind === 'error' ? { text: outcome.reason, tone: 'error' } : null,
  );
  const [toast, setToast] = useState<Toast | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const showToast = useCallback((t: Toast | null) => {
    window.clearTimeout(toastTimer.current);
    setToast(t);
    if (t) toastTimer.current = window.setTimeout(() => setToast(null), 6000);
  }, []);

  const demoLocked = status !== undefined && (status === null || status.pinterest !== 'ready');
  const demo = demoLocked || demoPref;

  useEffect(() => {
    let alive = true;
    fetchStatus().then((s) => alive && setStatus(s));
    return () => {
      alive = false;
    };
  }, []);

  // Check the saved connection once the server is known to be ready.
  useEffect(() => {
    if (status === undefined) return;
    if (!status || status.pinterest !== 'ready' || !getSession()) {
      setConnection('disconnected');
      return;
    }
    let alive = true;
    setConnection('checking');
    liveApi
      .me()
      .then((u) => {
        if (!alive) return;
        setUser(u);
        setConnection('connected');
        if (outcome.kind === 'connected') {
          setDemoPref(false);
          writeFlag('st.demo', false);
          showToast({ text: `Connected as @${u.username}.` });
        }
      })
      .catch((err) => {
        if (!alive) return;
        if (err instanceof ApiError && err.needsReconnect) {
          setConnection('disconnected');
          setUser(null);
        } else {
          // Server or Pinterest trouble: keep the session, say what happened.
          setConnection('connected');
          setNotice({ text: err instanceof Error ? err.message : 'Pinterest could not be reached.', tone: 'error' });
        }
      });
    return () => {
      alive = false;
    };
  }, [status, outcome.kind, showToast]);

  const setDemo = useCallback((on: boolean) => {
    setDemoPref(on);
    writeFlag('st.demo', on);
  }, []);

  const connect = useCallback((returnRoute?: string) => {
    beginConnect(returnRoute ?? location.hash ?? '#/');
  }, []);

  const disconnect = useCallback(async () => {
    try {
      await liveApi.signOut();
    } catch {
      clearSession();
    }
    setUser(null);
    setConnection('disconnected');
  }, []);

  const connectionLost = useCallback(() => {
    clearSession();
    setUser(null);
    setConnection('disconnected');
    setNotice({ text: 'Your Pinterest connection has ended. Connect again to publish.', tone: 'error' });
  }, []);

  const setProgress = useCallback((p: Progress) => {
    setProgressState(p);
    saveProgress(p);
  }, []);

  const markOnboarded = useCallback(() => {
    setOnboarded(true);
    writeFlag('st.onboarded', true);
  }, []);

  const api: PinterestApi | null = demo ? demoApi : connection === 'connected' ? liveApi : null;

  const value = useMemo<AppState>(
    () => ({
      status,
      demo,
      demoLocked,
      setDemo,
      connection: demo ? 'connected' : connection,
      user: demo ? { username: 'demo.eye', profileImage: null, accountType: 'BUSINESS', boardCount: 4, pinCount: 4 } : user,
      api,
      connect,
      disconnect,
      connectionLost,
      progress,
      setProgress,
      onboarded,
      markOnboarded,
      notice,
      setNotice,
      toast,
      showToast,
    }),
    [status, demo, demoLocked, setDemo, connection, user, api, connect, disconnect, connectionLost, progress, setProgress, onboarded, markOnboarded, notice, toast, showToast],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside AppProvider');
  return v;
}
