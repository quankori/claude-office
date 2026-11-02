// The ticket box in the top bar: type a key to plan it, then approve, implement and ship it from here. Each button
// runs the same slash command as in Claude Code (one ticket at a time; the hooks still guard every step).
import { useState, type FormEvent, type ReactNode } from 'react';
import { approvePlan, startRun, startTaskRun, stopRun } from '../api/client';
import { planStatusText, useT, type TextKey } from '../i18n';
import { enableAlerts } from '../notify';
import { useTickets } from '../queries/tickets';
import { activeRun, useOfficeStore } from '../store/office';
import type { RunCommand, RunView, TicketInfo } from '../types';
import { useNow } from '../useHeldValue';
import { useDesk } from './desk';
import { formatDuration, formatTokens } from './format';
import { Icon } from './icons';
import { defaultTab, implemented, isTask, nextSteps, parseTicketInput, type Step } from './steps';

/** Starts a run and turns on sound + notifications (the click is the gesture browsers require). */
export function useStartRun() {
  const t = useT();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const launch = async (begin: () => Promise<RunView | null>) => {
    setPending(true);
    setError(null);
    const st = useOfficeStore.getState();
    if (!st.alertsOn) void enableAlerts().then(st.setAlertsOn, () => {});
    try {
      return { ok: true, run: await begin() };
    } catch (e) {
      setError(t('startFailed', { msg: e instanceof Error ? e.message : String(e) }));
      return { ok: false, run: null };
    } finally {
      setPending(false);
    }
  };
  const start = async (command: RunCommand, key: string, notes = '') => (await launch(() => startRun(command, key, notes))).ok;
  /** Plans a local task from a description; resolves to its new key, or null when it did not start. */
  const startTask = async (text: string) => (await launch(() => startTaskRun(text))).run?.ticketKey ?? null;
  return { start, startTask, error, setError, pending };
}

/** A button that asks "sure?" in a small popover before acting. */
export function ConfirmButton({
  children,
  question,
  onConfirm,
  className = 'btn',
  disabled,
  title,
}: {
  children: ReactNode;
  question: string;
  onConfirm: () => void;
  className?: string;
  disabled?: boolean;
  title?: string;
}) {
  const t = useT();
  const [asking, setAsking] = useState(false);
  return (
    <span className="confirm-wrap">
      <button type="button" className={className} disabled={disabled} title={title} onClick={() => setAsking(true)}>
        {children}
      </button>
      {asking && (
        <span className="confirm-pop" role="dialog">
          <span>{question}</span>
          <span className="confirm-actions">
            <button
              type="button"
              className="btn small ok"
              onClick={() => {
                setAsking(false);
                onConfirm();
              }}
            >
              {t('yesGo')}
            </button>
            <button type="button" className="btn small" onClick={() => setAsking(false)}>
              {t('cancel')}
            </button>
          </span>
        </span>
      )}
    </span>
  );
}

const LABEL: Record<Step, TextKey> = {
  approve: 'actApprove',
  approveRun: 'actApproveRun',
  implement: 'actImplement',
  ship: 'actShip',
  replan: 'actReplan',
  drop: 'actDrop',
};

