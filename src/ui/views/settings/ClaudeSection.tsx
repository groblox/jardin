// Whether Auto-fill can ask Claude.
import { useEffect, useState } from 'react';
import { useGarden } from '../../state/garden.tsx';
import { api, type ClaudeStatusInfo } from '../../api.ts';
import { StatusCard } from '../../components/StatusCard.tsx';
import { Status } from '../../components/Field.tsx';
import { claudeCardStatus } from '../../settingsStatus.ts';

/** Whether Auto-fill can ask Claude: the `claude` program on the server's computer, signed in with the gardener's own account. */
export function ClaudeSection() {
  const { server } = useGarden();
  const [status, setStatus] = useState<ClaudeStatusInfo | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const check = (refresh: boolean) => {
    setBusy(true);
    setErr(null);
    api.claudeStatus(refresh).then(setStatus, (e) => setErr(e?.message ?? 'Couldn’t check')).finally(() => setBusy(false));
  };
  useEffect(() => {
    if (server) check(false);
  }, [server]);

  return (
    <StatusCard id="set-claude" title="Claude" status={claudeCardStatus(server, status, err)}>
      <p className="muted small">
        In Beds <b>Auto-fill</b>, Claude can suggest crop quantities and companion picks using your local <b>Claude Code</b> sign-in. Only garden facts (bed sizes, sun, frost dates, crop names) are sent. Without Claude, Auto-fill uses built-in amounts.
      </p>
      {!server ? (
        <Status tone="info">Claude is reached through the Jardin server; this page is running without it.</Status>
      ) : err ? (
        <Status tone="critical">{err}</Status>
      ) : !status ? (
        <p className="muted small">Checking…</p>
      ) : status.available ? (
        <p><Status tone="good">{status.message}</Status> <span className="muted small">Model: {status.model}</span></p>
      ) : (
        <>
          <p><Status tone="warning">{status.message}</Status></p>
          {status.reason === 'not-installed' && <p className="small">Install Claude Code on that computer, run <code>claude</code> once, and sign in with your Claude account.</p>}
          {status.reason === 'not-signed-in' && <p className="small">In a terminal on that computer, run <code>claude</code> and sign in with your Claude account (the <code>/login</code> command).</p>}
        </>
      )}
      {server && <button className="small" onClick={() => check(true)} disabled={busy}>{busy ? 'Checking…' : 'Check again'}</button>}
      <details className="sub-details">
        <summary className="small">Details</summary>
        <ul className="small">
          <li>Each plan is one short request (about 10–20 seconds) and counts toward your Claude plan’s usage like any other message.</li>
          <li>Claude runs with no tools and none of your own Claude Code settings, so it can only answer the question it is asked. Its answer is checked before use: only crops in Jardin’s catalogue, with sane amounts.</li>
          <li>An <code>ANTHROPIC_API_KEY</code> in the server’s environment is ignored, so planning always uses your subscription. Set <code>JARDIN_CLAUDE_USE_API_KEY=1</code> to allow it (billed per use).</li>
          <li><code>JARDIN_CLAUDE_MODEL</code> chooses the model (default <code>sonnet</code>); <code>JARDIN_CLAUDE_BIN</code> points at the program if it isn’t on the server’s PATH.</li>
          <li>The Home Assistant add-on and the Docker image don’t include Claude Code yet, so there Auto-fill uses the built-in amounts.</li>
        </ul>
      </details>
    </StatusCard>
  );
}
