import { useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { enableAlerts } from '../notify';
import { useOfficeStore, type Connection } from '../store/office';
import { roomLabel } from './format';

const CONNECTION_LABELS: Record<Connection, string> = {
  live: 'Live',
  connecting: 'Syncing…',
  offline: 'Offline, retrying…',
};

export function RoomTabs() {
  const sessions = useOfficeStore(useShallow((s) => Object.values(s.sessions)));
  const selected = useOfficeStore((s) => s.selectedSessionId);
  const select = useOfficeStore((s) => s.selectSession);
  const attentionRooms = useOfficeStore(
    useShallow((s) => Object.values(s.agents).filter((a) => a.attention).map((a) => a.sessionId)),
  );
  const sorted = useMemo(
    () => [...sessions].sort((a, b) => Date.parse(a.firstSeen) - Date.parse(b.firstSeen)),
    [sessions],
  );

  if (sorted.length === 0) return <span className="muted">No rooms yet</span>;
  return (
    <nav className="rooms" aria-label="Rooms (sessions)">
      {sorted.map((s) => (
        <button
          key={s.id}
          type="button"
          className={['room', s.id === selected && 'active', s.ended && 'ended'].filter(Boolean).join(' ')}
          onClick={() => select(s.id)}
          title={s.cwd}
        >
          {attentionRooms.includes(s.id) && <span className="badge">!</span>}
          {roomLabel(s)}
        </button>
      ))}
    </nav>
  );
}

export function ConnectionBadge() {
  const connection = useOfficeStore((s) => s.connection);
  return (
    <span className={`conn conn-${connection}`} role="status">
      {CONNECTION_LABELS[connection]}
    </span>
  );
}

export function AlertsButton() {
  const on = useOfficeStore((s) => s.alertsOn);
  const setOn = useOfficeStore((s) => s.setAlertsOn);
  const [error, setError] = useState<string | null>(null);

  const toggle = async () => {
    if (on) {
      setOn(false);
      return;
    }
    try {
      const ok = await enableAlerts();
      setOn(ok);
      setError(ok ? null : 'The browser is blocking notifications');
    } catch {
      setError('Could not enable sound/notifications');
    }
  };

  return (
    <button type="button" className={`alerts ${on ? 'on' : ''}`} onClick={() => void toggle()} title={error ?? undefined}>
      {on ? 'Alerts: on' : 'Enable alerts & sound'}
      {error && <span className="error"> ({error})</span>}
    </button>
  );
}
