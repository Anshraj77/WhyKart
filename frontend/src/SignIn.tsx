import { useState, type FormEvent } from 'react';

export type AccountAction = 'login' | 'register';

export function SignIn({ pending, onDemo, onAccount }: {
  pending: boolean; onDemo: () => void;
  onAccount: (action: AccountAction, username: string, password: string) => void;
}) {
  const [registering, setRegistering] = useState(new URLSearchParams(location.search).get('mode') === 'register');

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    onAccount(registering ? 'register' : 'login', String(data.get('username')), String(data.get('password')));
  }

  return <section className="account-panel auth-panel" aria-labelledby="sign-in-title">
    <h1 id="sign-in-title">{registering ? 'Create an account' : 'Sign in to WhyKart'}</h1>
    <p>{registering ? 'Choose a username to save your shopping preferences and demo orders.' : 'Use your username to return to your account.'}</p>
    <form key={String(registering)} onSubmit={submit}>
      <label>Username<input name="username" required minLength={3} maxLength={24} autoComplete="username"
        autoCapitalize="none" spellCheck={false} aria-describedby={registering ? 'username-rules' : undefined} /></label>
      {registering && <small id="username-rules">Use a nickname with letters, numbers, dots, underscores, or hyphens.</small>}
      <label>Password<input name="password" type="password" required minLength={registering ? 15 : undefined} maxLength={128}
        autoComplete={registering ? 'new-password' : 'current-password'}
        aria-describedby={registering ? 'password-rules' : undefined} /></label>
      {registering && <small id="password-rules">Use at least 15 characters.</small>}
      <button type="submit" disabled={pending}>{registering ? 'Create account' : 'Sign in'}</button>
    </form>
    <button type="button" className="secondary" disabled={pending} onClick={() => setRegistering(!registering)}>
      {registering ? 'I already have an account' : 'Create an account'}</button>
    <div className="auth-demo"><button type="button" className="secondary" disabled={pending} onClick={onDemo}>Start demo</button>
      <p>Try recommendations and demo checkout as a guest.</p></div>
  </section>;
}
