import { getInitials } from '../../utils/format.js';

const AVATAR_PALETTE = [
  { bg: '#e0e7ff', fg: '#3730a3' },
  { bg: '#e0f2fe', fg: '#075985' },
  { bg: '#dcfce7', fg: '#166534' },
  { bg: '#fef3c7', fg: '#92400e' },
  { bg: '#f3e8ff', fg: '#6b21a8' },
  { bg: '#f1f5f9', fg: '#334155' },
];

function colorFor(name) {
  let hash = 0;
  const s = String(name || '');
  for (let i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
}

export function Avatar({ name, src, size = 28, title }) {
  const palette = colorFor(name);
  const style = {
    width: size,
    height: size,
    minWidth: size,
    borderRadius: '50%',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: Math.max(10, Math.round(size * 0.39)),
    fontWeight: 600,
    backgroundColor: palette.bg,
    color: palette.fg,
    overflow: 'hidden',
    userSelect: 'none',
    flexShrink: 0,
    border: '1px solid rgba(0,0,0,0.06)',
  };

  if (src) {
    return (
      <img
        src={src}
        alt={name || 'Avatar'}
        title={title || name}
        style={{ ...style, objectFit: 'cover' }}
      />
    );
  }

  return (
    <span style={style} title={title || name} aria-label={name || 'User'}>
      {getInitials(name)}
    </span>
  );
}
