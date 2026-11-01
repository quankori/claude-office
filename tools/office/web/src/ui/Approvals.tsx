// What waits for the user: Claude Code permission prompts (answered here instead of in the terminal) and plans
// awaiting approval (approved here like /approve without notes).
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { approvePlan, decidePermission, fetchPlan } from '../api/client';
import { planStatusText, useLang, useT } from '../i18n';
import { roleLabel } from '../office/palette';
import { useOfficeStore } from '../store/office';
import type { PermissionView, PlanView } from '../types';
import { useNow } from '../useHeldValue';
import { useDesk } from './desk';
import { activityText } from './format';
import { Icon } from './icons';
import { Markdown } from './Markdown';

export function PermissionCard({ p }: { p: PermissionView }) {
  const t = useT();
  const lang = useLang();
  const clockOffsetMs = useOfficeStore((s) => s.clockOffsetMs);
  const room = useOfficeStore((s) => p.ticketKey ?? s.sessions[p.sessionId]?.ticketKey ?? p.project);
  const now = useNow(1000);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const left = Math.max(0, Math.round((Date.parse(p.expiresAt) - now - clockOffsetMs) / 1000));

  const answer = async (decision: 'allow' | 'deny') => {
    setBusy(true);
    setError(null);
    try {
      await decidePermission(p.id, decision);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <li className="approval perm">
      <div className="approval-head">
        <Icon name="attention" size={15} />
        <strong>{room}</strong>
        <span className="mono muted">{p.runId ? t('minutesLeft', { m: Math.ceil(left / 60) }) : t('secondsLeft', { s: left })}</span>
      </div>
      <p className="approval-text">
        {t('wantsTo', { who: roleLabel(p.role, lang), what: activityText({ hook: 'PreToolUse', tool: p.tool, target: p.target }, lang) })}
      </p>
      <div className="approval-actions">
        <button type="button" className="btn ok" disabled={busy} onClick={() => void answer('allow')}>
          {t('allow')}
        </button>
        <button type="button" className="btn no" disabled={busy} onClick={() => void answer('deny')}>
          {t('deny')}
        </button>
      </div>
      <p className="muted tiny">{p.runId ? t('runAsks') : t('terminalFallback')}</p>
      {error && <p className="error tiny">{t('failed', { msg: error })}</p>}
    </li>
  );
}

/** A plan of another folder than the workspace (other projects can report to the same office). */
function PlanModal({ plan, onClose, onApprove, busy }: { plan: PlanView; onClose: () => void; onApprove: () => void; busy: boolean }) {
  const t = useT();
  const text = useQuery({
    queryKey: ['plan', plan.cwd, plan.ticketKey],
    queryFn: ({ signal }) => fetchPlan(plan.cwd, plan.ticketKey, signal),
  });
  return (
    <div className="modal-back" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <header>
          <strong>Plan {plan.ticketKey}</strong>
          <span className={`tag-status st-${text.data?.status || plan.status}`}>{planStatusText(t, text.data?.status || plan.status)}</span>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t('close')}>
            <Icon name="close" />
          </button>
        </header>
        <div className="plan-body">
          {text.isPending && <p className="muted">{t('loading')}</p>}
          {text.isError && <p className="error">{t('failed', { msg: String(text.error) })}</p>}
          {text.data && <Markdown text={text.data.markdown} />}
        </div>
        <footer>
          <span className="muted tiny">{t('approveNotes', { key: plan.ticketKey })}</span>
          <button type="button" className="btn ok" disabled={busy || plan.status !== 'WAITING_APPROVAL'} onClick={onApprove}>
            {t('approveThisPlan')}
          </button>
        </footer>
      </div>
    </div>
  );
}

export function Approvals() {
  const t = useT();
  const permissions = useOfficeStore((s) => s.permissions);
  const plans = useOfficeStore((s) => s.plans);
  const setPlans = useOfficeStore((s) => s.setPlans);
  const workspace = useOfficeStore((s) => s.runner.workspace);
  const openDesk = useDesk((s) => s.open);
  const [viewing, setViewing] = useState<PlanView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const waiting = plans.filter((p) => p.status === 'WAITING_APPROVAL' && p.cwd);

  const approve = async (plan: PlanView) => {
    setBusy(plan.ticketKey);
    try {
      const res = await approvePlan(plan.cwd, plan.ticketKey);
      if (res?.plans) setPlans(res.plans);
      setNotice({ text: t('approved', { key: plan.ticketKey }), error: false });
      setViewing(null);
    } catch (e) {
      setNotice({ text: t('failed', { msg: e instanceof Error ? e.message : String(e) }), error: true });
    } finally {
      setBusy(null);
    }
  };

  const read = (plan: PlanView) => {
    if (workspace && plan.cwd === workspace) openDesk(plan.ticketKey, 'plan');
    else setViewing(plan);
  };

  if (permissions.length === 0 && waiting.length === 0 && !notice) return null;
  return (
    <section className="approvals">
      <h3 className="group">
        {t('waitingForYou')} <span>{permissions.length + waiting.length}</span>
      </h3>
      <ul>
        {permissions.map((p) => (
          <PermissionCard key={p.id} p={p} />
        ))}
        {waiting.map((plan) => (
          <li key={`${plan.cwd}|${plan.ticketKey}`} className="approval plan">
            <div className="approval-head">
              <Icon name="jira" size={15} />
              <strong>{plan.ticketKey}</strong>
            </div>
            <p className="approval-text">{t('planWaits', { key: plan.ticketKey })}</p>
            <div className="approval-actions">
              <button type="button" className="btn" onClick={() => read(plan)}>
                {t('readPlan')}
              </button>
              <button type="button" className="btn ok" disabled={busy === plan.ticketKey} onClick={() => void approve(plan)}>
                {t('approve')}
              </button>
            </div>
          </li>
        ))}
      </ul>
      {notice && (
        <p className={`notice ${notice.error ? 'error' : ''}`}>
          {notice.text}
          <button type="button" className="icon-btn" onClick={() => setNotice(null)} aria-label={t('close')}>
            <Icon name="close" size={14} />
          </button>
        </p>
      )}
      {viewing && <PlanModal plan={viewing} busy={busy === viewing.ticketKey} onClose={() => setViewing(null)} onApprove={() => void approve(viewing)} />}
    </section>
  );
}
