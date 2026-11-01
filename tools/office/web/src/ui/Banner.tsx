// Big banners over the farm, readable from across the room: shipped (green, the truck is at the barn), barn on
// fire (red, a run failed or Claude stopped on an error), plan ready (amber). The stage edge glows too.
import { useEffect, useRef, useState } from 'react';
import { sortBanners, useBanners, type Banner } from '../alerts';
import { useView } from '../farm/view';
import { translate, useT, type T } from '../i18n';
import { useOfficeStore } from '../store/office';
import type { Lang } from '../farm/view';
import { useDesk, type DeskTab } from './desk';
import { Icon } from './icons';

const ICON: Record<Banner['kind'], string> = { done: '🚚', fire: '🔥', ready: '📋', warn: '⚠️', info: '💬' };

export function bannerTitle(b: Banner, t: T): string {
  const vars = { key: b.key ?? '—', cmd: b.command ?? '' };
  switch (b.reason) {
    case 'shipped':
      return t('bannerShipped', vars);
    case 'runFailed':
      return t('bannerRunFailed', vars);
    case 'apiError':
      return t('bannerApiError', vars);
    case 'blocked':
      return t('bannerBlocked', vars);
    case 'planReady':
      return t('bannerPlanReady', vars);
    case 'notShipped':
      return t('bannerNotShipped', vars);
    case 'finished':
      return t('bannerFinished', vars);
  }
}

export function bannerTitleIn(lang: Lang, b: Banner): string {
  return bannerTitle(b, (key, vars) => translate(lang, key, vars));
}

const TAB: Record<Banner['reason'], DeskTab> = {
  shipped: 'result',
  runFailed: 'log',
  apiError: 'log',
  blocked: 'log',
  planReady: 'plan',
  notShipped: 'result',
  finished: 'log',
};

/** Offline for a while: the dashboard cannot see anything any more. */
function useLongOffline(): boolean {
  const connection = useOfficeStore((s) => s.connection);
  const [long, setLong] = useState(false);
  useEffect(() => {
    if (connection !== 'offline') {
      setLong(false);
      return;
    }
    const timer = setTimeout(() => setLong(true), 15_000);
    return () => clearTimeout(timer);
  }, [connection]);
  return long;
}

export function Banners() {
  const t = useT();
  const list = useBanners((s) => s.list);
  const dismiss = useBanners((s) => s.dismiss);
  const openDesk = useDesk((s) => s.open);
  const ask = useView((s) => s.ask);
  const selectSession = useOfficeStore((s) => s.selectSession);
  const offline = useLongOffline();
  const sorted = sortBanners(list);
  const top = sorted[0];
  const rest = sorted.slice(1, 3);
  const flash = offline ? 'fire' : top && (top.kind === 'fire' || top.kind === 'done' || top.kind === 'ready') ? top.kind : '';

  // Info banners hide themselves; the others stay until the user closes them.
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    for (const b of list) {
      if (b.kind === 'info' && !timers.current.has(b.id)) timers.current.set(b.id, setTimeout(() => dismiss(b.id), 15_000));
    }
  }, [list, dismiss]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const open = (b: Banner) => {
    if (b.sessionId && useOfficeStore.getState().sessions[b.sessionId]) {
      selectSession(b.sessionId);
      ask({ kind: 'focus', sessionId: b.sessionId });
    }
    if (b.key) openDesk(b.key, TAB[b.reason], b.runId ?? null);
    dismiss(b.id);
  };

  return (
    <>
      {flash && <div className={`stage-flash ${flash}`} aria-hidden="true" />}
      <div className="banners" role="status" aria-live="polite">
        {offline && (
          <div className="banner fire big">
            <span className="banner-icon">🔥</span>
            <span className="banner-text">
              <strong>{t('bannerOffline')}</strong>
            </span>
          </div>
        )}
        {top && (
          <div className={`banner ${top.kind} big`}>
            <span className="banner-icon">{ICON[top.kind]}</span>
            <span className="banner-text">
              <strong>{bannerTitle(top, t)}</strong>
              {top.detail && <small title={top.detail}>{top.detail}</small>}
            </span>
            {top.key && (
              <button type="button" className="btn" onClick={() => open(top)}>
                {t('bannerOpen')}
              </button>
            )}
            <button type="button" className="icon-btn" onClick={() => dismiss(top.id)} aria-label={t('close')}>
              <Icon name="close" />
            </button>
          </div>
        )}
        {rest.map((b) => (
          <div key={b.id} className={`banner ${b.kind}`}>
            <span className="banner-icon">{ICON[b.kind]}</span>
            <span className="banner-text">
              <strong>{bannerTitle(b, t)}</strong>
            </span>
            {b.key && (
              <button type="button" className="btn small" onClick={() => open(b)}>
                {t('bannerOpen')}
              </button>
            )}
            <button type="button" className="icon-btn" onClick={() => dismiss(b.id)} aria-label={t('close')}>
              <Icon name="close" size={14} />
            </button>
          </div>
        ))}
        {sorted.length > 3 && <span className="banner-more">{t('bannerMore', { n: sorted.length - 3 })}</span>}
      </div>
    </>
  );
}
