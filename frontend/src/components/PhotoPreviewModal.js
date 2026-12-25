import React, { useEffect, useState } from 'react';
import { formatDistance } from '../utils/locationHelper';
import { buildRestroomFallbackSvg, getWashroomPreviewSrc } from '../utils/washroomImages';

export default function PhotoPreviewModal({
  restroom,
  onClose,
  onBookToken,
  onShowRoute,
}) {
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);

  useEffect(() => {
    setActivePhotoIdx(0);
  }, [restroom?.id]);

  if (!restroom) return null;

  const status = restroom.status || 'Open';
  const isClosed = status === 'Temporarily Closed';
  const slots = restroom.liveSlots || restroom.slots || { men: 0, ladies: 0, child: 0 };
  const queue = restroom.queueSummary || { pending_count: 0, estimated_wait_mins: 0 };
  const facilities = Array.isArray(restroom.facilities) && restroom.facilities.length > 0
    ? restroom.facilities
    : Array.isArray(restroom.amenities) && restroom.amenities.length > 0
    ? restroom.amenities
    : ['Sanitizer', 'Clean Water', 'Tissue'];
  const distanceLabel = typeof restroom.distanceKm === 'number' ? formatDistance(restroom.distanceKm) : null;

  const rawGallery = Array.isArray(restroom.images) && restroom.images.length > 0
    ? restroom.images
    : restroom.image
    ? [restroom.image]
    : [];
  const gatePhotoSrc = restroom.gateImage ? getWashroomPreviewSrc(restroom.gateImage, restroom.name) : null;
  const gallerySrcs = [
    ...(gatePhotoSrc ? [{ src: gatePhotoSrc, label: 'Main Gate Landmark' }] : []),
    ...rawGallery
      .map((img, i) => ({ src: getWashroomPreviewSrc(img, restroom.name), label: `Washroom ${i + 1}` }))
      .filter((x) => Boolean(x.src)),
  ];
  const currentImgSrc =
    gallerySrcs[activePhotoIdx]?.src || getWashroomPreviewSrc(restroom.image, restroom.name);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="photo-preview-title"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.55)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        zIndex: 85,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: '#ffffff',
          borderRadius: '18px',
          maxWidth: '620px',
          width: '100%',
          maxHeight: '92vh',
          overflowY: 'auto',
          border: '1px solid #e2e8f0',
          boxShadow: '0 20px 44px rgba(15, 23, 42, 0.22)',
        }}
      >
        <div style={{ position: 'relative', background: '#f1f5f9' }}>
          <img
            src={currentImgSrc}
            alt={restroom.name}
            onError={(e) => {
              e.currentTarget.onerror = null;
              e.currentTarget.src = buildRestroomFallbackSvg(restroom.name);
            }}
            style={{ width: '100%', height: '260px', objectFit: 'cover', display: 'block' }}
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close photo preview"
            style={{
              position: 'absolute',
              top: '12px',
              right: '12px',
              width: '34px',
              height: '34px',
              borderRadius: '8px',
              border: '1px solid #e2e8f0',
              background: '#ffffff',
              color: '#0f172a',
              fontSize: '15px',
              fontWeight: 700,
            }}
          >
            ✕
          </button>

          <div
            style={{
              position: 'absolute',
              bottom: '12px',
              left: '12px',
              display: 'flex',
              gap: '8px',
              flexWrap: 'wrap',
            }}
          >
            <span
              style={{
                background: '#ffffff',
                color: '#0f172a',
                padding: '4px 10px',
                borderRadius: '8px',
                fontSize: '12.5px',
                fontWeight: 700,
              }}
            >
              ★ {(restroom.hygieneRating ?? 4.8).toFixed(1)}
            </span>
            {distanceLabel && (
              <span
                style={{
                  background: '#0f766e',
                  color: '#ffffff',
                  padding: '4px 10px',
                  borderRadius: '8px',
                  fontSize: '12.5px',
                  fontWeight: 700,
                }}
              >
                {distanceLabel} · {restroom.walkMins} min walk
              </span>
            )}
          </div>
        </div>

        {/* Multi-Photo & Gate Landmark Thumbnail Strip */}
        {gallerySrcs.length > 1 && (
          <div
            style={{
              display: 'flex',
              gap: '8px',
              padding: '10px 20px 0',
              overflowX: 'auto',
            }}
          >
            {gallerySrcs.map((item, idx) => (
              <button
                key={`${item.src}-${idx}`}
                type="button"
                onClick={() => setActivePhotoIdx(idx)}
                style={{
                  padding: 0,
                  borderRadius: '8px',
                  overflow: 'hidden',
                  border: activePhotoIdx === idx ? '2px solid #0f766e' : '1px solid var(--ql-border-strong)',
                  width: '84px',
                  height: '56px',
                  flexShrink: 0,
                  position: 'relative',
                }}
              >
                <img
                  src={item.src}
                  alt={item.label}
                  style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                />
                {item.label === 'Main Gate Landmark' && (
                  <span
                    style={{
                      position: 'absolute',
                      bottom: 0,
                      left: 0,
                      right: 0,
                      background: 'rgba(15, 23, 42, 0.78)',
                      color: '#fff',
                      fontSize: '9.5px',
                      fontWeight: 700,
                      padding: '1px 3px',
                    }}
                  >
                    Gate
                  </span>
                )}
              </button>
            ))}
          </div>
        )}

        <div style={{ padding: '18px 20px 20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px', flexWrap: 'wrap' }}>
            <div>
              <h3 id="photo-preview-title" style={{ margin: '0 0 4px', fontSize: '20px', fontWeight: 700, color: '#0f172a' }}>
                {restroom.name}
              </h3>
              <p style={{ margin: 0, fontSize: '14px', color: '#475569' }}>
                {restroom.area || restroom.address} ·{' '}
                <strong>{Number(restroom.baseFee) === 0 ? 'Free' : `₹${restroom.baseFee}`}</strong> ·{' '}
                <span>{restroom.timings || 'Open 24 Hours'}</span>
              </p>
            </div>
            <span
              style={{
                padding: '4px 10px',
                borderRadius: '8px',
                fontSize: '12.5px',
                fontWeight: 700,
                background: status === 'Open' ? '#ecfdf5' : isClosed ? '#fef2f2' : '#fffbeb',
                color: status === 'Open' ? '#0f766e' : isClosed ? '#991b1b' : '#b45309',
              }}
            >
              {status}
            </span>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
              gap: '10px',
              margin: '14px 0',
            }}
          >
            <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '10px' }}>
              <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b' }}>QUEUE</div>
              <div style={{ fontSize: '14px', fontWeight: 700, color: queue.pending_count > 0 ? '#b45309' : '#0f766e', marginTop: '2px' }}>
                {queue.pending_count === 0 ? 'No wait' : `${queue.pending_count} (~${queue.estimated_wait_mins}m)`}
              </div>
            </div>
            <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '10px' }}>
              <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b' }}>STALLS</div>
              <div style={{ fontSize: '14px', fontWeight: 700, color: '#0f172a', marginTop: '2px' }}>
                M:{slots.men} · L:{slots.ladies} · C:{slots.child}
              </div>
            </div>
            <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '10px' }}>
              <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b' }}>ACCESS</div>
              <div style={{ fontSize: '14px', fontWeight: 700, color: '#0f172a', marginTop: '2px' }}>
                {restroom.isAccessible !== false ? 'Step-free' : 'Standard'}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '18px' }}>
            <span
              style={{
                background: '#ecfdf5',
                color: '#0f766e',
                border: '1px solid #a7f3d0',
                padding: '4px 10px',
                borderRadius: '8px',
                fontSize: '12px',
                fontWeight: 600,
              }}
            >
              {restroom.hygiene || 'Sanitized'}
            </span>
            {facilities.map((am) => (
              <span
                key={am}
                style={{
                  background: '#f8fafc',
                  color: '#475569',
                  border: '1px solid #e2e8f0',
                  padding: '4px 10px',
                  borderRadius: '8px',
                  fontSize: '12px',
                  fontWeight: 500,
                }}
              >
                {am}
              </span>
            ))}
          </div>

          <div style={{ display: 'flex', gap: '10px' }}>
            <button
              type="button"
              disabled={isClosed}
              onClick={() => {
                onClose();
                if (onBookToken) onBookToken(restroom);
              }}
              className="ql-btn-primary"
              style={{ flex: 1, padding: '11px 16px', fontSize: '14.5px' }}
            >
              {isClosed ? 'Closed' : 'Book token'}
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                if (onShowRoute) onShowRoute(restroom);
              }}
              className="ql-btn-secondary"
              style={{ flex: 1, padding: '11px 16px', fontSize: '14.5px' }}
            >
              View route
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
