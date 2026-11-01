import { Application, extend } from '@pixi/react';
import { Container, Sprite, Text } from 'pixi.js';
import { useMemo } from 'react';
import { useOfficeStore, useRoomAgents } from '../store/office';
import { Character } from './Character';
import { ApprovalDocs, CoffeeSteam, DeskLabels, Furniture, Workstations } from './Furniture';
import { COLS, ROWS, TILE } from './layout';
import { placeAgents } from './mapping';
import { backgroundTexture } from './sprites';

extend({ Container, Sprite, Text });

const SCALE = 2;

export function OfficeScene() {
  const sessionId = useOfficeStore((s) => s.selectedSessionId);
  const session = useOfficeStore((s) => (s.selectedSessionId ? s.sessions[s.selectedSessionId] : undefined));
  const plans = useOfficeStore((s) => s.plans);
  const selectedAgentKey = useOfficeStore((s) => s.selectedAgentKey);
  const selectAgent = useOfficeStore((s) => s.selectAgent);
  const agents = useRoomAgents(sessionId);

  const placements = useMemo(() => placeAgents(agents), [agents]);
  const waitingPlans = useMemo(
    () =>
      session
        ? plans.filter(
            (p) =>
              p.status === 'WAITING_APPROVAL' &&
              (p.cwd && session.cwd ? p.cwd === session.cwd : p.project === session.project),
          )
        : [],
    [plans, session],
  );
  const racksBusy = agents.some((a) => a.state === 'db');
  const coffeeBusy = agents.some((a) => a.state === 'break');

  return (
    <div className="office-canvas">
      <Application
        width={COLS * TILE * SCALE}
        height={ROWS * TILE * SCALE}
        background={0x1b1826}
        antialias={false}
        roundPixels
      >
        <pixiContainer scale={SCALE}>
          <pixiSprite texture={backgroundTexture()} />
          <DeskLabels />
          <pixiContainer sortableChildren>
            <Furniture busyRacks={racksBusy} />
            <Workstations agents={agents} placements={placements} />
            <ApprovalDocs plans={waitingPlans} />
            <CoffeeSteam active={coffeeBusy} />
            {agents.map((a) => {
              const placement = placements.get(a.key);
              return placement ? (
                <Character
                  key={a.key}
                  agent={a}
                  placement={placement}
                  selected={a.key === selectedAgentKey}
                  onSelect={selectAgent}
                  ticketKey={a.role === 'lead' ? session?.ticketKey : undefined}
                />
              ) : null;
            })}
          </pixiContainer>
        </pixiContainer>
      </Application>
      {!sessionId && (
        <div className="office-empty">
          The office is empty. Start Claude Code in the workspace folder or run{' '}
          <code>tools/office/scripts/replay.sh</code> for a demo.
        </div>
      )}
    </div>
  );
}
