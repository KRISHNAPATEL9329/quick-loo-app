import React from 'react';

export default function LocationButton({
  userCoords,
  locationStatus = 'detecting', // 'detecting' | 'live' | 'fallback'
  locationMessage = '',
  onDetectLocation,
  onUseFallback,
}) {
  const isDetecting = locationStatus === 'detecting';
  const isLive = locationStatus === 'live';

  const badgeStyle = isLive
    ? { background: 'var(--ql-mint-tint)', color: 'var(--ql-teal-ink)', border: '1px solid var(--ql-mint-border)' }
    : isDetecting
    ? { background: 'var(--ql-surface)', color: 'var(--ql-ink-muted)', border: '1px solid var(--ql-border-strong)' }
    : { background: 'var(--ql-amber-bg)', color: 'var(--ql-amber-ink)', border: '1px solid var(--ql-amber-border)' };

  return (
    <div
      className="ql-surface-subtle"
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '10px',
        padding: '10px 14px',
        borderRadius: '12px',
        marginBottom: '14px',
      }}
    >
      <button
        type="button"
        disabled={isDetecting}
        onClick={onDetectLocation}
        className="ql-btn-primary"
        style={{
          padding: '8px 14px',
          fontSize: '13.5px',
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
        }}
      >
        <span>{isDetecting ? 'Detecting GPS…' : isLive ? 'Refresh GPS' : 'Use Live GPS'}</span>
      </button>

      {!isLive && onUseFallback && (
        <button
          type="button"
          onClick={onUseFallback}
          className="ql-btn-secondary"
          style={{ padding: '7px 12px', fontSize: '13px' }}
        >
          Default area
        </button>
      )}

      <span
        style={{
          ...badgeStyle,
          padding: '4px 10px',
          borderRadius: '8px',
          fontSize: '12.5px',
          fontWeight: 700,
        }}
      >
        {isLive
          ? `GPS ${Number(userCoords?.lat).toFixed(4)}, ${Number(userCoords?.lng).toFixed(4)}`
          : isDetecting
          ? 'Locating…'
          : `Fallback ${Number(userCoords?.lat).toFixed(4)}, ${Number(userCoords?.lng).toFixed(4)}`}
      </span>

      {locationMessage && (
        <span style={{ fontSize: '13px', color: 'var(--ql-ink-muted)' }}>
          {locationMessage}
        </span>
      )}
    </div>
  );
}
