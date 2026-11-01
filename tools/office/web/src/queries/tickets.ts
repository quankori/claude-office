import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { fetchTickets } from '../api/client';
import { useOfficeStore } from '../store/office';

export const ticketKeys = {
  list: ['tickets'] as const,
  doc: (key: string, name: string) => ['ticket-doc', key, name] as const,
  diff: (key: string) => ['ticket-diff', key] as const,
  usage: (key: string) => ['ticket-usage', key] as const,
};

export function useTickets() {
  return useQuery({ queryKey: ticketKeys.list, queryFn: ({ signal }) => fetchTickets(signal), refetchInterval: 15_000 });
}

/** A run changed state or a plan's status changed → the ticket files changed: refetch them. */
export function useTicketsLiveRefresh(): void {
  const queryClient = useQueryClient();
  const runsKey = useOfficeStore((s) => s.runs.map((r) => `${r.id}:${r.status}:${r.turns}`).join('|'));
  const plansKey = useOfficeStore((s) => s.plans.map((p) => `${p.ticketKey}:${p.status}`).join('|'));
  useEffect(() => {
    void queryClient.invalidateQueries({ queryKey: ticketKeys.list });
    void queryClient.invalidateQueries({ queryKey: ['ticket-doc'] });
    void queryClient.invalidateQueries({ queryKey: ['ticket-diff'] });
    void queryClient.invalidateQueries({ queryKey: ['ticket-usage'] });
  }, [runsKey, plansKey, queryClient]);
}
