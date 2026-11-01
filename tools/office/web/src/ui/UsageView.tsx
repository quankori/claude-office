// Tokens a ticket used: totals (fresh input, output, cache write, cache read) and a table per agent and model, so
// the user can see where a ticket's tokens went (the Lead, the analyst, the reviewer...).
import { useQuery } from '@tanstack/react-query';
import { fetchTicketUsage } from '../api/client';
import { useLang, useT } from '../i18n';
import { roleLabel } from '../office/palette';
import { ticketKeys } from '../queries/tickets';
import type { TokenCounts } from '../types';
import { formatTokens } from './format';

const total = (t: TokenCounts) => t.input + t.output + t.cacheWrite + t.cacheRead;

export function UsageView({ ticketKey }: { ticketKey: string }) {
  const t = useT();
  const lang = useLang();
  const q = useQuery({ queryKey: ticketKeys.usage(ticketKey), queryFn: ({ signal }) => fetchTicketUsage(ticketKey, signal), staleTime: 0 });
  if (q.isPending) return <p className="muted pad">{t('loading')}</p>;
  if (q.isError) return <p className="error pad">{t('failed', { msg: q.error.message })}</p>;
  const { usage, runCostUsd } = q.data;
  const parts = usage.parts ?? [];
  if (usage.total === 0) return <p className="muted pad">{t('tokNone')}</p>;

  const cards: { label: string; value: number; hint?: string }[] = [
    { label: t('tokTotal'), value: usage.total, hint: t('tokSessions', { n: usage.sessions }) },
    { label: t('tokOutput'), value: usage.tokens.output },
    { label: t('tokInput'), value: usage.tokens.input },
    { label: t('tokCacheWrite'), value: usage.tokens.cacheWrite },
    { label: t('tokCacheRead'), value: usage.tokens.cacheRead },
    { label: t('tokCalls'), value: usage.tokens.calls },
  ];
  return (
    <div className="usage">
      <h3 className="doc-title">{t('tokensTitle')}</h3>
      <div className="usage-cards">
        {cards.map((c) => (
          <div key={c.label} className="usage-card">
            <b className="mono" title={c.value.toLocaleString()}>
              {formatTokens(c.value)}
            </b>
            <span>{c.label}</span>
            {c.hint && <small className="muted">{c.hint}</small>}
          </div>
        ))}
      </div>
      <div className="md-table">
        <table>
          <thead>
            <tr>
              <th>{t('tokAgent')}</th>
              <th>{t('tokModel')}</th>
              <th style={{ textAlign: 'right' }}>{t('tokTotal')}</th>
              <th style={{ textAlign: 'right' }}>{t('tokOutput')}</th>
              <th style={{ textAlign: 'right' }}>{t('tokCacheRead')}</th>
              <th style={{ textAlign: 'right' }}>{t('tokCalls')}</th>
              <th>{t('tokShare')}</th>
            </tr>
          </thead>
          <tbody>
            {parts.map((p) => {
              const n = total(p.tokens);
              const share = usage.total ? n / usage.total : 0;
              return (
                <tr key={`${p.agent}|${p.model}`}>
                  <td>
                    <strong>{roleLabel(p.agent, lang)}</strong>
                  </td>
                  <td className="mono">{p.model.replace(/^claude-/, '')}</td>
                  <td className="mono" style={{ textAlign: 'right' }}>
                    {formatTokens(n)}
                  </td>
                  <td className="mono" style={{ textAlign: 'right' }}>
                    {formatTokens(p.tokens.output)}
                  </td>
                  <td className="mono" style={{ textAlign: 'right' }}>
                    {formatTokens(p.tokens.cacheRead)}
                  </td>
                  <td className="mono" style={{ textAlign: 'right' }}>
                    {p.tokens.calls}
                  </td>
                  <td>
                    <span className="share-bar">
                      <span style={{ width: `${Math.max(2, Math.round(share * 100))}%` }} />
                    </span>
                    <span className="mono muted"> {Math.round(share * 100)}%</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {runCostUsd > 0 && <p className="muted tiny">{t('tokRunCost', { usd: runCostUsd.toFixed(2) })}</p>}
      <p className="muted tiny">{t('tokNote', { key: ticketKey })}</p>
    </div>
  );
}
