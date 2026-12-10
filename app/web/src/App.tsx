import { Lenses } from './components/ui';
import { SITE_BASE } from './config';
import { useRoute } from './lib/route';
import { Drill } from './screens/Drill';
import { Home } from './screens/Home';
import { Result } from './screens/Result';
import { Studies } from './screens/Studies';
import { Studio } from './screens/Studio';
import { Welcome } from './screens/Welcome';
import { You } from './screens/You';
import { useApp } from './state';

const TABS = [
  { path: '/', label: 'Test', match: (p: string) => p === '/' || p === '/test' || p === '/result' },
  { path: '/studies', label: 'Studies', match: (p: string) => p.startsWith('/studies') || p.startsWith('/studio') },
  { path: '/you', label: 'You', match: (p: string) => p === '/you' },
];

function Nav({ className }: { className: string }) {
  const path = useRoute();
  return (
    <nav className={className} aria-label="Main">
      {TABS.map((t) => (
        <a key={t.path} href={`#${t.path}`} className="nav__item" aria-current={t.match(path) ? 'page' : undefined}>
          <span className="nav__dot" aria-hidden="true" />
          {t.label}
        </a>
      ))}
    </nav>
  );
}

export function App() {
  const app = useApp();
  const path = useRoute();
  const welcome = !app.onboarded && path === '/';
  // Focused flows (the test, its result, the studio) hide the tab bar, as in the design.
  const focused = welcome || path === '/test' || path === '/result' || path.startsWith('/studio');

  let screen;
  if (welcome) screen = <Welcome />;
  else if (path === '/test') screen = <Drill key={location.hash} />;
  else if (path === '/result') screen = <Result />;
  else if (path === '/studio') screen = <Studio key="new" studyId={null} />;
  else if (path.startsWith('/studio/')) screen = <Studio key={path} studyId={decodeURIComponent(path.slice('/studio/'.length))} />;
  else if (path === '/studies') screen = <Studies />;
  else if (path === '/you') screen = <You />;
  else screen = <Home />;

  return (
    <div className={`shell${focused ? ' shell--focused' : ''}${focused && !welcome ? ' shell--flow' : ''}`}>
      <a className="skip" href="#main">
        Skip to content
      </a>
      {app.demo ? (
        <div className="demobar" role="note">
          Demo mode. Publishing is simulated.
        </div>
      ) : null}
      <header className="topbar">
        <a className="brand" href={SITE_BASE} aria-label="Taste website">
          <Lenses size={20} />
          <span className="brand__wm">Taste</span>
        </a>
        {!focused ? <Nav className="nav nav--top" /> : null}
      </header>

      {app.notice ? (
        <div className={`notice notice--${app.notice.tone}`} role={app.notice.tone === 'error' ? 'alert' : 'status'}>
          <p>{app.notice.text}</p>
          <button className="link-btn" onClick={() => app.setNotice(null)}>
            Dismiss
          </button>
        </div>
      ) : null}

      <main id="main" tabIndex={-1}>
        {screen}
      </main>

      {!focused ? <Nav className="nav nav--bottom" /> : null}

      {app.toast ? (
        <div className="toast" role="status">
          <span className="toast__text">{app.toast.text}</span>
          {app.toast.action ? (
            <a
              href={app.toast.action.href}
              {...(app.toast.action.href.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
              onClick={() => app.showToast(null)}
            >
              {app.toast.action.label}
            </a>
          ) : null}
          <button className="toast__close" onClick={() => app.showToast(null)} aria-label="Dismiss">
            ×
          </button>
        </div>
      ) : null}
    </div>
  );
}
