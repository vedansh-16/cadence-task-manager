import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { api } from '../services/api.js';
import { useAuth } from '../state/AuthContext.jsx';
import { useUI } from '../state/UIContext.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Input } from '../components/ui/Input.jsx';
import { Badge } from '../components/ui/Badge.jsx';
import { Avatar } from '../components/ui/Avatar.jsx';
import { extractErrorMessage } from '../utils/format.js';
import styles from './WorkspacePages.module.css';

export function ProfilePage() {
  const { user, setUser } = useAuth();
  const { pushToast } = useUI();

  const [name, setName] = useState(user?.name || '');
  const [avatar, setAvatar] = useState(user?.avatar || '');
  const [timezone, setTimezone] = useState(user?.timezone || 'UTC');
  const [saving, setSaving] = useState(false);
  const [linking, setLinking] = useState(false);

  useEffect(() => {
    if (user) {
      setName(user.name || '');
      setAvatar(user.avatar || '');
      setTimezone(user.timezone || 'UTC');
    }
  }, [user]);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.patch('/users/me', {
        name: name.trim(),
        avatar: avatar.trim() || null,
        timezone: timezone.trim(),
      });
      setUser(res.data.data.user);
      pushToast('Profile updated', 'success');
    } catch (err) {
      pushToast(extractErrorMessage(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleLinkGoogle = async () => {
    setLinking(true);
    try {
      const res = await api.post('/auth/google/link', { returnTo: '/settings/profile' });
      window.location.href = res.data.data.authorizationUrl;
    } catch (err) {
      pushToast(extractErrorMessage(err), 'error');
      setLinking(false);
    }
  };

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg-app)', padding: '36px 20px' }}>
      <div style={{ maxWidth: 620, margin: '0 auto' }}>
        <Link
          to="/workspaces"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 13,
            color: 'var(--text-secondary)',
            marginBottom: 16,
          }}
        >
          <ArrowLeft size={14} /> Back to workspaces
        </Link>

        <div className="page-header">
          <div>
            <h1 className="page-title">Profile Settings</h1>
            <p className="page-subtitle">Manage your personal account details and sign-in methods.</p>
          </div>
        </div>

        <form className="surface-panel" onSubmit={handleSave} style={{ marginBottom: 18 }}>
          <div className={styles.panelHeader}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Avatar name={user?.name} src={user?.avatar} size={36} />
              <div>
                <div style={{ fontWeight: 600, fontSize: 14 }}>{user?.name}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{user?.email}</div>
              </div>
            </div>
            <Badge tone={user?.verified ? 'success' : 'warning'}>
              {user?.verified ? 'Verified' : 'Unverified'}
            </Badge>
          </div>
          <div className={styles.panelBody} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <Input label="Full name" value={name} onChange={(e) => setName(e.target.value)} required />
            <Input
              label="Avatar URL"
              type="url"
              placeholder="https://..."
              value={avatar}
              onChange={(e) => setAvatar(e.target.value)}
            />
            <Input
              label="Timezone (IANA)"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
            />
            <div>
              <Button type="submit" loading={saving}>
                Save profile
              </Button>
            </div>
          </div>
        </form>

        <section className="surface-panel">
          <div className={styles.panelHeader}>
            <h2 className={styles.panelTitle}>Connected sign-in providers</h2>
          </div>
          <div className={styles.panelBody} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontWeight: 500, fontSize: 14 }}>Google OAuth</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {user?.googleLinked
                  ? 'Your verified Google account is linked.'
                  : 'Explicitly link Google after recent sign-in (never silently merged).'}
              </div>
            </div>
            {user?.googleLinked ? (
              <Badge tone="success">Connected</Badge>
            ) : (
              <Button variant="secondary" size="sm" onClick={handleLinkGoogle} loading={linking}>
                Link Google account
              </Button>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