/** The next steps of an open ticket as buttons. */
export function TicketActions({ ticket, workspace, compact = false }: { ticket: TicketInfo; workspace: string; compact?: boolean }) {
  const t = useT();
  const runner = useOfficeStore((s) => s.runner);
  const busy = useOfficeStore((s) => activeRun(s.runs) !== undefined);
  const setPlans = useOfficeStore((s) => s.setPlans);
  const { start, error, setError, pending } = useStartRun();
  const key = ticket.key;
  const task = isTask(key);
  const blocked = !runner.enabled || busy || pending;
  const why = !runner.enabled ? t('runsOff', { why: runner.problem ?? '' }) : undefined;

  const approve = async () => {
    try {
      const res = await approvePlan(workspace, key);
      if (res?.plans) setPlans(res.plans);
      return true;
    } catch (e) {
      setError(t('failed', { msg: e instanceof Error ? e.message : String(e) }));
      return false;
    }
  };

  const button = (step: Step) => {
    switch (step) {
      case 'approve':
        return (
          <button key={step} type="button" className="btn" disabled={pending} onClick={() => void approve()}>
            {t(LABEL[step])}
          </button>
        );
      case 'approveRun':
        return (
          <ConfirmButton
            key={step}
            className="btn ok"
            disabled={blocked}
            title={why}
            question={t(task ? 'confirmImplementTask' : 'confirmImplement')}
            onConfirm={() => void approve().then((ok) => ok && start('implement', key))}
          >
            {t(LABEL[step])}
          </ConfirmButton>
        );
      case 'implement':
      case 'ship':
        return (
          <ConfirmButton
            key={step}
            className={step === 'ship' || !implemented(ticket) ? 'btn ok' : 'btn'}
            disabled={blocked}
            title={why}
            question={t(step === 'ship' ? (task ? 'confirmShipTask' : 'confirmShip') : task ? 'confirmImplementTask' : 'confirmImplement')}
            onConfirm={() => void start(step, key)}
          >
            {t(LABEL[step])}
          </ConfirmButton>
        );
      case 'replan':
        return ticket.status ? (
          <ConfirmButton
            key={step}
            disabled={blocked}
            title={why}
            question={task ? t('confirmReplanTask', { key }) : t('confirmReplan')}
            onConfirm={() => void start('ticket', key)}
          >
            {t(LABEL[step])}
          </ConfirmButton>
        ) : (
          <button key={step} type="button" className="btn ok" disabled={blocked} title={why} onClick={() => void start('ticket', key)}>
            {t(LABEL[step])}
          </button>
        );
      case 'drop':
        return (
          <ConfirmButton
            key={step}
            className="btn ghost"
            disabled={blocked}
            title={why}
            question={t('confirmDrop', { key })}
            onConfirm={() => void start('drop', key)}
          >
            {t(LABEL[step])}
          </ConfirmButton>
        );
    }
  };

  return (
    <span className="ticket-actions">
      {nextSteps(ticket)
        .filter((s) => !compact || (s !== 'replan' && s !== 'drop') || nextSteps(ticket).length <= 2)
        .map(button)}
      {error && (
        <span className="bar-error" title={error}>
          {error}
          <button type="button" className="icon-btn" onClick={() => setError(null)} aria-label={t('close')}>
            <Icon name="close" size={13} />
          </button>
        </span>
      )}
    </span>
  );
}

function RunChip({ run }: { run: RunView }) {
  const t = useT();
  const now = useNow(1000);
  const clockOffsetMs = useOfficeStore((s) => s.clockOffsetMs);
  const waiting = useOfficeStore((s) => s.permissions.filter((p) => p.runId === run.id).length);
  const openDesk = useDesk((s) => s.open);
  return (
    <div className="run-chip">
      <span className="spinner" aria-hidden="true" />
      <button type="button" className="run-chip-main" onClick={() => openDesk(run.ticketKey, 'log', run.id)} title={t('runLog')}>
        <span>{t('runningCmd', { cmd: `/${run.command}` })}</span>
        <strong>{run.ticketKey}</strong>
        <span className="mono muted">{formatDuration(now + clockOffsetMs - Date.parse(run.startedAt))}</span>
      </button>
      {waiting > 0 && (
        <button type="button" className="run-wait" onClick={() => openDesk(run.ticketKey, 'log', run.id)}>
          <Icon name="attention" size={14} /> {t('waitingPerm', { n: waiting })}
        </button>
      )}
      <ConfirmButton className="btn small no" question={`${t('stop')} /${run.command} ${run.ticketKey}?`} onConfirm={() => void stopRun(run.id)}>
        {t('stop')}
      </ConfirmButton>
    </div>
  );
}

