import { roleLabel } from './office/palette';
import type { AgentView, PermissionView } from './types';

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

function tone(freq: number, start: number, length: number, type: OscillatorType, volume: number): void {
  if (!audio) return;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  osc.connect(gain).connect(audio.destination);
  osc.start(start);
  osc.stop(start + length + 0.05);
}

/** "Done": a rising four-note fanfare. */
export function fanfare(): void {
  if (!audio || audio.state !== 'running') return;
  const t = audio.currentTime;
  [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, t + i * 0.14, i === 4 ? 0.7 : 0.22, 'triangle', 0.16));
}

/** "Fire": a two-tone siren, about two seconds. */
export function alarm(): void {
  if (!audio || audio.state !== 'running') return;
  const t = audio.currentTime;
  for (let i = 0; i < 8; i++) tone(i % 2 ? 660 : 880, t + i * 0.24, 0.22, 'sawtooth', 0.07);
}

/** Browser notification, when the user allowed them. */
export function notify(title: string, body: string, tag: string): void {
  if ('Notification' in window && Notification.permission === 'granted') {
    new Notification(title, { body, tag });
  }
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

/** A permission prompt appeared (from a run in the dashboard or the relay hook): same cooldown as the cow alert. */
export function alertPermission(p: PermissionView, roomLabel: string): void {
  const now = Date.now();
  if ((lastAlert.get(p.agentKey) ?? 0) > now - ALERT_COOLDOWN_MS) return;
  lastAlert.set(p.agentKey, now);
  ding();
  notify('Needs you', `${roomLabel}: ${[p.tool, p.target].filter(Boolean).join(' · ')}`, p.agentKey);
}
