import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { api } from '../services/api.js';
import { useAuth } from '../state/AuthContext.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Input } from '../components/ui/Input.jsx';
import { extractErrorMessage } from '../utils/format.js';
import styles from './AuthPages.module.css';

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api/v1';

function AuthLayout({ title, subtitle, children }) {
  return (
    <div className={styles.authPage}>
      <Link to="/" className={styles.authBrand}>
        <span className={styles.brandMark} aria-hidden="true">
          C
        </span>
        <span>Cadence</span>
      </Link>
      <div className={styles.card}>
        <h1 className={styles.title}>{title}</h1>
        {subtitle ? <p className={styles.subtitle}>{subtitle}</p> : null}
        {children}
      </div>
    </div>
  );
}

const loginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [serverError, setServerError] = useState(() => {
    const errCode = searchParams.get('error');
    if (errCode === 'OAUTH_LINK_REQUIRED') {
      return 'An account with this email already exists. Sign in with your password and link Google from Profile Settings.';
    }
    if (errCode) return 'Google sign-in could not be completed. Please try again.';
    return '';
  });
  const [unverifiedEmail, setUnverifiedEmail] = useState('');
  const [resendDone, setResendDone] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(loginSchema) });

  const onSubmit = async (values) => {
    setServerError('');
    setUnverifiedEmail('');
    setResendDone(false);
    try {
      await login(values);
      const next = searchParams.get('next');
      navigate(next && next.startsWith('/') ? next : '/workspaces');
    } catch (err) {
      const code = err?.response?.data?.error?.code;
      if (code === 'EMAIL_NOT_VERIFIED') {
        setUnverifiedEmail(values.email);
      }
      setServerError(extractErrorMessage(err, 'Invalid email or password'));
    }
  };

  const handleResend = async () => {
    try {
      await api.post('/auth/resend', { email: unverifiedEmail });
      setResendDone(true);
    } catch (err) {
      setServerError(extractErrorMessage(err));
    }
  };

  return (
    <AuthLayout title="Sign in to Cadence" subtitle="Access your workspaces, projects, and tasks.">
      {serverError ? (
        <div className={`${styles.alert} ${styles.alertError}`} role="alert">
          {serverError}
          {unverifiedEmail && !resendDone ? (
            <div style={{ marginTop: 8 }}>
              <Button variant="secondary" size="sm" onClick={handleResend}>
                Resend verification link
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
      {resendDone ? (
        <div className={`${styles.alert} ${styles.alertSuccess}`}>
          If your account requires verification, a new link has been queued.
        </div>
      ) : null}

      <form className={styles.form} onSubmit={handleSubmit(onSubmit)} noValidate>
        <Input
          label="Email address"
          type="email"
          autoComplete="email"
          placeholder="you@company.com"
          error={errors.email?.message}
          {...register('email')}
        />
        <Input
          label="Password"
          type="password"
          autoComplete="current-password"
          placeholder="Enter your password"
          error={errors.password?.message}
          {...register('password')}
        />
        <div className={styles.metaRow}>
          <Link to="/forgot-password" className={styles.footerLink} style={{ fontSize: 12 }}>
            Forgot password?
          </Link>
        </div>
        <Button type="submit" loading={isSubmitting} fullWidth>
          Sign in
        </Button>
      </form>

      <div className={styles.dividerRow}>or</div>
      <a href={`${API_BASE_URL}/auth/google?returnTo=/workspaces`} style={{ display: 'block' }}>
        <Button type="button" variant="secondary" fullWidth>
          Continue with Google
        </Button>
      </a>

      <div className={styles.footerLinks}>
        Don&apos;t have an account?{' '}
        <Link to="/register" className={styles.footerLink}>
          Create one
        </Link>
      </div>
    </AuthLayout>
  );
}

const registerSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(80),
  email: z.string().email('Enter a valid email address'),
  password: z
    .string()
    .min(12, 'Password must be at least 12 characters')
    .max(72, 'Password must be 72 characters or less'),
});

export function RegisterPage() {
  const [serverError, setServerError] = useState('');
  const [successInfo, setSuccessInfo] = useState(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(registerSchema) });

  const onSubmit = async (values) => {
    setServerError('');
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      const res = await api.post('/auth/register', { ...values, timezone: tz });
      setSuccessInfo({
        email: values.email,
        devToken: res.data.data._devVerificationToken || null,
      });
    } catch (err) {
      setServerError(extractErrorMessage(err));
    }
  };

  if (successInfo) {
    return (
      <AuthLayout title="Check your email" subtitle="Your account has been created.">
        <div className={`${styles.alert} ${styles.alertSuccess}`}>
          We queued a verification link for <strong>{successInfo.email}</strong>. Please verify your
          email before signing in.
        </div>
        {successInfo.devToken ? (
          <div className={`${styles.alert} ${styles.alertInfo}`}>
            <strong>Development shortcut:</strong>{' '}
            <Link
              to={`/verify-email?token=${encodeURIComponent(successInfo.devToken)}`}
              className={styles.footerLink}
            >
              Click here to verify now
            </Link>
          </div>
        ) : null}
        <Link to="/login">
          <Button variant="secondary" fullWidth>
            Back to sign in
          </Button>
        </Link>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Start managing projects in an isolated workspace."
    >
      {serverError ? (
        <div className={`${styles.alert} ${styles.alertError}`} role="alert">
          {serverError}
        </div>
      ) : null}

      <form className={styles.form} onSubmit={handleSubmit(onSubmit)} noValidate>
        <Input
          label="Full name"
          autoComplete="name"
          placeholder="Maya Patel"
          error={errors.name?.message}
          {...register('name')}
        />
        <Input
          label="Work email"
          type="email"
          autoComplete="email"
          placeholder="you@company.com"
          error={errors.email?.message}
          {...register('email')}
        />
        <Input
          label="Password"
          type="password"
          autoComplete="new-password"
          placeholder="Minimum 12 characters"
          hint="Use 12–72 UTF-8 bytes. Stored securely with bcrypt."
          error={errors.password?.message}
          {...register('password')}
        />
        <Button type="submit" loading={isSubmitting} fullWidth>
          Create account
        </Button>
      </form>

      <div className={styles.footerLinks}>
        Already have an account?{' '}
        <Link to="/login" className={styles.footerLink}>
          Sign in
        </Link>
      </div>
    </AuthLayout>
  );
}

