import { useEffect, useState } from 'react';
import { Mail, RefreshCw, LogOut } from 'lucide-react';

export default function VerifyEmailGate({ email, onResend, onCheck, onSignOut }) {
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  const check = async (silent = false) => {
    if (!silent) { setBusy('check'); setError(''); setMessage(''); setPending(false); }
    try {
      const verified = await onCheck();
      if (!verified && !silent) setPending(true);
    } catch (requestError) {
      if (!silent) setError(requestError.message || 'Unable to check verification.');
    } finally {
      if (!silent) setBusy('');
    }
  };

  // Continue automatically once the link has been opened (e.g. in another tab or device).
  useEffect(() => {
    const interval = setInterval(() => check(true), 5000);
    const onFocus = () => check(true);
    window.addEventListener('focus', onFocus);
    return () => { clearInterval(interval); window.removeEventListener('focus', onFocus); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const resend = async () => {
    setBusy('resend'); setError(''); setMessage(''); setPending(false);
    try {
      await onResend();
      setMessage('Verification email sent. Check your inbox and spam folder.');
    } catch (requestError) {
      setError(requestError.message || 'Unable to send the verification email.');
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="verify-gate" role="dialog" aria-modal="true" aria-labelledby="verify-email-title">
      <div className="verify-card">
        <span className="verify-icon" aria-hidden="true"><Mail size={26} /></span>
        <span className="auth-sheet-eyebrow">ALALAI</span>
        <h1 id="verify-email-title" className="verify-title">Verify your email</h1>
        <p className="verify-text">
          We sent a verification link to <strong>{email || 'your email address'}</strong>.
          Open it to start using Alalai.
        </p>
        {error && <div className="verify-alert verify-alert-error" role="alert">{error}</div>}
        {pending && !error && <div className="verify-alert verify-alert-info" role="status">Not verified yet. Open the link in your email, then tap the button again.</div>}
        {message && <div className="verify-alert verify-alert-success" role="status">{message}</div>}
        <button type="button" className="auth-primary-action verify-primary" onClick={() => check(false)} disabled={Boolean(busy)}>
          <RefreshCw size={16} className={busy === 'check' ? 'verify-spin' : ''} /> {busy === 'check' ? 'Checking...' : "I've verified my email"}
        </button>
        <div className="verify-links">
          <button type="button" className="verify-link" onClick={resend} disabled={Boolean(busy)}>
            {busy === 'resend' ? 'Sending...' : 'Resend email'}
          </button>
          <span aria-hidden="true">·</span>
          <button type="button" className="verify-link" onClick={onSignOut} disabled={Boolean(busy)}>
            <LogOut size={14} /> Sign out
          </button>
        </div>
      </div>
    </div>
  );
}
