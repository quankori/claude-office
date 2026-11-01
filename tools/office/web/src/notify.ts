import { roleLabel } from './office/palette';
import type { AgentView } from './types';

// Browsers only allow sound and the notification permission prompt after a user gesture.
let audio: AudioContext | null = null;
const lastAlert = new Map<string, number>();
const ALERT_COOLDOWN_MS = 10_000;

export async function enableAlerts(): Promise<boolean> {
  audio ??= new AudioContext();
  await audio.resume();
  if (!('Notification' in window)) return true; // sound still works
  const permission =
    Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
  return permission === 'granted' || audio.state === 'running';
}

export function ding(): void {
  if (!audio || audio.state !== 'running') return;
  const t = audio.currentTime;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(880, t);
  osc.frequency.setValueAtTime(1320, t + 0.12);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.12, t + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
  osc.connect(gain).connect(audio.destination);
  osc.start(t);
  osc.stop(t + 0.4);
}

/** "Needs you" alert: sound + Notification API, at most once per 10s per agent. */
export function alertAttention(agent: AgentView, roomLabel: string): void {
  const now = Date.now();
  if ((lastAlert.get(agent.key) ?? 0) > now - ALERT_COOLDOWN_MS) return;
  lastAlert.set(agent.key, now);
  ding();
  if ('Notification' in window && Notification.permission === 'granted') {
    const what = [agent.tool, agent.target].filter(Boolean).join(' · ');
    new Notification('Needs you', {
      body: `${roleLabel(agent.role)} (${roomLabel})${what ? `: ${what}` : ''}`,
      tag: agent.key,
    });
  }
}
