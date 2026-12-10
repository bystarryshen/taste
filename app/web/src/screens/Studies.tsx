import { useEffect, useRef, useState } from 'react';
import type { StPin } from '../../../shared/types';
import { ApiError, allBoards, findStudiesBoard, pinUrl, STUDIES_BOARD } from '../api/pinterest';
import { EmptyState, Spinner } from '../components/ui';
import { go } from '../lib/route';
import { listStudies, type Study } from '../lib/studies';
import { useApp } from '../state';
import { StudyThumb } from './Home';

type Published = { state: 'idle' } | { state: 'loading' } | { state: 'none' } | { state: 'ok'; pins: StPin[] } | { state: 'error'; message: string };

export function Studies() {
  const app = useApp();
  const api = app.api;
  const [drafts, setDrafts] = useState<Study[] | null>(null);
  const [published, setPublished] = useState<Published>({ state: 'idle' });
  // Keep the latest callbacks in a ref, so the Pinterest fetch below runs once per visit (Trial: 1,000 calls a day).
  const appRef = useRef(app);
  appRef.current = app;

  useEffect(() => {
    listStudies().then(setDrafts);
  }, []);

  // Published studies are read live from Pinterest on every visit and never stored.
  useEffect(() => {
    if (!api) {
      setPublished({ state: 'idle' });
      return;
    }
    let alive = true;
    setPublished({ state: 'loading' });
    (async () => {
      const board = findStudiesBoard(await allBoards(api));
      if (!board) return setPublished({ state: 'none' });
      const page = await api.boardPins(board.id);
      if (alive) setPublished({ state: 'ok', pins: page.items });
    })().catch((err) => {
      if (!alive) return;
      if (err instanceof ApiError && err.needsReconnect) appRef.current.connectionLost();
      const code = err instanceof ApiError ? err.code : 'server_error';
      const message =
        code === 'access_denied'
          ? 'Pinterest didn’t allow this just now. Your studies on this device are safe.'
          : code === 'rate_limited'
            ? 'Pinterest’s daily limit is reached. Try again tomorrow.'
            : 'Couldn’t reach Pinterest. Your studies on this device are safe. Try again in a moment.';
      setPublished({ state: 'error', message });
    });
    return () => {
      alive = false;
    };
  }, [api]);

  const empty = drafts !== null && drafts.length === 0 && (published.state !== 'ok' || published.pins.length === 0);

  return (
    <section className="screen">
      <h1 className="chart__row screen-title">Studies</h1>

      {empty ? (
        <EmptyState
          title="No studies yet"
          text="Take a photo of something you love and write down why."
          action={
            <button className="st-btn st-btn--primary" onClick={() => go('/studio')}>
              Make a study
            </button>
          }
        />
      ) : (
        <div className="actions">
          <button className="st-btn st-btn--primary" onClick={() => go('/studio')}>
            Make a study
          </button>
        </div>
      )}

      {drafts && drafts.length > 0 ? (
        <>
          <h2 className="title">On this device</h2>
          <div className="grid grid--2">
            {drafts.map((s) => (
              <StudyThumb key={s.id} study={s} showTag onOpen={() => go(`/studio/${s.id}`)} />
            ))}
          </div>
        </>
      ) : null}

      <h2 className="title">On your {STUDIES_BOARD} board</h2>
      {!api ? (
        <div className="panel panel--quiet">
          <p>Connect Pinterest to see the studies you’ve published.</p>
          <button className="st-btn" onClick={() => app.connect('#/studies')}>
            Connect Pinterest
          </button>
        </div>
      ) : published.state === 'loading' ? (
        <Spinner label="Loading from Pinterest" />
      ) : published.state === 'none' ? (
        <p>You haven’t published a study yet. Your first one creates a “{STUDIES_BOARD}” board.</p>
      ) : published.state === 'error' ? (
        <EmptyState title="Published studies aren’t available" text={published.message} action={<button className="st-btn" onClick={() => location.reload()}>Try again</button>} />
      ) : published.state === 'ok' ? (
        published.pins.length === 0 ? (
          <p>Your “{STUDIES_BOARD}” board is empty.</p>
        ) : (
          <div className="grid grid--2">
            {published.pins.map((p) =>
              p.thumb ? (
                <a key={p.id} className="thumb" href={api.kind === 'live' ? pinUrl(p.id) : undefined} target="_blank" rel="noopener noreferrer" aria-label={`${p.title || 'Study'}${api.kind === 'live' ? ', opens on Pinterest' : ''}`}>
                  <img src={p.thumb.url} alt={p.altText || p.title} loading="lazy" />
                </a>
              ) : null,
            )}
          </div>
        )
      ) : null}
      {api && published.state === 'ok' ? <p className="small muted">Shown live from Pinterest. Taste doesn’t keep a copy.</p> : null}
    </section>
  );
}
