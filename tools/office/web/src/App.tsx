import { OfficeScene } from './office/OfficeScene';
import { useHistoryLiveRefresh } from './queries/history';
import { useLiveSync } from './store/useLiveSync';
import { AgentHistory, AgentList, Timeline } from './ui/Panel';
import { AlertsButton, ConnectionBadge, RoomTabs } from './ui/TopBar';

export function App() {
  useLiveSync();
  useHistoryLiveRefresh();

  return (
    <div className="app">
      <header className="topbar">
        <h1>AI Office</h1>
        <RoomTabs />
        <div className="spacer" />
        <AlertsButton />
        <ConnectionBadge />
      </header>
      <main className="layout">
        <section className="stage">
          <OfficeScene />
        </section>
        <aside className="panel">
          <AgentList />
          <AgentHistory />
          <Timeline />
        </aside>
      </main>
    </div>
  );
}
