import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useView } from '../farm/view';
import { useT } from '../i18n';
import { enableAlerts } from '../notify';
import { useOfficeStore } from '../store/office';
import { useNow } from '../useHeldValue';
import { CowFace, Icon } from './icons';
import { TicketBar } from './TicketBar';

function AlertsButton() {
  const t = useT();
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
      setError(ok ? null : t('alertsBlocked'));
    } catch {
      setError(t('alertsFailed'));
    }
  };

  return (
    <button
      type="button"
      className={`top-btn ${on ? 'on' : ''}`}
      onClick={() => void toggle()}
      title={error ?? (on ? t('alertsOnHint') : t('alertsOffHint'))}
    >
      <Icon name="bell" size={17} />
      <span>{on ? t('alertsOn') : t('alerts')}</span>
    </button>
  );
}

function LanguageSwitch() {
  const t = useT();
  const lang = useView((s) => s.lang);
  const setLang = useView((s) => s.setLang);
  return (
    <div className="lang" role="group" aria-label={t('language')}>
      {(['vi', 'en'] as const).map((l) => (
        <button key={l} type="button" className={lang === l ? 'on' : ''} onClick={() => setLang(l)}>
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

export function TopBar() {
  const t = useT();
  const connection = useOfficeStore((s) => s.connection);
  const demo = useOfficeStore(useShallow((s) => Object.keys(s.sessions).some((id) => id.startsWith('replay-'))));
  const attention = useOfficeStore(
    useShallow((s) => Math.max(Object.values(s.agents).filter((a) => a.attention).length, s.permissions.length)),
  );
  const now = useNow(10_000);
  return (
    <header className="topbar">
      <div className="brand">
        <span className="logo">
          <CowFace size={30} />
        </span>
        <h1>AI Office</h1>
        <span className="clock mono">{new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}</span>
        {demo && <span className="badge-demo">{t('demo')}</span>}
      </div>
      <TicketBar />
      <div className="spacer" />
      {attention > 0 && (
        <span className="top-alert">
          <Icon name="attention" size={15} /> {attention === 1 ? t('cowNeedsYou') : t('cowsNeedYou', { n: attention })}
        </span>
      )}
      <span className={`conn conn-${connection}`} role="status">
        <span className="dot" />
        {connection === 'live' ? t('connLive') : connection === 'connecting' ? t('connSyncing') : t('connOffline')}
      </span>
      <LanguageSwitch />
      <AlertsButton />
    </header>
  );
}
