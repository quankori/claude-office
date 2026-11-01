import { useEffect } from 'react';
import { fetchState } from '../api/client';
import { connectStream } from '../api/stream';
import { alertAttention } from '../notify';
import type { StreamEventMsg } from '../types';
import { useOfficeStore } from './office';

/**
 * Realtime sync: on every SSE (re)connect → GET /state → apply only deltas with a seq above the snapshot.
 * A backend restart (new bootId) takes the same path, so the UI always matches the server state.
 */
export function useLiveSync(): void {
  useEffect(() => {
    const store = useOfficeStore.getState;
    let alive = true;
    let syncing = true;
    let pending: StreamEventMsg[] = [];

    const apply = (msg: StreamEventMsg) => {
      const st = store();
      const before = st.agents[msg.agent.key];
      if (st.alertsOn && msg.agent.attention && !before?.attention) {
        const room = msg.session.ticketKey ?? msg.session.project;
        alertAttention(msg.agent, room);
      }
      st.applyEvent(msg);
    };

    const resync = async () => {
      syncing = true;
      pending = [];
      try {
        const snap = await fetchState();
        if (!alive) return;
        store().applySnapshot(snap);
        for (const msg of pending) {
          if (msg.bootId === snap.bootId && msg.seq > snap.seq) apply(msg);
        }
        pending = [];
        syncing = false;
        store().setConnection('live');
      } catch {
        if (alive) store().setConnection('offline'); // the stream reconnects and calls resync again
      }
    };

    const conn = connectStream({
      onOpen: () => {
        store().setConnection('connecting');
        void resync();
      },
      onDown: () => store().setConnection('offline'),
      onHello: (hello) => {
        const { bootId } = store();
        if (!syncing && bootId !== null && hello.bootId !== bootId) void resync();
      },
      onEvent: (msg) => {
        if (syncing) {
          pending.push(msg);
          return;
        }
        if (msg.bootId !== store().bootId) {
          void resync();
          return;
        }
        apply(msg);
      },
      onPurge: (msg) => {
        if (!syncing) store().applyPurge(msg);
      },
      onPermissions: (msg) => store().setPermissions(msg.permissions ?? []),
      onPlans: (msg) => store().setPlans(msg.plans ?? []),
      onRun: (msg) => store().upsertRun(msg.run),
      onRuns: (msg) => store().setRuns(msg.runs ?? []),
      onRunLog: (msg) => store().appendRunLog(msg.runId, msg.lines ?? []),
    });

    return () => {
      alive = false;
      conn.close();
    };
  }, []);
}
