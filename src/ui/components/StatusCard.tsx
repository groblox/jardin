import { useState, type ReactNode } from 'react';
import type { CardStatus } from '../settingsStatus.ts';
import { Status } from './Field.tsx';

/**
 * A card that folds to its title and a one-line status ("Home Assistant · connected · HA 2026.11").
 * It opens by itself only while it needs attention (or isn't set up); once you open or close it, your
 * choice holds for the visit.
 */
export function StatusCard({ id, title, status, children }: { id: string; title: string; status: CardStatus; children: ReactNode }) {
  const [chosen, setChosen] = useState<boolean | null>(null);
  const open = chosen ?? status.attention === true;
  const quiet = status.tone === 'good' || status.tone === 'info';
  return (
    <details
      id={id}
      className="status-card"
      open={open}
      onToggle={(e) => {
        const now = e.currentTarget.open;
        if (now !== open) setChosen(now);
      }}
    >
      <summary>
        <span className="sc-title">{title}</span>
        {quiet ? (
          <span className="sc-summary muted small">{status.text}</span>
        ) : (
          <Status tone={status.tone}>{status.text}</Status>
        )}
      </summary>
      <div className="sc-body">{children}</div>
    </details>
  );
}
