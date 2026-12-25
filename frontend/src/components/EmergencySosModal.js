import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  calculateDistanceKm,
  DEFAULT_FALLBACK_COORDS,
  estimateWalkMinutes,
  formatDistance,
  getUserLiveLocation,
} from '../utils/locationHelper';

const INDIAN_HELPLINES = [
  { number: '112', title: 'National Emergency' },
  { number: '181', title: 'Women Helpline' },
  { number: '100', title: 'Police' },
  { number: '108', title: 'Ambulance' },
];

export default function EmergencySosModal({
  isOpen,
  onClose,
  initialCoords,
  washrooms = [],
  onSelectSafeRoute,
  onCoordsUpdate,
}) {
  const [sosCoords, setSosCoords] = useState(
    initialCoords || { lat: DEFAULT_FALLBACK_COORDS.lat, lng: DEFAULT_FALLBACK_COORDS.lng }
  );
  const [gpsState, setGpsState] = useState('detecting');
  const [gpsMsg, setGpsMsg] = useState('Detecting GPS…');
  const [copied, setCopied] = useState(false);
  const [shareFeedback, setShareFeedback] = useState('');

  const fetchSosLocation = useCallback(async () => {
    setGpsState('detecting');
    setGpsMsg('Detecting GPS…');
    setShareFeedback('');
    try {
      const live = await getUserLiveLocation();
      const next = { lat: live.lat, lng: live.lng };
      setSosCoords(next);
      setGpsState('live');
      setGpsMsg(live.accuracy ? `GPS locked (±${live.accuracy}m)` : 'Live GPS locked');
      if (onCoordsUpdate) onCoordsUpdate(next);
    } catch (err) {
      const fallback = initialCoords || {
        lat: DEFAULT_FALLBACK_COORDS.lat,
        lng: DEFAULT_FALLBACK_COORDS.lng,
      };
      setSosCoords(fallback);
      setGpsState('fallback');
      setGpsMsg(err?.message || 'Using fallback coordinates');
    }
  }, [initialCoords, onCoordsUpdate]);

  useEffect(() => {
    if (isOpen) {
      setCopied(false);
      fetchSosLocation();
    }
  }, [isOpen, fetchSosLocation]);

  const mapsLink = useMemo(() => {
    const lat = Number(sosCoords?.lat ?? DEFAULT_FALLBACK_COORDS.lat).toFixed(6);
    const lng = Number(sosCoords?.lng ?? DEFAULT_FALLBACK_COORDS.lng).toFixed(6);
    return `https://www.google.com/maps?q=${lat},${lng}`;
  }, [sosCoords]);

  const shareMessage = useMemo(
    () => `Quick-Loo SOS Location: ${mapsLink}`,
    [mapsLink]
  );

  const nearbyOpenSpots = useMemo(() => {
    return washrooms
      .filter((w) => w.status === 'Open')
      .map((w) => {
        const distKm = calculateDistanceKm(sosCoords.lat, sosCoords.lng, w.lat, w.lng);
        const walkMins = distKm !== null ? estimateWalkMinutes(distKm) : w.walkMins || 3;
        return { ...w, sosDistKm: distKm, sosWalkMins: walkMins };
      })
      .sort((a, b) => (a.sosDistKm ?? 999) - (b.sosDistKm ?? 999))
      .slice(0, 3);
  }, [washrooms, sosCoords]);

  if (!isOpen) return null;

  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(shareMessage)}`;

  const handleCopyLink = async () => {
    setShareFeedback('');
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(mapsLink);
      } else {
        const ta = document.createElement('textarea');
        ta.value = mapsLink;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch (_err) {
      setShareFeedback('Copy failed. Copy link manually.');
    }
  };

  const handleNativeShare = async () => {
    if (!canNativeShare) return;
    setShareFeedback('');
    try {
      await navigator.share({
        title: 'Quick-Loo SOS Location',
        text: shareMessage,
        url: mapsLink,
      });
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setShareFeedback('Share cancelled.');
      }
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sos-modal-title"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.58)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        zIndex: 95,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: '#ffffff',
          borderRadius: '18px',
          maxWidth: '600px',
          width: '100%',
          maxHeight: '90vh',
          overflowY: 'auto',
          border: '1px solid #fecaca',
          boxShadow: '0 20px 44px rgba(15, 23, 42, 0.24)',
        }}
      >
        <div
          style={{
            background: '#fef2f2',
            padding: '16px 20px',
            borderBottom: '1px solid #fecaca',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
          }}
        >
          <div>
            <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#dc2626', textTransform: 'uppercase' }}>
              SOS &amp; Safety
            </div>
            <h2 id="sos-modal-title" style={{ margin: '2px 0 0', fontSize: '20px', fontWeight: 700, color: '#0f172a' }}>
              Live Location &amp; Helplines
            </h2>
          </div>

          <button
            type="button"
            aria-label="Close SOS panel"
            onClick={onClose}
            style={{
              width: '34px',
              height: '34px',
              borderRadius: '8px',
              border: '1px solid #fecaca',
              background: '#ffffff',
              color: '#0f172a',
              fontWeight: 700,
            }}
          >
            ✕
          </button>
        </div>

        <div style={{ padding: '18px 20px 20px', display: 'flex', flexDirection: 'column', gap: '18px' }}>
          {/* GPS Link & Share */}
          <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '14px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '8px', flexWrap: 'wrap' }}>
              <span
                style={{
                  padding: '3px 9px',
                  borderRadius: '6px',
                  fontSize: '12px',
                  fontWeight: 700,
                  background: gpsState === 'live' ? '#ecfdf5' : '#fffbeb',
                  color: gpsState === 'live' ? '#0f766e' : '#b45309',
                  border: gpsState === 'live' ? '1px solid #a7f3d0' : '1px solid #fde68a',
                }}
              >
                {Number(sosCoords.lat).toFixed(5)}, {Number(sosCoords.lng).toFixed(5)} · {gpsMsg}
              </span>

              <button
                type="button"
                disabled={gpsState === 'detecting'}
                onClick={fetchSosLocation}
                className="ql-btn-secondary"
                style={{ padding: '5px 10px', fontSize: '12px' }}
              >
                {gpsState === 'detecting' ? 'Locating…' : 'Refresh GPS'}
              </button>
            </div>

            <div
              style={{
                background: '#ffffff',
                border: '1px solid #e2e8f0',
                borderRadius: '8px',
                padding: '8px 10px',
                fontSize: '13px',
                fontWeight: 600,
                color: '#0f766e',
                wordBreak: 'break-all',
                marginBottom: '10px',
              }}
            >
              {mapsLink}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              <button
                type="button"
                onClick={handleCopyLink}
                className="ql-btn-primary"
                style={{ padding: '8px 14px', fontSize: '13px' }}
              >
                {copied ? 'Copied' : 'Copy Maps link'}
              </button>

              {canNativeShare && (
                <button
                  type="button"
                  onClick={handleNativeShare}
                  className="ql-btn-secondary"
                  style={{ padding: '8px 14px', fontSize: '13px' }}
                >
                  Share
                </button>
              )}

              <a
                href={whatsappUrl}
                target="_blank"
                rel="noreferrer"
                className="ql-btn-secondary"
                style={{
                  padding: '8px 14px',
                  fontSize: '13px',
                  textDecoration: 'none',
                  display: 'inline-flex',
                  alignItems: 'center',
                }}
              >
                WhatsApp
              </a>
            </div>

            {shareFeedback && (
              <div style={{ marginTop: '6px', fontSize: '12px', color: '#b45309', fontWeight: 600 }}>
                {shareFeedback}
              </div>
            )}
          </div>

          {/* Helplines */}
          <div>
            <h3 style={{ margin: '0 0 8px', fontSize: '15px', fontWeight: 700, color: '#0f172a' }}>
              Emergency Helplines (India)
            </h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '8px' }}>
              {INDIAN_HELPLINES.map((h) => (
                <a
                  key={h.number}
                  href={`tel:${h.number}`}
                  style={{
                    background: '#ffffff',
                    border: '1px solid #fecaca',
                    borderRadius: '10px',
                    padding: '10px 12px',
                    textDecoration: 'none',
                    display: 'flex',
                    flexDirection: 'column',
                  }}
                >
                  <span style={{ fontSize: '20px', fontWeight: 800, color: '#dc2626' }}>{h.number}</span>
                  <span style={{ fontSize: '12.5px', fontWeight: 600, color: '#0f172a' }}>{h.title}</span>
                </a>
              ))}
            </div>
          </div>

          {/* Nearby Open Spots */}
          <div>
            <h3 style={{ margin: '0 0 8px', fontSize: '15px', fontWeight: 700, color: '#0f172a' }}>
              Nearby Open Spots ({nearbyOpenSpots.length})
            </h3>
            {nearbyOpenSpots.length === 0 ? (
              <div style={{ fontSize: '13px', color: '#475569' }}>No open spots nearby.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {nearbyOpenSpots.map((spot) => {
                  const distText = typeof spot.sosDistKm === 'number' ? formatDistance(spot.sosDistKm) : null;
                  return (
                    <div
                      key={spot.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '8px',
                        padding: '10px 12px',
                        borderRadius: '10px',
                        background: '#ecfdf5',
                        border: '1px solid #a7f3d0',
                      }}
                    >
                      <div>
                        <div style={{ fontSize: '14px', fontWeight: 700, color: '#0f172a' }}>{spot.name}</div>
                        <div style={{ fontSize: '12.5px', color: '#475569' }}>
                          {distText ? `${distText} · ` : ''}{spot.sosWalkMins} min walk · {spot.area}
                        </div>
                      </div>
                      {onSelectSafeRoute && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onSelectSafeRoute(spot, sosCoords);
                          }}
                          className="ql-btn-primary"
                          style={{ padding: '7px 12px', fontSize: '12.5px' }}
                        >
                          Route
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
