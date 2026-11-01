import { FarmScene } from './farm/FarmScene';
import { useHistoryLiveRefresh } from './queries/history';
import { useTicketsLiveRefresh } from './queries/tickets';
import { useAlerts } from './store/useAlerts';
import { useLiveSync } from './store/useLiveSync';
import { ActivityPanel } from './ui/ActivityPanel';
import { Banners } from './ui/Banner';
import { SessionsPanel } from './ui/SessionsPanel';
import { TicketDesk } from './ui/TicketDesk';
import { Toolbar } from './ui/Toolbar';
import { TopBar } from './ui/TopBar';

export function App() {
  useLiveSync();
  useHistoryLiveRefresh();
  useTicketsLiveRefresh();
  useAlerts();

  return (
    <div className="app">
      <TopBar />
      <main className="layout">
        <SessionsPanel />
        <section className="stage">
          <FarmScene />
          <Banners />
          <Toolbar />
        </section>
        <ActivityPanel />
      </main>
      <TicketDesk />
    </div>
  );
}
