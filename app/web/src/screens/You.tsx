import { APP_VERSION, SITE_BASE } from '../config';
import { clearSession } from '../api/session';
import { acuity } from '../lib/progress';
import { listStudies, deleteStudy } from '../lib/studies';
import { useApp } from '../state';

export function You() {
  const app = useApp();
  const counted = app.progress.history.filter((h) => h.counted).slice().reverse();
  const live = !app.demo && app.connection === 'connected' && app.user;

  const deleteAll = async () => {
    if (!window.confirm('Delete all your Taste data from this device? This removes your studies, test history, settings and Pinterest connection. Pins you published stay on Pinterest.')) return;
    if (live) await app.disconnect();
    for (const s of await listStudies()) await deleteStudy(s.id);
    clearSession();
    try {
      for (const key of Object.keys(localStorage)) if (key.startsWith('st.')) localStorage.removeItem(key);
      for (const key of Object.keys(sessionStorage)) if (key.startsWith('st.')) sessionStorage.removeItem(key);
    } catch {
      /* ignore */
    }
    location.replace(location.pathname);
  };

  return (
    <section className="screen">
      <h1 className="chart__row screen-title">You</h1>

      <h2 className="title">Your eye over time</h2>
      {counted.length === 0 ? (
        <p>Take today’s test to get your first reading. Everyone starts at 20/200.</p>
      ) : (
        <ul className="history">
          {counted.map((h) => (
            <li key={h.at}>
              <span>{new Date(h.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
              <span className="history__value">{acuity(h.after)}</span>
            </li>
          ))}
        </ul>
      )}

      <h2 className="title">Pinterest</h2>
      <div className="panel panel--quiet">
        {app.demo ? (
          <p>Demo mode is on, so Pinterest is simulated as @demo.eye.</p>
        ) : live ? (
          <>
            <p>Connected as @{app.user!.username}</p>
            <button className="st-btn" onClick={() => app.disconnect().then(() => app.showToast({ text: 'Disconnected from Pinterest.' }))}>
              Disconnect
            </button>
          </>
        ) : app.connection === 'checking' ? (
          <p>Checking your Pinterest connection…</p>
        ) : (
          <>
            <p>To publish your studies as Pins to your own boards.</p>
            <button className="st-btn st-btn--primary" onClick={() => app.connect('#/you')}>
              Connect Pinterest
            </button>
          </>
        )}
      </div>

      <h2 className="title">Demo mode</h2>
      <label className={`switch${app.demoLocked ? ' is-locked' : ''}`}>
        <input type="checkbox" role="switch" checked={app.demo} disabled={app.demoLocked} onChange={(e) => app.setDemo(e.target.checked)} />
        <span className="switch__track" aria-hidden="true" />
        <span>Explore with sample boards. Publishing is simulated.</span>
      </label>
      {app.demoLocked ? <p className="small muted">This copy of Taste isn’t connected to Pinterest yet, so demo mode stays on.</p> : null}

      <h2 className="title">Your data</h2>
      <ul className="plain-list">
        <li>We don’t store anything from Pinterest.</li>
        <li>Your test answers and studies live on this device.</li>
        <li>A study goes to Pinterest only when you choose Publish.</li>
      </ul>
      <p>
        <a className="link" href={`${SITE_BASE}privacy/`}>
          Privacy
        </a>
        {' · '}
        <a className="link" href={`${SITE_BASE}terms/`}>
          Terms
        </a>
      </p>
      <button className="st-btn st-btn--danger" onClick={deleteAll}>
        Delete all my data
      </button>

      <h2 className="title">About</h2>
      <p className="small">Taste {APP_VERSION}. Made by Starry Shen.</p>
      <p className="small">Taste is not affiliated with or endorsed by Pinterest.</p>
    </section>
  );
}
