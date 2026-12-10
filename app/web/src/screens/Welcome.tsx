import { ChartStack } from '../components/ui';
import { go } from '../lib/route';
import { useApp } from '../state';

export function Welcome() {
  const app = useApp();
  const start = () => {
    app.markOnboarded();
    go('/test');
  };
  const connect = () => {
    app.markOnboarded();
    if (app.demoLocked) {
      app.setNotice({ text: 'Pinterest publishing isn’t switched on for this copy of Taste yet. Demo mode shows how it works.', tone: 'info' });
      go('/');
      return;
    }
    app.connect('#/');
  };
  return (
    <section className="screen screen--welcome">
      <ChartStack
        focusIn
        label="Taste. Train your eye."
        rows={[
          { text: 'Taste', row: 2, n: '20/200' },
          { text: 'Train your eye', row: 5, n: '20/70' },
        ]}
      />
      <p className="lede">Ten quick choices a day. See why one layout beats another, then make taste studies of the things you love.</p>
      <div className="actions actions--stack">
        <button className="st-btn st-btn--primary" onClick={start}>
          Take today’s test
        </button>
        <button className="st-btn" onClick={connect}>
          Connect Pinterest
        </button>
      </div>
      <p className="small muted center">Pinterest is optional. The test and the studio work without it.</p>
    </section>
  );
}
