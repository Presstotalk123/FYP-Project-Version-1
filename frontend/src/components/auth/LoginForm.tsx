'use client';

import { useEffect, useState } from 'react';
import { GoogleLogin, CredentialResponse } from '@react-oauth/google';
import { useMsal } from '@azure/msal-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { msalLoginRequest } from '@/config/msal.config';
import { getPostLoginRedirect } from '@/utils/auth-redirect';

function MicrosoftLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 21 21" aria-hidden="true">
      <rect x="1" y="1" width="9" height="9" fill="#f25022" />
      <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
      <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
      <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
    </svg>
  );
}

export default function LoginForm() {
  const [error, setError] = useState<string | null>(null);
  const [msLoading, setMsLoading] = useState(false);
  const { googleLogin, user, isAuthenticated, loading } = useAuth();
  const { instance } = useMsal();
  const router = useRouter();

  // If the visitor is already logged in, send them straight to their dashboard
  // instead of showing the login form. Wait for the initial auth check to settle
  // (loading === false) so genuine logged-out visitors aren't bounced.
  useEffect(() => {
    if (!loading && isAuthenticated && user) {
      router.replace(getPostLoginRedirect(user.role));
    }
  }, [loading, isAuthenticated, user, router]);

  const handleGoogleSuccess = async (credentialResponse: CredentialResponse) => {
    setError(null);
    const token = credentialResponse.credential;
    if (!token) {
      setError('No credential received from Google.');
      return;
    }

    try {
      const user = await googleLogin(token);
      router.push(getPostLoginRedirect(user.role));
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { detail?: string } } };
      setError(
        axiosErr.response?.data?.detail ??
          'Login failed. Contact your administrator to get access.'
      );
    }
  };

  const handleMicrosoftLogin = async () => {
    setError(null);
    setMsLoading(true);
    try {
      // Full-page redirect avoids the popup/Cross-Origin-Opener-Policy interop
      // issues that make loginPopup unreliable in some browsers. This call
      // navigates the browser away; completion is handled in AuthContext once
      // Microsoft sends the user back.
      await instance.initialize();
      await instance.loginRedirect(msalLoginRequest);
    } catch (err: unknown) {
      console.error('Microsoft sign-in failed:', err);
      setError('Microsoft sign-in failed. Please try again.');
      setMsLoading(false);
    }
  };

  // Don't flash the login form while we're still checking auth or about to
  // redirect an already-authenticated user.
  if (loading || isAuthenticated) {
    return null;
  }

  return (
    <div className="auth-screen">
      <div className="auth-card">
        {/* Brand mark */}
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 16 }}>
          <span className="brand-mark" style={{ width: 40, height: 40, borderRadius: 10 }} aria-hidden="true" />
        </div>

        <h2>Akela</h2>
        <p className="sub">Sign in with your Google or Microsoft account to continue&nbsp;practising SQL and ER diagrams.</p>

        {error && (
          <div
            className="da-alert alert-error"
            role="alert"
            style={{ marginBottom: 16 }}
          >
            <strong>Error</strong>
            <span>{error}</span>
          </div>
        )}

        {/* Sign-in options */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 8 }}>
          {/* Google Login button */}
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <GoogleLogin
              onSuccess={handleGoogleSuccess}
              onError={() => setError('Google sign-in failed. Please try again.')}
            />
          </div>

          {/* Divider */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              color: 'var(--text-muted)',
              fontSize: 12,
            }}
          >
            <span style={{ flex: 1, height: 1, background: 'var(--border)' }} />
            or
            <span style={{ flex: 1, height: 1, background: 'var(--border)' }} />
          </div>

          {/* Microsoft Login button */}
          <button
            type="button"
            className="btn btn-secondary"
            style={{ width: '100%' }}
            onClick={handleMicrosoftLogin}
            disabled={msLoading}
          >
            {msLoading ? (
              <>
                <span
                  className="spinner"
                  style={{ width: 16, height: 16, borderWidth: 2 }}
                  aria-hidden="true"
                />
                Redirecting to Microsoft…
              </>
            ) : (
              <>
                <MicrosoftLogo />
                Continue with Microsoft
              </>
            )}
          </button>
        </div>

        <p style={{ marginTop: 20, fontSize: 12, lineHeight: 1.5, textAlign: 'center', color: 'var(--text-muted)' }}>
          By signing in, you accept our{' '}
          <Link href="/privacy" style={{ color: 'var(--brand-lilac)', textDecoration: 'underline' }}>
            privacy policy
          </Link>
          , including that your responses and activity may be used to train AI models.
        </p>
      </div>
    </div>
  );
}
