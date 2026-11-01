import { downloadScreenshot, useView } from '../farm/view';
import { useT } from '../i18n';
import { useOfficeStore } from '../store/office';
import { Icon, type IconName } from './icons';

function Btn({ icon, label, onClick, on, disabled }: { icon: IconName; label: string; onClick: () => void; on?: boolean; disabled?: boolean }) {
  return (
    <button type="button" className={`tool ${on ? 'on' : ''}`} onClick={onClick} title={label} aria-label={label} disabled={disabled}>
      <Icon name={icon} size={18} />
    </button>
  );
}

export function Toolbar() {
  const t = useT();
  const ask = useView((s) => s.ask);
  const zoom = useView((s) => s.zoomPct);
  const labels = useView((s) => s.labels);
  const toggleLabels = useView((s) => s.toggleLabels);
  const night = useView((s) => s.night);
  const setNight = useView((s) => s.setNight);
  const allBarns = useView((s) => s.allBarns);
  const setAllBarns = useView((s) => s.setAllBarns);
  const selected = useOfficeStore((s) => s.selectedSessionId);

  const fullscreen = () => {
    const stage = document.querySelector('.stage');
    if (document.fullscreenElement) void document.exitFullscreen();
    else void stage?.requestFullscreen();
  };

  return (
    <div className="toolbar" role="toolbar">
      <Btn icon="home" label={t('toolWholeFarm')} onClick={() => ask({ kind: 'fit' })} />
      <Btn
        icon="focus"
        label={t('toolFocus')}
        onClick={() => selected && ask({ kind: 'focus', sessionId: selected })}
        disabled={!selected}
      />
      <Btn icon="tag" label={t('toolLabels')} onClick={toggleLabels} on={labels} />
      <button type="button" className="tool wide-plain" onClick={() => setAllBarns(!allBarns)} title={t('toolOneBarnHint')}>
        <Icon name="home" size={16} />
        {allBarns ? t('toolAllBarns') : t('toolOneBarn')}
      </button>
      <span className="sep" />
      <Btn icon="minus" label={t('toolZoomOut')} onClick={() => useView.getState().zoomBy?.(1 / 1.3)} />
      <span className="zoom mono">{zoom}%</span>
      <Btn icon="plus" label={t('toolZoomIn')} onClick={() => useView.getState().zoomBy?.(1.3)} />
      <span className="sep" />
      <Btn icon="expand" label={t('toolFullscreen')} onClick={fullscreen} />
      <Btn icon="camera" label={t('toolScreenshot')} onClick={downloadScreenshot} />
      <span className="sep" />
      <button type="button" className="tool wide" onClick={() => setNight(!night)}>
        <Icon name={night ? 'moon' : 'sun'} size={18} />
        {night ? t('night') : t('day')}
      </button>
    </div>
  );
}