export function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');
  const [state, setState] = useState(token ? 'verifying' : 'missing');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!token) return;
    api
      .post('/auth/verify', { token })
      .then(() => {
        setState('verified');
        setMessage('Your email address has been verified. You can now sign in.');
      })
      .catch((err) => {
        setState('error');
        setMessage(extractErrorMessage(err, 'Verification link is invalid or expired.'));
      });
  }, [token]);

  return (
    <AuthLayout title="Email verification">
      {state === 'verifying' ? (
        <div className={`${styles.alert} ${styles.alertInfo}`}>Verifying your email address...</div>
      ) : null}
      {state === 'verified' ? (
        <div className={`${styles.alert} ${styles.alertSuccess}`}>{message}</div>
      ) : null}
      {state === 'error' || state === 'missing' ? (
        <div className={`${styles.alert} ${styles.alertError}`}>
          {message || 'No verification token found in the URL.'}
        </div>
      ) : null}
      <Link to="/login">
        <Button fullWidth>Go to sign in</Button>
      </Link>
    </AuthLayout>
  );
}

const forgotSchema = z.object({
  email: z.string().email('Enter a valid email address'),
});

export function ForgotPasswordPage() {
  const [submitted, setSubmitted] = useState(false);
  const [devToken, setDevToken] = useState(null);
  const [error, setError] = useState('');
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(forgotSchema) });

  const onSubmit = async (values) => {
    setError('');
    try {
      const res = await api.post('/auth/forgot', values);
      setSubmitted(true);
      setDevToken(res.data.data._devResetToken || null);
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  return (
    <AuthLayout
      title="Reset password"
      subtitle="Enter your email to receive a single-use reset link."
    >
      {error ? <div className={`${styles.alert} ${styles.alertError}`}>{error}</div> : null}
      {submitted ? (
        <>
          <div className={`${styles.alert} ${styles.alertSuccess}`}>
            If an account matches that email, a password reset link has been queued (valid for 1 hour).
          </div>
          {devToken ? (
            <div className={`${styles.alert} ${styles.alertInfo}`}>
              <strong>Development shortcut:</strong>{' '}
              <Link
                to={`/reset-password?token=${encodeURIComponent(devToken)}`}
                className={styles.footerLink}
              >
                Reset password now
              </Link>
            </div>
          ) : null}
        </>
      ) : (
        <form className={styles.form} onSubmit={handleSubmit(onSubmit)} noValidate>
          <Input
            label="Email address"
            type="email"
            error={errors.email?.message}
            {...register('email')}
          />
          <Button type="submit" loading={isSubmitting} fullWidth>
            Send reset link
          </Button>
        </form>
      )}
      <div className={styles.footerLinks}>
        <Link to="/login" className={styles.footerLink}>
          Back to sign in
        </Link>
      </div>
    </AuthLayout>
  );
}

const resetSchema = z.object({
  newPassword: z
    .string()
    .min(12, 'Password must be at least 12 characters')
    .max(72, 'Password must be 72 characters or less'),
});

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(resetSchema) });

  const onSubmit = async (values) => {
    setError('');
    try {
      await api.post('/auth/reset', { token, newPassword: values.newPassword });
      setDone(true);
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  return (
    <AuthLayout
      title="Set a new password"
      subtitle="All existing sessions will be signed out after resetting."
    >
      {error ? <div className={`${styles.alert} ${styles.alertError}`}>{error}</div> : null}
      {done ? (
        <>
          <div className={`${styles.alert} ${styles.alertSuccess}`}>
            Password updated successfully. Please sign in with your new password.
          </div>
          <Link to="/login">
            <Button fullWidth>Sign in</Button>
          </Link>
        </>
      ) : (
        <form className={styles.form} onSubmit={handleSubmit(onSubmit)} noValidate>
          <Input
            label="New password"
            type="password"
            placeholder="Minimum 12 characters"
            error={errors.newPassword?.message}
            {...register('newPassword')}
          />
          <Button type="submit" loading={isSubmitting} disabled={!token} fullWidth>
            Reset password
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}

export function AcceptInvitePage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';
  const navigate = useNavigate();
  const { isAuthenticated, loading: authLoading } = useAuth();
  const [invite, setInvite] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (authLoading || !isAuthenticated || !token) return;
    api
      .post('/invitations/inspect', { token })
      .then((res) => setInvite(res.data.data))
      .catch((err) => setError(extractErrorMessage(err)));
  }, [authLoading, isAuthenticated, token]);

  if (!authLoading && !isAuthenticated) {
    return (
      <AuthLayout title="Workspace invitation" subtitle="Sign in to accept this invitation.">
        <div className={`${styles.alert} ${styles.alertInfo}`}>
          Please sign in with the exact verified email address that received this invitation.
        </div>
        <Link to={`/login?next=${encodeURIComponent(`/invitations/accept?token=${token}`)}`}>
          <Button fullWidth>Sign in to continue</Button>
        </Link>
      </AuthLayout>
    );
  }

  const handleAccept = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await api.post('/invitations/accept', { token });
      navigate(`/w/${res.data.data.orgId}/dashboard`);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleReject = async () => {
    setBusy(true);
    try {
      await api.post('/invitations/reject', { token });
      navigate('/workspaces');
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout title="Workspace invitation">
      {error ? <div className={`${styles.alert} ${styles.alertError}`}>{error}</div> : null}
      {invite ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <p style={{ fontSize: 14, color: 'var(--text-secondary)' }}>
            <strong>{invite.inviterName}</strong> invited you to join{' '}
            <strong>{invite.orgName}</strong> as a <strong>{invite.role}</strong>.
          </p>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button onClick={handleAccept} loading={busy} fullWidth>
              Accept invitation
            </Button>
            <Button variant="secondary" onClick={handleReject} disabled={busy}>
              Decline
            </Button>
          </div>
        </div>
      ) : !error ? (
        <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>Checking invitation details...</p>
      ) : (
        <Link to="/workspaces">
          <Button variant="secondary" fullWidth>
            Go to workspaces
          </Button>
        </Link>
      )}
    </AuthLayout>
  );
}
