import React from 'react';
import { formatDistance } from '../utils/locationHelper';
import { buildRestroomFallbackSvg, getWashroomPreviewSrc } from '../utils/washroomImages';

export default function PlaceCard({
  restroom,
  loadingRoute = false,
  isBookedActive = false,
  onBookToken,
  onShowRoute,
  onPreviewPhoto,
}) {
  const status = restroom.status || 'Open';
  const isClosed = status === 'Temporarily Closed';
  const isOpen = status === 'Open';

  const statusStyle = isOpen
    ? { background: 'var(--ql-mint-tint)', color: 'var(--ql-teal-ink)', border: '1px solid var(--ql-mint-border)' }
    : isClosed
    ? { background: 'var(--ql-danger-bg)', color: 'var(--ql-danger-ink)', border: '1px solid var(--ql-danger-border)' }
    : { background: 'var(--ql-amber-bg)', color: 'var(--ql-amber-ink)', border: '1px solid var(--ql-amber-border)' };

  const distanceLabel =
    typeof restroom.distanceKm === 'number' ? formatDistance(restroom.distanceKm) : null;

  const slots = restroom.liveSlots || restroom.slots || { men: 0, ladies: 0, child: 0 };
  const queue = restroom.queueSummary || { pending_count: 0, estimated_wait_mins: 0 };
  const rating = Number(restroom.hygieneRating ?? 4.8).toFixed(1);
  const reviewCount = Number(restroom.reviewCount ?? 0);
  const photoCount = Array.isArray(restroom.images) ? restroom.images.length : 0;
  const imgSrc = getWashroomPreviewSrc(restroom.image, restroom.name);

  return (
    <article
      className="ql-card"
      style={{
        overflow: 'hidden',
        border: isBookedActive ? '2px solid #0f766e' : '1px solid var(--ql-border)',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
      }}
    >
      <div>
        <div style={{ position: 'relative', background: 'var(--ql-surface-subtle)' }}>
          <img
            src={imgSrc}
            alt={restroom.name}
            onClick={() => onPreviewPhoto && onPreviewPhoto(restroom)}
            onError={(e) => {
              e.currentTarget.onerror = null;
              e.currentTarget.src = buildRestroomFallbackSvg(restroom.name);
            }}
            style={{
              width: '100%',
              height: '180px',
              objectFit: 'cover',
              display: 'block',
              cursor: onPreviewPhoto ? 'pointer' : 'default',
            }}
          />

          <span
            style={{
              position: 'absolute',
              top: '10px',
              left: '10px',
              background: 'var(--ql-surface)',
              color: 'var(--ql-ink)',
              border: '1px solid var(--ql-border)',
              padding: '3px 9px',
              borderRadius: '8px',
              fontSize: '12.5px',
              fontWeight: 700,
            }}
          >
            ★ {rating}{reviewCount > 0 ? ` (${reviewCount})` : ''}
          </span>

          {onPreviewPhoto && (
            <button
              type="button"
              onClick={() => onPreviewPhoto(restroom)}
              aria-label={`Inspect photos and details for ${restroom.name}`}
              style={{
                position: 'absolute',
                top: '10px',
                right: '10px',
                background: 'rgba(15, 23, 42, 0.8)',
                color: '#ffffff',
                border: 'none',
                padding: '4px 10px',
                borderRadius: '8px',
                fontSize: '12px',
                fontWeight: 600,
              }}
            >
              {photoCount > 1 ? `${photoCount} Photos` : 'Photo'}
            </button>
          )}

          {distanceLabel && (
            <span
              style={{
                position: 'absolute',
                bottom: '10px',
                left: '10px',
                background: 'rgba(15, 23, 42, 0.84)',
                color: '#ffffff',
                padding: '4px 10px',
                borderRadius: '8px',
                fontSize: '12px',
                fontWeight: 600,
              }}
            >
              {distanceLabel} · {restroom.walkMins} min walk
            </span>
          )}
        </div>

        <div style={{ padding: '16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
            <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: 'var(--ql-ink)', lineHeight: 1.25 }}>
              {restroom.name}
            </h3>
            <span
              style={{
                padding: '3px 9px',
                borderRadius: '8px',
                fontSize: '11.5px',
                fontWeight: 700,
                whiteSpace: 'nowrap',
                ...statusStyle,
              }}
            >
              {status}
            </span>
          </div>

          <p style={{ margin: '5px 0 10px', fontSize: '14px', color: 'var(--ql-ink-muted)' }}>
            {restroom.area || restroom.address || 'Nearby'} ·{' '}
            <strong style={{ color: 'var(--ql-ink)' }}>
              {Number(restroom.baseFee) === 0 ? 'Free' : `₹${restroom.baseFee}`}
            </strong>
          </p>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '12px' }}>
            <span
              style={{
                background: 'var(--ql-mint-tint)',
                color: 'var(--ql-teal-ink)',
                border: '1px solid var(--ql-mint-border)',
                padding: '3px 9px',
                borderRadius: '8px',
                fontSize: '12px',
                fontWeight: 600,
              }}
            >
              {restroom.hygiene || 'Sanitized'}
            </span>

            {restroom.isAccessible !== false && (
              <span
                className="ql-surface-subtle"
                style={{
                  color: 'var(--ql-ink-muted)',
                  padding: '3px 9px',
                  borderRadius: '8px',
                  fontSize: '12px',
                  fontWeight: 600,
                }}
              >
                Accessible
              </span>
            )}

            {restroom.feedback_offer?.enabled && (
              <span
                title={restroom.feedback_offer.title || 'Offer unlocked after feedback'}
                style={{
                  background: 'rgba(245, 158, 11, 0.14)',
                  color: '#b45309',
                  border: '1px solid rgba(245, 158, 11, 0.35)',
                  padding: '3px 9px',
                  borderRadius: '8px',
                  fontSize: '12px',
                  fontWeight: 700,
                }}
              >
                🎁 Offer after feedback
              </span>
            )}

            <span
              className="ql-surface-subtle"
              style={{
                color: 'var(--ql-teal-ink)',
                padding: '3px 9px',
                borderRadius: '8px',
                fontSize: '12px',
                fontWeight: 600,
              }}
            >
              Men: {restroom.slots?.men ?? 2} Free · Ladies: {restroom.slots?.ladies ?? 2} Free
              {Number(restroom.queue_summary?.estimated_wait_mins || 0) > 0
                ? ` · ~${restroom.queue_summary.estimated_wait_mins} min wait`
                : ''}
            </span>

            {queue.pending_count > 0 ? (
              <span
                style={{
                  background: 'var(--ql-amber-bg)',
                  color: 'var(--ql-amber-ink)',
                  border: '1px solid var(--ql-amber-border)',
                  padding: '3px 9px',
                  borderRadius: '8px',
                  fontSize: '12px',
                  fontWeight: 700,
                }}
              >
                Queue: {queue.pending_count} (~{queue.estimated_wait_mins}m)
              </span>
            ) : (
              <span
                style={{
                  background: 'var(--ql-mint-tint)',
                  color: 'var(--ql-teal-ink)',
                  border: '1px solid var(--ql-mint-border)',
                  padding: '3px 9px',
                  borderRadius: '8px',
                  fontSize: '12px',
                  fontWeight: 600,
                }}
              >
                No wait
              </span>
            )}
          </div>

          <div
            className="ql-surface-subtle"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, 1fr)',
              gap: '6px',
              borderRadius: '10px',
              padding: '8px',
              marginBottom: '14px',
              textAlign: 'center',
              fontSize: '13px',
              color: 'var(--ql-ink-muted)',
            }}
          >
            <div>Men <strong style={{ color: 'var(--ql-ink)' }}>{slots.men}</strong></div>
            <div>Ladies <strong style={{ color: 'var(--ql-ink)' }}>{slots.ladies}</strong></div>
            <div>Child <strong style={{ color: 'var(--ql-ink)' }}>{slots.child}</strong></div>
          </div>

          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              disabled={isClosed}
              onClick={() => onBookToken && onBookToken(restroom)}
              className="ql-btn-primary"
              style={{
                flex: 1,
                padding: '10px 12px',
                fontSize: '14px',
                background: isClosed ? '#cbd5e1' : undefined,
                borderColor: isClosed ? '#cbd5e1' : undefined,
                color: isClosed ? '#475569' : '#ffffff',
              }}
            >
              {isClosed ? 'Closed' : 'Book token'}
            </button>

            <button
              type="button"
              disabled={loadingRoute}
              onClick={() => onShowRoute && onShowRoute(restroom)}
              className="ql-btn-secondary"
              style={{
                padding: '10px 14px',
                fontSize: '14px',
                cursor: loadingRoute ? 'wait' : 'pointer',
              }}
            >
              {loadingRoute ? 'Loading…' : 'Route'}
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
