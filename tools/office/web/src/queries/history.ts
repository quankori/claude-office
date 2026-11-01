import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { fetchHistory, fetchSessions, type HistoryFilter } from '../api/client';
import { useOfficeStore } from '../store/office';

export const historyKeys = {
  all: ['history'] as const,
  list: (filter: HistoryFilter) => [...historyKeys.all, filter] as const,
};

export const sessionKeys = {
  all: ['sessions'] as const,
};

const PAGE_SIZE = 50;

export function useHistory(filter: HistoryFilter, enabled = true) {
  return useInfiniteQuery({
    queryKey: historyKeys.list(filter),
    queryFn: ({ pageParam, signal }) => fetchHistory({ ...filter, before: pageParam, limit: PAGE_SIZE }, signal),
    initialPageParam: 0,
    getNextPageParam: (last) => (last.nextBefore > 0 ? last.nextBefore : undefined),
    enabled,
  });
}

export function useSessionsHistory() {
  return useQuery({ queryKey: sessionKeys.all, queryFn: ({ signal }) => fetchSessions(signal) });
}

/** New events → refresh history at most once per second (throttled, so a steady stream does not starve it). */
export function useHistoryLiveRefresh(): void {
  const queryClient = useQueryClient();
  const seq = useOfficeStore((s) => s.seq);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    if (seq === 0 || timer.current !== undefined) return;
    timer.current = setTimeout(() => {
      timer.current = undefined;
      void queryClient.invalidateQueries({ queryKey: historyKeys.all });
      void queryClient.invalidateQueries({ queryKey: sessionKeys.all });
    }, 1000);
  }, [seq, queryClient]);
  useEffect(() => () => clearTimeout(timer.current), []);
}
