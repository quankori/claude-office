import type { AgentState, AgentView } from '../types';
import { COFFEE_SPOTS, HOT_SEATS, JIRA_SPOTS, LEAD_SEAT, ROLE_SEATS, SERVER_SPOTS, type Tile } from './layout';

export type Place = 'seat' | 'jira' | 'server' | 'coffee';
export type Pose = 'type' | 'terminal' | 'read' | 'think' | 'raise' | 'idle' | 'board' | 'rack' | 'mug';
export type Screen = 'off' | 'dim' | 'code' | 'terminal' | 'doc';

export interface Behavior {
  place: Place;
  pose: Pose;
  screen: Screen;
}

/** State → place + animation + monitor content. */
const BEHAVIORS: Record<AgentState, Behavior> = {
  arriving: { place: 'seat', pose: 'think', screen: 'off' },
  idle: { place: 'seat', pose: 'idle', screen: 'dim' },
  thinking: { place: 'seat', pose: 'think', screen: 'dim' },
  reading: { place: 'seat', pose: 'read', screen: 'doc' },
  typing: { place: 'seat', pose: 'type', screen: 'code' },
  working: { place: 'seat', pose: 'type', screen: 'code' },
  terminal: { place: 'seat', pose: 'terminal', screen: 'terminal' },
  delegating: { place: 'seat', pose: 'raise', screen: 'dim' },
  waiting: { place: 'seat', pose: 'idle', screen: 'dim' },
  jira: { place: 'jira', pose: 'board', screen: 'off' },
  db: { place: 'server', pose: 'rack', screen: 'off' },
  break: { place: 'coffee', pose: 'mug', screen: 'off' },
  ended: { place: 'seat', pose: 'idle', screen: 'off' },
};

export function behaviorFor(state: AgentState): Behavior {
  return BEHAVIORS[state] ?? BEHAVIORS.idle;
}

export interface Placement {
  seat: Tile; // the agent's chair
  goal: Tile; // the tile the agent should stand/sit on right now
  behavior: Behavior;
}

const firstSeen = (a: AgentView) => Date.parse(a.firstSeen);

function stable(agents: AgentView[]): AgentView[] {
  return [...agents].sort((a, b) => firstSeen(a) - firstSeen(b) || a.key.localeCompare(b.key));
}

/**
 * Assigns seats in a room: the Lead has its own desk; the first (working) agent of each role sits at
 * that role's desk; duplicate roles and other roles (Explore, general-purpose...) go to the hot desk.
 * Agents on a break do not hold their role desk, so a new agent of the same role can sit there.
 */
export function assignSeats(agents: AgentView[]): Map<string, Tile> {
  const ordered = stable(agents).sort((a, b) => Number(a.state === 'break') - Number(b.state === 'break'));
  const seats = new Map<string, Tile>();
  const takenRoles = new Set<string>();
  let hot = 0;
  for (const a of ordered) {
    if (a.role === 'lead') {
      seats.set(a.key, LEAD_SEAT);
      continue;
    }
    const own = ROLE_SEATS[a.role];
    if (own && !takenRoles.has(a.role)) {
      takenRoles.add(a.role);
      seats.set(a.key, own);
      continue;
    }
    seats.set(a.key, HOT_SEATS[hot % HOT_SEATS.length]);
    hot++;
  }
  return seats;
}

const SPOTS: Record<Exclude<Place, 'seat'>, Tile[]> = {
  jira: JIRA_SPOTS,
  server: SERVER_SPOTS,
  coffee: COFFEE_SPOTS,
};

/** Current placement of every agent in a room. */
export function placeAgents(agents: AgentView[]): Map<string, Placement> {
  const seats = assignSeats(agents);
  const counters: Record<Exclude<Place, 'seat'>, number> = { jira: 0, server: 0, coffee: 0 };
  const out = new Map<string, Placement>();
  for (const a of stable(agents)) {
    const behavior = behaviorFor(a.state);
    const seat = seats.get(a.key) ?? LEAD_SEAT;
    let goal = seat;
    if (behavior.place !== 'seat') {
      const spots = SPOTS[behavior.place];
      goal = spots[counters[behavior.place] % spots.length];
      counters[behavior.place]++;
    }
    out.set(a.key, { seat, goal, behavior });
  }
  return out;
}
