import type { ReactNode } from 'react';

export function StepIntro({ title, sub, help }: { title: string; sub?: string; help?: ReactNode }) {
  return (
    <div className="step-intro-head">
      <div className="row gap">
        <h2 className="step-title">{title}</h2>
        {help}
      </div>
      {sub && <p className="muted small" style={{ margin: '2px 0 0' }}>{sub}</p>}
    </div>
  );
}
