import { describe, expect, it } from 'vitest';
import type { AgentState, AgentView } from '../types';
import { HOT_SEATS, JIRA_SPOTS, LEAD_SEAT, ROLE_SEATS, SERVER_SPOTS } from './layout';
import { assignSeats, behaviorFor, placeAgents } from './mapping';

let n = 0;
function agent(role: string, state: AgentState = 'thinking', key = `s1:${role}-${n++}`): AgentView {
  const t = new Date(Date.UTC(2026, 9, 31, 12, 0, n)).toISOString();
  return { key, sessionId: 's1', role, state, attention: false, firstSeen: t, stateSince: t, lastSeen: t, stale: false };
}

describe('behaviorFor: state → animation', () => {
  it.each([
    ['reading', 'seat', 'read', 'doc'],
    ['typing', 'seat', 'type', 'code'],
    ['terminal', 'seat', 'terminal', 'terminal'],
    ['jira', 'jira', 'board', 'off'],
    ['db', 'server', 'rack', 'off'],
    ['break', 'coffee', 'mug', 'off'],
    ['delegating', 'seat', 'raise', 'dim'],
    ['arriving', 'seat', 'think', 'off'],
  ] as const)('%s → %s/%s/%s', (state, place, pose, screen) => {
    expect(behaviorFor(state)).toEqual({ place, pose, screen });
  });
});

describe('assignSeats', () => {
  it('gives the Lead its own desk and each role its desk', () => {
    const lead = agent('lead');
    const be = agent('backend-go');
    const db = agent('db-reader');
    const seats = assignSeats([db, lead, be]);
    expect(seats.get(lead.key)).toEqual(LEAD_SEAT);
    expect(seats.get(be.key)).toEqual(ROLE_SEATS['backend-go']);
    expect(seats.get(db.key)).toEqual(ROLE_SEATS['db-reader']);
  });

  it('sends duplicate and unknown roles to the hot desk', () => {
    const be1 = agent('backend-go');
    const be2 = agent('backend-go');
    const explore = agent('Explore');
    const seats = assignSeats([be1, be2, explore]);
    expect(seats.get(be1.key)).toEqual(ROLE_SEATS['backend-go']);
    expect(seats.get(be2.key)).toEqual(HOT_SEATS[0]);
    expect(seats.get(explore.key)).toEqual(HOT_SEATS[1]);
  });

  it('frees the role desk for a new agent once the old one is on a coffee break', () => {
    const done = agent('compat-reviewer', 'break');
    const fresh = agent('compat-reviewer', 'reading');
    const seats = assignSeats([done, fresh]);
    expect(seats.get(fresh.key)).toEqual(ROLE_SEATS['compat-reviewer']);
  });
});

describe('placeAgents', () => {
  it('sends agents to the Jira board / server rack by state', () => {
    const lead = agent('lead', 'jira');
    const db = agent('db-reader', 'db');
    const analyst = agent('ticket-analyst', 'jira');
    const p = placeAgents([lead, db, analyst]);
    expect(p.get(lead.key)?.goal).toEqual(JIRA_SPOTS[0]);
    expect(p.get(analyst.key)?.goal).toEqual(JIRA_SPOTS[1]);
    expect(p.get(db.key)?.goal).toEqual(SERVER_SPOTS[0]);
    expect(p.get(db.key)?.seat).toEqual(ROLE_SEATS['db-reader']);
  });
});
