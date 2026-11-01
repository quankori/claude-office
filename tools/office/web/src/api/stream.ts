import type { HelloMsg, PermissionsMsg, PlansMsg, PurgeMsg, RunLogMsg, RunMsg, RunsMsg, StreamEventMsg } from '../types';

export interface StreamHandlers {
  onOpen: () => void;
  onDown: () => void;
  onHello: (msg: HelloMsg) => void;
  onEvent: (msg: StreamEventMsg) => void;
  onPurge: (msg: PurgeMsg) => void;
  onPermissions: (msg: PermissionsMsg) => void;
  onPlans: (msg: PlansMsg) => void;
  onRun: (msg: RunMsg) => void;
  onRuns: (msg: RunsMsg) => void;
  onRunLog: (msg: RunLogMsg) => void;
}

const WATCHDOG_MS = 45_000; // the server pings every 15s; 45s of silence means the connection is gone
const MAX_RETRY_MS = 10_000;

/**
 * Connects to SSE /stream and reconnects with backoff (1s → 10s).
 * EventSource retries on its own after network drops; when the proxy returns an error (backend down)
 * it closes for good, so we reopen it ourselves.
 */
export function connectStream(h: StreamHandlers): { close: () => void } {
  let es: EventSource | null = null;
  let closed = false;
  let retryMs = 1_000;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  let reconnect: ReturnType<typeof setTimeout> | undefined;

  const arm = () => {
    clearTimeout(watchdog);
    watchdog = setTimeout(restart, WATCHDOG_MS);
  };

  const parse = <T,>(e: Event): T | null => {
    try {
      return JSON.parse((e as MessageEvent<string>).data) as T;
    } catch {
      return null;
    }
  };

  function schedule() {
    if (closed) return;
    h.onDown();
    clearTimeout(reconnect);
    reconnect = setTimeout(open, retryMs);
    retryMs = Math.min(retryMs * 2, MAX_RETRY_MS);
  }

  function restart() {
    es?.close();
    es = null;
    schedule();
  }

  function open() {
    if (closed) return;
    const source = new EventSource('/stream');
    es = source;
    source.onopen = () => {
      retryMs = 1_000;
      arm();
      h.onOpen();
    };
    source.onerror = () => {
      clearTimeout(watchdog);
      if (source.readyState === EventSource.CLOSED) {
        schedule();
      } else {
        h.onDown(); // the browser is retrying on its own
      }
    };
    source.addEventListener('hello', (e) => {
      arm();
      const msg = parse<HelloMsg>(e);
      if (msg) h.onHello(msg);
    });
    source.addEventListener('ping', arm);
    source.addEventListener('event', (e) => {
      arm();
      const msg = parse<StreamEventMsg>(e);
      if (msg) h.onEvent(msg);
    });
    source.addEventListener('purge', (e) => {
      arm();
      const msg = parse<PurgeMsg>(e);
      if (msg) h.onPurge(msg);
    });
    source.addEventListener('permissions', (e) => {
      arm();
      const msg = parse<PermissionsMsg>(e);
      if (msg) h.onPermissions(msg);
    });
    source.addEventListener('plans', (e) => {
      arm();
      const msg = parse<PlansMsg>(e);
      if (msg) h.onPlans(msg);
    });
    source.addEventListener('run', (e) => {
      arm();
      const msg = parse<RunMsg>(e);
      if (msg) h.onRun(msg);
    });
    source.addEventListener('runs', (e) => {
      arm();
      const msg = parse<RunsMsg>(e);
      if (msg) h.onRuns(msg);
    });
    source.addEventListener('runlog', (e) => {
      arm();
      const msg = parse<RunLogMsg>(e);
      if (msg) h.onRunLog(msg);
    });
  }

  open();
  return {
    close() {
      closed = true;
      clearTimeout(watchdog);
      clearTimeout(reconnect);
      es?.close();
    },
  };
}
