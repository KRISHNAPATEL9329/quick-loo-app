import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { resolveMediaUrl } from '../services/api';

const createPinIcon = (bg, label) =>
  L.divIcon({
    className: '',
    iconSize: [34, 34],
    iconAnchor: [17, 17],
    html: `<div style="width:34px;height:34px;border-radius:50%;background:${bg};color:#fff;border:3px solid #fff;box-shadow:0 2px 8px rgba(15,23,42,0.35);display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:800;">${label}</div>`,
  });

const cleanStepText = (rawInstruction) => {
  if (!rawInstruction || typeof rawInstruction !== 'string') return 'Continue along route';
  return rawInstruction
    .replace(/\(\s*raste\s*\)/gi, '')
    .replace(/\bon\s+raste\b/gi, '')
    .replace(/\braste\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
};

const formatStepDistance = (meters) => {
  const m = Number(meters);
  if (!Number.isFinite(m) || m <= 0) return null;
  if (m >= 1000) return `${(m / 1000).toFixed(1)} km`;
  return `${Math.round(m)} m`;
};

export default function RouteMap({
  routeInfo,
  loadingMode = false,
  onChangeMode,
  onRefreshRoute,
  onClose,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerGroupRef = useRef(null);
  const [showSteps, setShowSteps] = useState(false);
  const [isFullScreen, setIsFullScreen] = useState(false);

  useEffect(() => {
    setShowSteps(false);
  }, [routeInfo?.restroomId]);

  useEffect(() => {
    if (!isFullScreen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setIsFullScreen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullScreen]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return undefined;

    const initialLat = Number(routeInfo?.fromLat ?? 23.2332);
    const initialLon = Number(routeInfo?.fromLon ?? 77.4343);

    const map = L.map(containerRef.current, {
      center: [initialLat, initialLon],
      zoom: 14,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© OpenStreetMap',
    }).addTo(map);

    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return undefined;
    const t = setTimeout(() => {
      map.invalidateSize();
    }, 120);
    return () => clearTimeout(t);
  }, [isFullScreen]);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group || !routeInfo) return;

    group.clearLayers();

    const fromLat = Number(routeInfo.fromLat);
    const fromLon = Number(routeInfo.fromLon);
    const toLat = Number(routeInfo.toLat);
    const toLon = Number(routeInfo.toLon);

    const validFrom = Number.isFinite(fromLat) && Number.isFinite(fromLon);
    const validTo = Number.isFinite(toLat) && Number.isFinite(toLon);

    if (validFrom) {
      L.marker([fromLat, fromLon], { icon: createPinIcon('#0f172a', 'You') })
        .addTo(group)
        .bindPopup('<strong>Your Location</strong>');
    }

    if (validTo) {
      const ratingBadge = routeInfo.hygieneRating
        ? ` · ★ ${Number(routeInfo.hygieneRating).toFixed(1)}${
            routeInfo.reviewCount ? ` (${routeInfo.reviewCount})` : ''
          }`
        : '';
      L.marker([toLat, toLon], { icon: createPinIcon('#0f766e', 'WC') })
        .addTo(group)
        .bindPopup(`<strong>${routeInfo.restroomName}</strong>${ratingBadge}<br/>${routeInfo.area || ''}`);
    }

    let pathPoints = Array.isArray(routeInfo.pathLatLon)
      ? routeInfo.pathLatLon.filter(
          (pt) => Array.isArray(pt) && pt.length >= 2 && Number.isFinite(Number(pt[0])) && Number.isFinite(Number(pt[1]))
        )
      : [];

    if (pathPoints.length < 2 && validFrom && validTo) {
      pathPoints = [
        [fromLat, fromLon],
        [toLat, toLon],
      ];
    }

    if (pathPoints.length >= 2) {
      const polyline = L.polyline(pathPoints, {
        color: '#0f766e',
        weight: 5,
        opacity: 0.92,
      }).addTo(group);
      map.fitBounds(polyline.getBounds(), { padding: [48, 76], maxZoom: 16 });
    } else if (validTo) {
      map.setView([toLat, toLon], 15);
    } else if (validFrom) {
      map.setView([fromLat, fromLon], 15);
    }

    setTimeout(() => {
      map.invalidateSize();
    }, 60);
  }, [routeInfo]);

  const cleanedSteps = useMemo(() => {
    const raw = Array.isArray(routeInfo?.steps) ? routeInfo.steps : [];
    return raw
      .map((s) => ({
        instruction: cleanStepText(s.instruction),
        dist: formatStepDistance(s.distance_meters),
      }))
      .filter((s) => s.instruction);
  }, [routeInfo]);

  if (!routeInfo) return null;

  const activeMode = routeInfo.mode || 'walking';
  const gmapsTravelMode = activeMode === 'bike' ? 'bicycling' : activeMode;
  const gmapsUrl =
    Number.isFinite(Number(routeInfo.fromLat)) &&
    Number.isFinite(Number(routeInfo.fromLon)) &&
    Number.isFinite(Number(routeInfo.toLat)) &&
    Number.isFinite(Number(routeInfo.toLon))
      ? `https://www.google.com/maps/dir/?api=1&origin=${routeInfo.fromLat},${routeInfo.fromLon}&destination=${routeInfo.toLat},${routeInfo.toLon}&travelmode=${gmapsTravelMode}`
      : null;

  const gatePhotoUrl = routeInfo.gateImage ? resolveMediaUrl(routeInfo.gateImage) : null;

  return (
    <section
      aria-label={`Route map to ${routeInfo.restroomName}`}
      className={isFullScreen ? undefined : 'ql-card'}
      style={
        isFullScreen
          ? {
              position: 'fixed',
              inset: 0,
              width: '100vw',
              height: '100vh',
              zIndex: 1200,
              background: 'var(--ql-canvas)',
              display: 'flex',
              flexDirection: 'column',
            }
          : {
              overflow: 'hidden',
              marginBottom: '20px',
            }
      }
    >
      {/* Interactive Map + Floating Top/Bottom Google Maps-Style Pills */}
      <div
        style={{
          position: 'relative',
          width: '100%',
          height: isFullScreen ? '100%' : '390px',
          flex: isFullScreen ? 1 : undefined,
        }}
      >
        <div
          ref={containerRef}
          style={{
            width: '100%',
            height: '100%',
            zIndex: 1,
          }}
        />

        {/* Floating Top Pill: Destination + Gate Landmark Preview + Full Screen / Refresh / Close */}
        <div
          style={{
            position: 'absolute',
            top: '12px',
            left: '54px',
            right: '12px',
            zIndex: 420,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: '8px',
            flexWrap: 'wrap',
            pointerEvents: 'none',
          }}
        >
          <div
            style={{
              background: 'var(--ql-surface)',
              border: '1px solid var(--ql-border)',
              borderRadius: '12px',
              padding: '8px 12px',
              boxShadow: '0 4px 14px rgba(15, 23, 42, 0.16)',
              pointerEvents: 'auto',
              maxWidth: '470px',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
            }}
          >
            {gatePhotoUrl && (
              <img
                src={gatePhotoUrl}
                alt={`Gate landmark of ${routeInfo.restroomName}`}
                style={{
                  width: '46px',
                  height: '46px',
                  borderRadius: '8px',
                  objectFit: 'cover',
                  border: '1px solid var(--ql-border)',
                  flexShrink: 0,
                }}
              />
            )}
            <div>
              <div style={{ fontSize: '14.5px', fontWeight: 700, color: 'var(--ql-ink)', lineHeight: 1.25 }}>
                {routeInfo.restroomName}
                {routeInfo.hygieneRating ? (
                  <span style={{ marginLeft: '6px', fontSize: '12.5px', color: 'var(--ql-teal-ink)' }}>
                    ★ {Number(routeInfo.hygieneRating).toFixed(1)}
                  </span>
                ) : null}
              </div>
              {routeInfo.area && (
                <div style={{ fontSize: '12.5px', color: 'var(--ql-ink-muted)', marginTop: '2px' }}>
                  {routeInfo.area}
                </div>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', gap: '6px', pointerEvents: 'auto', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => setIsFullScreen((prev) => !prev)}
              aria-label={isFullScreen ? 'Exit full screen map' : 'Expand map to full screen'}
              style={{
                background: isFullScreen ? '#0f766e' : 'var(--ql-surface)',
                border: isFullScreen ? '1px solid #0f766e' : '1px solid var(--ql-border-strong)',
                color: isFullScreen ? '#ffffff' : 'var(--ql-ink)',
                borderRadius: '10px',
                padding: '7px 12px',
                fontSize: '12.5px',
                fontWeight: 700,
                boxShadow: '0 2px 8px rgba(15, 23, 42, 0.14)',
              }}
            >
              {isFullScreen ? 'Exit Full Screen ✕' : '⛶ Full Screen'}
            </button>

            {onRefreshRoute && (
              <button
                type="button"
                disabled={loadingMode}
                onClick={onRefreshRoute}
                style={{
                  background: 'var(--ql-surface)',
                  border: '1px solid var(--ql-border-strong)',
                  color: 'var(--ql-ink)',
                  borderRadius: '10px',
                  padding: '7px 12px',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  boxShadow: '0 2px 8px rgba(15, 23, 42, 0.12)',
                }}
              >
                {loadingMode ? 'Syncing…' : 'Refresh'}
              </button>
            )}

            {onClose && !isFullScreen && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close route map"
                style={{
                  background: 'var(--ql-surface)',
                  border: '1px solid var(--ql-border-strong)',
                  color: 'var(--ql-ink)',
                  borderRadius: '10px',
                  padding: '7px 12px',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  boxShadow: '0 2px 8px rgba(15, 23, 42, 0.12)',
                }}
              >
                Close
              </button>
            )}
          </div>
        </div>

        {/* Floating Bottom Google Maps-Style Route Bar */}
        <div
          style={{
            position: 'absolute',
            left: '12px',
            right: '12px',
            bottom: '12px',
            zIndex: 420,
            background: 'var(--ql-surface)',
            border: '1px solid var(--ql-border)',
            borderRadius: '14px',
            padding: '12px 16px',
            boxShadow: '0 8px 24px rgba(15, 23, 42, 0.20)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '12px',
          }}
        >
          {/* Distance & ETA */}
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '20px', fontWeight: 800, color: 'var(--ql-teal-ink)' }}>
              {routeInfo.etaLabel}
            </span>
            <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--ql-ink-muted)' }}>
              ({routeInfo.distanceLabel})
            </span>
            <span
              style={{
                fontSize: '12px',
                fontWeight: 600,
                color: 'var(--ql-ink-subtle)',
                background: 'var(--ql-surface-subtle)',
                padding: '2px 8px',
                borderRadius: '6px',
              }}
            >
              {routeInfo.source === 'fallback' ? 'Direct est.' : 'Live path'}
            </span>
          </div>

          {/* Walk / Bike / Drive Mode Toggle */}
          {onChangeMode && (
            <div
              role="group"
              aria-label="Travel mode"
              style={{
                display: 'inline-flex',
                background: 'var(--ql-surface-subtle)',
                padding: '3px',
                borderRadius: '10px',
                gap: '3px',
              }}
            >
              {[
                { id: 'walking', label: 'Walk' },
                { id: 'bike', label: 'Bike' },
                { id: 'driving', label: 'Drive' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  disabled={loadingMode}
                  aria-pressed={activeMode === m.id}
                  onClick={() => onChangeMode(m.id)}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '8px',
                    border: 'none',
                    background: activeMode === m.id ? '#0f766e' : 'transparent',
                    color: activeMode === m.id ? '#ffffff' : 'var(--ql-ink-muted)',
                    fontSize: '13px',
                    fontWeight: 700,
                    cursor: loadingMode ? 'wait' : 'pointer',
                  }}
                >
                  {m.label}
                </button>
              ))}
            </div>
          )}

          {/* Primary Google Maps CTA + Collapsed Secondary Steps Toggle */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {cleanedSteps.length > 0 && (
              <button
                type="button"
                aria-expanded={showSteps}
                onClick={() => setShowSteps((prev) => !prev)}
                className="ql-btn-secondary"
                style={{ padding: '8px 13px', fontSize: '13px' }}
              >
                {showSteps ? 'Hide steps' : 'Steps'}
              </button>
            )}

            {gmapsUrl && (
              <a
                href={gmapsUrl}
                target="_blank"
                rel="noreferrer"
                className="ql-btn-primary"
                style={{
                  padding: '8px 16px',
                  fontSize: '13.5px',
                  textDecoration: 'none',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                Open in Google Maps ↗
              </a>
            )}
          </div>
        </div>
      </div>

      {/* Optional Collapsed Steps Drawer (Hidden by default) */}
      {showSteps && cleanedSteps.length > 0 && (
        <div
          style={{
            borderTop: '1px solid var(--ql-border)',
            background: 'var(--ql-surface-subtle)',
            padding: '12px 18px',
            maxHeight: '180px',
            overflowY: 'auto',
          }}
        >
          <ol
            style={{
              margin: 0,
              paddingLeft: '20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
            }}
          >
            {cleanedSteps.map((s, idx) => (
              <li key={idx} style={{ fontSize: '13.5px', color: 'var(--ql-ink)', lineHeight: 1.4 }}>
                <span>{s.instruction}</span>
                {s.dist && <span style={{ color: 'var(--ql-ink-subtle)' }}> — {s.dist}</span>}
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
