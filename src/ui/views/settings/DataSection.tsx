// Backups: download, restore, start over.
import { useEffect, useRef, useState } from 'react';
import { useGarden } from '../../state/garden.tsx';
import { api, type BackupInfo } from '../../api.ts';
import { StatusCard } from '../../components/StatusCard.tsx';
import { gardenProblem } from '../../../core/gardenfile/problems.ts';
import { migrateGarden } from '../../../core/gardenfile/migrate.ts';
import { sampleGarden } from '../../../core/gardenfile/sample.ts';
import { Status } from '../../components/Field.tsx';
import { MAX_BACKUP_FILE_BYTES, buildFullBackup, exportableGarden, keepNotify, parseBackup, uploadPhotos } from '../../../core/gardenfile/fullbackup.ts';

const photoCount = (n: number) => `${n} sky photo${n === 1 ? '' : 's'}`;

export function DataSection() {
  const { garden, update, server } = useGarden();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: 'good' | 'warning' | 'critical'; text: string } | null>(null);
  const [backups, setBackups] = useState<BackupInfo[] | null>(null);
  const [backupErr, setBackupErr] = useState<string | null>(null);

  const loadBackups = () => {
    if (!server) return;
    api.backups().then((l) => { setBackups(l); setBackupErr(null); }, (e) => setBackupErr(e.message));
  };
  useEffect(() => {
    if (server) loadBackups();
  }, [server]); // eslint-disable-line react-hooks/exhaustive-deps

  const download = (parts: string[], suffix: string) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(parts, { type: 'application/json' }));
    a.download = `jardin-${garden.site.name.replace(/\W+/g, '-').toLowerCase()}${suffix}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const exportJson = () => download([JSON.stringify(exportableGarden(garden), null, 2)], '');

  const exportFull = async () => {
    setMsg(null);
    setBusy('Gathering the garden…');
    try {
      const { parts, photos, missing } = await buildFullBackup(garden, api.photoBase64, (n, of) => setBusy(`Reading sky photo ${n} of ${of}…`));
      download(parts, '-full');
      setMsg(missing.length
        ? { tone: 'warning', text: `Downloaded with ${photoCount(photos)}. ${photoCount(missing.length)} couldn’t be found on the server and ${missing.length === 1 ? 'isn’t' : 'aren’t'} in the file.` }
        : { tone: 'good', text: `Downloaded the garden with ${photoCount(photos)}.` });
    } catch (e: any) {
      setMsg({ tone: 'critical', text: `No backup was made. ${e.message}` });
    } finally {
      setBusy(null);
    }
  };

  const importFile = async (f: File) => {
    setMsg(null);
    setBusy('Reading the file…');
    try {
      if (f.size > MAX_BACKUP_FILE_BYTES) throw new Error('That file is too large to be a Jardin backup.');
      const backup = parseBackup(await f.text());
      migrateGarden(keepNotify(backup.garden, garden));
      const beds = backup.garden.beds.length;
      const notes = [
        server && backup.photos.length ? `${photoCount(backup.photos.length)} will be uploaded.` : '',
        !server && backup.photos.length ? `${photoCount(backup.photos.length)} can’t be restored without the Jardin server.` : '',
        backup.missing.length ? `The file doesn’t contain ${photoCount(backup.missing.length)} the garden refers to; ${backup.missing.length === 1 ? 'it shows' : 'they show'} only if this server still has ${backup.missing.length === 1 ? 'it' : 'them'}.` : '',
      ].filter(Boolean).join(' ');
      if (!confirm(`Replace the current garden with “${backup.garden.site.name ?? 'imported garden'}” (${beds} bed${beds === 1 ? '' : 's'})? You can undo this.${notes ? `\n\n${notes}` : ''}`)) return;
      if (server) await uploadPhotos(backup.photos, api.putPhoto, (n, of) => setBusy(`Uploading sky photo ${n} of ${of}…`));
      update((g) => migrateGarden(keepNotify(backup.garden, g)));
      setMsg({ tone: 'good', text: 'Restored.' });
    } catch (e: any) {
      setMsg({ tone: 'critical', text: e.message });
    } finally {
      setBusy(null);
    }
  };

  const summaryText = server
    ? `Server${backups ? ` · ${backups.length} auto backup${backups.length === 1 ? '' : 's'}` : ''}`
    : 'Browser only';

  return (
    <StatusCard id="set-data" title="Backups & data" status={{ text: summaryText, attention: false, tone: 'info' }}>
      <p className="muted small">{server ? 'Saved on the Jardin server (data/garden.json), shared across devices on your network.' : 'Saved in this browser only. Run the server to share across devices.'}</p>
      <div className="row gap wrap">
        {server && <button className="small" onClick={exportFull} disabled={!!busy}>Download a full backup</button>}
        <button className="small" onClick={exportJson} disabled={!!busy}>{server ? 'Download garden only (JSON)' : 'Download a backup (JSON)'}</button>
        <button className="small" onClick={() => fileRef.current?.click()} disabled={!!busy}>Restore from a backup…</button>
        <input ref={fileRef} type="file" accept="application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) importFile(f); }} />
      </div>
      {busy && <p className="muted small" role="status">{busy}</p>}
      {msg && <Status tone={msg.tone}>{msg.text}</Status>}
      <p className="muted small">{server ? 'A full backup includes sky photos. ' : ''}Backup files exclude Home Assistant and notification settings.</p>
      {server && <Backups list={backups} err={backupErr} onLoad={loadBackups} />}
      <div className="reset-row">
        <div>
          <b>Start over with the sample garden</b>
          <p className="muted small">Replaces your lot, beds, plans and journal. Download a backup first.</p>
        </div>
        <button className="danger small" onClick={() => confirm('Replace everything with the sample garden? Your current garden will be lost unless you downloaded a backup.') && update(() => sampleGarden())}>Reset…</button>
      </div>
    </StatusCard>
  );
}

/** Server-side snapshots of garden.json (taken before the first save each day and before big deletions). */
function Backups({ list, err: loadErr, onLoad }: { list: BackupInfo[] | null; err: string | null; onLoad: () => void }) {
  const { update } = useGarden();
  const [restoreErr, setRestoreErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const err = restoreErr ?? loadErr;
  const restore = async (b: BackupInfo) => {
    if (!confirm(`Restore the garden as it was ${when(b.at)}? It replaces the current garden — you can undo it straight after (Ctrl+Z).`)) return;
    setBusy(b.name);
    setRestoreErr(null);
    try {
      const g = await api.backup(b.name);
      const problem = gardenProblem(g);
      if (problem) throw new Error(`That backup can’t be restored: ${problem}`);
      update(() => migrateGarden(g));
    } catch (e: any) {
      setRestoreErr(e.message);
    } finally {
      setBusy(null);
    }
  };
  const why = { daily: 'start of the day', 'big-change': 'before a big change', overwrite: 'before another device’s save was overwritten', repair: 'before a damaged file was repaired' } as const;
  return (
    <details className="sub-details backups" onToggle={(e) => e.currentTarget.open && onLoad()}>
      <summary className="small">Automatic backups on the server {list ? `(${list.length})` : ''}</summary>
      <p className="muted small">Snapshots are saved before the first change each day and before big deletions. The newest 20 are kept in <code>data/backups</code>.</p>
      {err && <Status tone="critical">{err}</Status>}
      {list && !list.length && <p className="muted small">No backups yet — the first one is made with the next change.</p>}
      {list && list.length > 0 && (
        <ul className="backup-list">
          {list.map((b) => (
            <li key={b.name}>
              <span className="grow">{when(b.at)} <span className="muted small">· {why[b.reason] ?? b.reason} · {(b.bytes / 1024).toFixed(0)} KB</span></span>
              <button className="small" disabled={busy === b.name} onClick={() => restore(b)}>{busy === b.name ? 'Restoring…' : 'Restore'}</button>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
