import { useState, type FormEvent } from 'react';
import { Icon } from './Icon.tsx';

/** Shown when the server was started with JARDIN_TOKEN and this browser hasn't signed in (or its session was reset). */
export function LoginScreen({ login }: { login: (token: string) => Promise<string | null> }) {
  const [token, setToken] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token.trim() || busy) return;
    setBusy(true);
    setError(await login(token.trim()));
    setBusy(false);
  };
  return (
    <div className="boot boot-error" role="main">
      <Icon name="sprout" size={28} />
      <h1>Sign in to Jardin</h1>
      <p>This server asks for an access token (it was started with <code>JARDIN_TOKEN</code>). Anything you changed is kept here and saved once you are signed in.</p>
      <form className="login-form" onSubmit={submit}>
        <label className="field">
          <span className="field-label">Access token</span>
          <input type="password" name="token" autoComplete="current-password" autoFocus value={token} onChange={(e) => setToken(e.target.value)} aria-invalid={error ? true : undefined} aria-describedby={error ? 'login-error' : undefined} />
        </label>
        {error && <p id="login-error" className="login-error" role="alert">{error}</p>}
        <button className="primary" type="submit" disabled={!token.trim() || busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </div>
  );
}
