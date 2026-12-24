// Settings, one card per subject.
import { LocationSection } from './LocationSection.tsx';
import { HaSection } from './HaSection.tsx';
import { NotifySection } from './NotifySection.tsx';
import { ClaudeSection } from './ClaudeSection.tsx';
import { DataSection } from './DataSection.tsx';
import { useState } from 'react';
import { useGarden } from '../../state/garden.tsx';
import { SensorsSection, SoilProbesSection } from '../../sensors.tsx';
import { HelpTip, PageHeader } from '../../components/Page.tsx';
import { APP_VERSION } from '../../../core/shared/serverFeatures.ts';
import { loadTheme, saveTheme, type ThemeChoice } from '../../prefs.ts';

export function SettingsView() {
  const { server } = useGarden();
  return (
    <div className="view settings-view">
      <PageHeader title="Settings" />
      <div className="settings-list">
        <DisplaySection />
        <LocationSection />
        <HaSection />
        <SensorsSection />
        <SoilProbesSection />
        <NotifySection />
        <ClaudeSection />
        <DataSection />
      </div>
      <p className="muted small tabular app-version">Jardin v{APP_VERSION} · {server ? 'Connected to Jardin server' : 'Browser-only mode'}</p>
    </div>
  );
}

/** Light, dark or the device's setting — per browser, inline 1-row control. */
function DisplaySection() {
  const [theme, setTheme] = useState<ThemeChoice>(loadTheme);
  const choose = (t: ThemeChoice) => {
    setTheme(t);
    saveTheme(t);
  };
  const OPTS: [ThemeChoice, string][] = [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']];
  return (
    <div id="set-display" className="settings-inline-row">
      <div className="row gap">
        <span className="sc-title">Appearance</span>
        <HelpTip label="About appearance">
          <p>Light is easiest to read outdoors in bright sun. Saved for this browser only.</p>
        </HelpTip>
      </div>
      <div className="segmented small" role="radiogroup" aria-label="Colour theme">
        {OPTS.map(([v, label]) => (
          <button key={v} role="radio" aria-checked={theme === v} className={theme === v ? 'active' : ''} onClick={() => choose(v)}>{label}</button>
        ))}
      </div>
    </div>
  );
}
