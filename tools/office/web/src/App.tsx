import { FarmScene } from './farm/FarmScene';
import { useHistoryLiveRefresh } from './queries/history';
import { useLiveSync } from './store/useLiveSync';
import { ActivityPanel } from './ui/ActivityPanel';
import { SessionsPanel } from './ui/SessionsPanel';
import { Toolbar } from './ui/Toolbar';
import { TopBar } from './ui/TopBar';

export function App() {
  useLiveSync();
  useHistoryLiveRefresh();

  return (
    <div className="app">
      <TopBar />
      <main className="layout">
        <SessionsPanel />
        <section className="stage">
          <FarmScene />
          <Toolbar />
        </section>
        <ActivityPanel />
      </main>
    </div>
  );
}
