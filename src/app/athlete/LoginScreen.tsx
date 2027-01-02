import { T } from "../../lib/i18n";
import { useState, type FormEvent, type ReactNode } from "react";
import { signIn, type AthleteSession } from "../../lib/auth/authClient";

/**
 * Login page: the login photograph, the SSC wordmark and the two-field form, plus a
 * signed-in state that leads to the dashboard or signs out. Styles: athlete-shell.css.
 */
const Card = ({ children }: { children: ReactNode }) => (
  <div className="n-login">
    <img src="/assets/logo-full-white.png" alt={T("Specific Strength Coaching")} />
    {children}
  </div>
);

export function AthleteLogin({
  session,
  onSignedIn,
  onEnter,
  onSignOut,
}: {
  session: AthleteSession | null;
  onSignedIn: (s: AthleteSession) => void;
  onEnter: () => void;
  onSignOut: () => void;
}) {
  return session ? (
    <SignedIn session={session} onEnter={onEnter} onSignOut={onSignOut} />
  ) : (
    <SignInForm onSignedIn={onSignedIn} />
  );
}

function SignInForm({ onSignedIn }: { onSignedIn: (s: AthleteSession) => void }) {
  const [athleteId, setAthleteId] = useState("");
  const [accessCode, setAccessCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const res = await signIn(athleteId, accessCode);
    setBusy(false);
    if (res.ok) onSignedIn(res.session);
    else setError(res.error);
  }

  return (
    <Card>
      <form onSubmit={submit} style={{ marginTop: 40 }}>
        <label>{T("Athlete ID")}
          <input
            placeholder={T("From your coach")}
            value={athleteId}
            onChange={(e) => setAthleteId(e.target.value)}
            autoCapitalize="characters"
            autoComplete="username"
            autoCorrect="off"
            spellCheck={false}
          />
        </label>
        <label>{T("Access code")}
          <input
            type="password"
            placeholder="••••••"
            autoComplete="current-password"
            value={accessCode}
            onChange={(e) => setAccessCode(e.target.value)}
          />
        </label>
        <button type="submit" disabled={busy}>{busy ? T("Signing in…") : T("Sign in")}</button>
        {error && <p className="err" role="alert">{error}</p>}
        <p>{T("Lost your code? Message your coach on WhatsApp.")}</p>
      </form>
    </Card>
  );
}

function SignedIn({
  session,
  onEnter,
  onSignOut,
}: {
  session: AthleteSession;
  onEnter: () => void;
  onSignOut: () => void;
}) {
  const wa = session.coachWhatsapp?.replace(/[^\d]/g, "");
  return (
    <Card>
      <div style={{ marginTop: 40 }}>
        <h1>{session.name}</h1>
        <div>{T`Signed in as ${session.athleteId}. Your coach is ${session.coachName}.`}</div>
        <button type="button" onClick={onEnter}>{T("Go to dashboard")}</button>
        <button type="button" className="q" onClick={onSignOut}>{T("Sign out")}</button>
        <p>
          {wa ? <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer">{T("Message your coach on WhatsApp")}</a> : T("Message your coach on WhatsApp.")}
        </p>
      </div>
    </Card>
  );
}