/** The ticket box: a Jira key runs /ticket KEY; any other text becomes a local task (TASK-<time>, no Jira). */
function NewTicket({ openKey }: { openKey?: string } = {}) {
  const t = useT();
  const runner = useOfficeStore((s) => s.runner);
  const busy = useOfficeStore((s) => activeRun(s.runs) !== undefined);
  const openDesk = useDesk((s) => s.open);
  const [text, setText] = useState('');
  const [long, setLong] = useState(false); // the box for a longer, multi-line description
  const { start, startTask, error, setError, pending } = useStartRun();
  const input = parseTicketInput(text);
  const multiline = text.includes('\n');

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    switch (input.kind) {
      case 'empty':
        return;
      case 'badKey':
        setError(t('badKey'));
        return;
      case 'short':
        setError(t('taskTooShort'));
        return;
      case 'key':
        if (await start('ticket', input.key)) {
          setText('');
          openDesk(input.key, 'log');
        }
        return;
      case 'task': {
        const key = await startTask(input.text);
        if (key) {
          setText('');
          setLong(false);
          openDesk(key, 'log');
        }
      }
    }
  };
  const edit = (value: string) => {
    setText(value);
    setError(null);
  };
  const disabled = !runner.enabled || busy || pending || !!openKey;
  const title = !runner.enabled ? t('runsOff', { why: runner.problem ?? '' }) : openKey ? t('oneAtATime', { key: openKey }) : t('makePlanHint');
  const free = input.kind === 'task' || input.kind === 'short';
  return (
    <form className={`new-ticket${free ? ' free' : ''}`} onSubmit={(e) => void submit(e)} title={title}>
      <Icon name={free ? 'edit' : 'jira'} size={16} />
      <input
        value={multiline ? text.split('\n')[0] + ' …' : text}
        readOnly={multiline}
        onClick={() => multiline && setLong(true)}
        onChange={(e) => edit(e.target.value)}
        placeholder={t('ticketPlaceholder')}
        disabled={disabled}
        spellCheck={false}
        aria-label={t('ticketPlaceholder')}
      />
      <button type="button" className="icon-btn" disabled={disabled} title={t('writeTask')} aria-label={t('writeTask')} onClick={() => setLong(!long)}>
        <Icon name="expand" size={14} />
      </button>
      <button type="submit" className="btn ok" disabled={disabled || input.kind === 'empty'}>
        {t(input.kind === 'task' ? 'makeTaskPlan' : 'makePlan')}
      </button>
      {long && (
        <>
          <span className="pop-back" onClick={() => setLong(false)} />
          <div className="task-pop" role="dialog" aria-label={t('taskBoxTitle')}>
            <strong>{t('taskBoxTitle')}</strong>
            <textarea
              autoFocus
              rows={6}
              value={text}
              onChange={(e) => edit(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void submit();
                if (e.key === 'Escape') setLong(false);
              }}
              placeholder={t('taskPlaceholder')}
              disabled={disabled}
            />
            <p className="muted tiny">{t('taskBoxHint')}</p>
            {error && <p className="error tiny">{error}</p>}
            <span className="task-pop-actions">
              <button type="button" className="btn small" onClick={() => setLong(false)}>
                {t('close')}
              </button>
              <button type="submit" className="btn small ok" disabled={disabled || input.kind === 'empty'}>
                {t(input.kind === 'key' ? 'makePlan' : 'makeTaskPlan')}
              </button>
            </span>
          </div>
        </>
      )}
      {error && !long && <span className="bar-error">{error}</span>}
    </form>
  );
}

function TicketList({ list }: { list: TicketInfo[] }) {
  const t = useT();
  const openDesk = useDesk((s) => s.open);
  const [show, setShow] = useState(false);
  return (
    <span className="ticket-list">
      <button type="button" className="top-btn" onClick={() => setShow(!show)} aria-expanded={show}>
        <Icon name="list" size={16} />
        <span>{t('tickets')}</span>
      </button>
      {show && (
        <>
          <span className="pop-back" onClick={() => setShow(false)} />
          <ul className="ticket-pop">
            {list.length === 0 && <li className="muted pad">{t('noTickets')}</li>}
            {list.map((tk) => (
              <li key={tk.key}>
                <button
                  type="button"
                  onClick={() => {
                    setShow(false);
                    openDesk(tk.key, defaultTab(tk));
                  }}
                >
                  <strong>{tk.key}</strong>
                  {tk.title && (
                    <span className="ticket-title" title={tk.title}>
                      {tk.title}
                    </span>
                  )}
                  <span className={`tag-status st-${tk.status ?? ''}`}>{tk.status ? planStatusText(t, tk.status) : t('statusNoPlan')}</span>
                  {tk.tokens > 0 && <span className="token-chip small">{formatTokens(tk.tokens)}</span>}
                  <span className="muted mono">{new Date(tk.updatedAt).toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </span>
  );
}

export function TicketBar() {
  const t = useT();
  const tickets = useTickets();
  const run = useOfficeStore((s) => activeRun(s.runs));
  const openDesk = useDesk((s) => s.open);
  const list = tickets.data?.tickets ?? [];
  const open = list.find((x) => x.open);

  let main: ReactNode;
  if (run) main = <RunChip run={run} />;
  else if (open)
    main = (
      <div className="open-ticket">
        <button
          type="button"
          className="ticket-key"
          onClick={() => openDesk(open.key, defaultTab(open))}
          title={open.title ? `${open.title}\n${t('openTheTicket')}` : t('openTheTicket')}
        >
          <Icon name={isTask(open.key) ? 'edit' : 'jira'} size={15} />
          <strong>{open.key}</strong>
          <span className={`tag-status st-${open.status ?? ''}`}>{open.status ? planStatusText(t, open.status) : t('statusNoPlan')}</span>
          {open.tokens > 0 && <span className="token-chip small">{t('tokensShort', { n: formatTokens(open.tokens) })}</span>}
        </button>
        <TicketActions ticket={open} workspace={tickets.data?.workspace ?? ''} compact />
      </div>
    );
  else main = <NewTicket />;

  return (
    <div className="ticketbar">
      {main}
      <TicketList list={list} />
    </div>
  );
}
