import React, { useMemo, useState } from 'react';
import { arriveToken, extendTokenSession, resolveMediaUrl } from '../services/api';
import { loadCachedRewards } from '../utils/offlinePassCache';

const STATUS_STYLES = {
  APPROVED: { bg: 'var(--ql-mint-tint)', color: 'var(--ql-teal-ink)', border: 'var(--ql-mint-border)', label: 'APPROVED' },
  ON_THE_WAY: { bg: 'var(--ql-amber-bg)', color: 'var(--ql-amber-ink)', border: 'var(--ql-amber-border)', label: 'ON THE WAY' },
  ARRIVED: { bg: 'var(--ql-mint-tint)', color: 'var(--ql-teal-ink)', border: 'var(--ql-mint-border)', label: 'ARRIVED' },
  WAITLISTED: { bg: 'var(--ql-amber-bg)', color: 'var(--ql-amber-ink)', border: 'var(--ql-amber-border)', label: 'WAITLISTED' },
  CHECKED_IN: { bg: 'var(--ql-mint-tint)', color: 'var(--ql-teal-ink)', border: 'var(--ql-mint-border)', label: 'CHECKED IN' },
  COMPLETED: { bg: 'var(--ql-mint-tint)', color: 'var(--ql-teal-ink)', border: 'var(--ql-mint-border)', label: 'COMPLETED' },
  PENDING: { bg: 'var(--ql-amber-bg)', color: 'var(--ql-amber-ink)', border: 'var(--ql-amber-border)', label: 'PENDING' },
  EXPIRED: { bg: 'var(--ql-surface-subtle)', color: 'var(--ql-ink-muted)', border: 'var(--ql-border)', label: 'EXPIRED' },
  REJECTED: { bg: 'var(--ql-danger-bg)', color: 'var(--ql-danger-ink)', border: 'var(--ql-danger-border)', label: 'REJECTED' },
  LOCAL: { bg: 'var(--ql-amber-bg)', color: 'var(--ql-amber-ink)', border: 'var(--ql-amber-border)', label: 'SAVED PASS' },
};

const formatHistoryTime = (iso) => {
  if (!iso) return 'Now';
  try {
    const dt = new Date(iso);
    return dt.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch (_err) {
    return 'Recent';
  }
};

export default function UserDashboardOverview({
  currentUser,
  washrooms = [],
  filteredCount = 0,
  activeToken = null,
  bookingHistory = [],
  loadingHistory = false,
  remainingLabel = null,
  isOffline = false,
  completingVisit = false,
  onShowTokenRoute,
  onCompleteVisit,
  onRateBooking,
  onDismissActiveToken,
  onSelectHotelForRoute,
  onOpenLogin,
  onRefreshHistory,
}) {
  const [selectedQueueHotelId, setSelectedQueueHotelId] = useState('');

  const effectiveQueueHotel = useMemo(() => {
    if (!washrooms.length) return null;
    if (selectedQueueHotelId) {
      const found = washrooms.find((w) => w.id === selectedQueueHotelId);
      if (found) return found;
    }
    if (activeToken?.restroomId) {
      const activeMatch = washrooms.find((w) => w.id === activeToken.restroomId);
      if (activeMatch) return activeMatch;
    }
    return washrooms[0];
  }, [washrooms, selectedQueueHotelId, activeToken]);

  const openVerifiedCount = useMemo(
    () => washrooms.filter((w) => w.status === 'Open').length,
    [washrooms]
  );

  const avgHygieneRating = useMemo(() => {
    if (!washrooms.length) return '4.8';
    const sum = washrooms.reduce((acc, w) => acc + Number(w.hygieneRating ?? 4.8), 0);
    return (sum / washrooms.length).toFixed(1);
  }, [washrooms]);

  const [rightTab, setRightTab] = useState('bookings');
  const [copiedRewardCode, setCopiedRewardCode] = useState('');
  const [tokenActionMsg, setTokenActionMsg] = useState('');
  const [tokenActionBusy, setTokenActionBusy] = useState(false);
  const rewards = loadCachedRewards();

  const activeBookingsCount = useMemo(() => {
    const activeStatuses = new Set(['PENDING', 'APPROVED', 'CHECKED_IN', 'LOCAL']);
    const fromHistory = bookingHistory.filter((b) => activeStatuses.has(String(b.status || '').toUpperCase())).length;
    if (activeToken && activeStatuses.has(String(activeToken.status || '').toUpperCase())) {
      const alreadyCounted = bookingHistory.some((b) => b.token_id && b.token_id === activeToken.id);
      return alreadyCounted ? fromHistory : fromHistory + 1;
    }
    return fromHistory;
  }, [bookingHistory, activeToken]);

  const totalHistoryCount = useMemo(() => {
    if (!activeToken) return bookingHistory.length;
    const exists = bookingHistory.some((b) => b.token_id && b.token_id === activeToken.id);
    return exists ? bookingHistory.length : bookingHistory.length + 1;
  }, [bookingHistory, activeToken]);

  const mergedHistory = useMemo(() => {
    const list = [...bookingHistory];
    if (activeToken && !list.some((b) => b.token_id && b.token_id === activeToken.id)) {
      list.unshift({
        token_id: activeToken.id || `local-${activeToken.code}`,
        token_code: activeToken.code,
        restroom_id: activeToken.restroomId,
        restroom_name: activeToken.washroomName,
        restroom_address: activeToken.area,
        status: activeToken.status,
        has_feedback: activeToken.hasFeedback,
        manager_note: activeToken.managerNote,
        created_at: new Date().toISOString(),
      });
    }
    return list.slice(0, 6);
  }, [bookingHistory, activeToken]);

  const queueSummary = effectiveQueueHotel?.queueSummary || {
    pending_count: 0,
    approved_recent_count: 0,
    estimated_wait_mins: 0,
  };

  const activeGateUrl = activeToken?.gateImage ? resolveMediaUrl(activeToken.gateImage) : null;
  const activeStatusUpper = String(activeToken?.status || '').toUpperCase();
  const showCountdown =
    activeToken &&
    (activeStatusUpper === 'PENDING' || activeStatusUpper === 'APPROVED' || activeStatusUpper === 'LOCAL') &&
    !activeToken.checkedInAt &&
    remainingLabel;

  return (
    <section id="user-dashboard" aria-labelledby="user-dashboard-heading" style={{ marginBottom: '24px' }}>
      {/* Header Row */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '10px',
          marginBottom: '12px',
        }}
      >
        <h2 id="user-dashboard-heading" style={{ margin: 0, fontSize: '20px', fontWeight: 700, color: 'var(--ql-ink)' }}>
          {currentUser ? `${currentUser.name || currentUser.username} · Overview` : 'Overview'}
        </h2>

        <div style={{ display: 'flex', gap: '8px' }}>
          {currentUser && onRefreshHistory && (
            <button
              type="button"
              onClick={onRefreshHistory}
              className="ql-btn-secondary"
              style={{ padding: '7px 12px', fontSize: '13px' }}
            >
              Sync tokens
            </button>
          )}
          {!currentUser && onOpenLogin && (
            <button
              type="button"
              onClick={onOpenLogin}
              className="ql-btn-secondary"
              style={{ padding: '7px 12px', fontSize: '13px' }}
            >
              Sign in for history
            </button>
          )}
        </div>
      </div>

      {/* 4 Crisp Stat Cards */}
      <div className="ql-stats-grid" style={{ marginBottom: '16px' }}>
        <div className="ql-card" style={{ padding: '16px' }}>
          <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--ql-ink-subtle)', textTransform: 'uppercase' }}>
            Bookings
          </div>
          <div style={{ fontSize: '26px', fontWeight: 800, color: 'var(--ql-ink)', marginTop: '4px' }}>
            {activeBookingsCount}{' '}
            <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--ql-ink-subtle)' }}>
              active · {totalHistoryCount} total
            </span>
          </div>
          <div style={{ fontSize: '13px', color: 'var(--ql-ink-muted)', marginTop: '4px' }}>
            {activeToken ? `${activeToken.code} · ${activeToken.status}` : 'None active'}
          </div>
        </div>

        <div className="ql-card" style={{ padding: '16px' }}>
          <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--ql-ink-subtle)', textTransform: 'uppercase' }}>
            Verified Open
          </div>
          <div style={{ fontSize: '26px', fontWeight: 800, color: 'var(--ql-teal-ink)', marginTop: '4px' }}>
            {openVerifiedCount}{' '}
            <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--ql-ink-subtle)' }}>spots</span>
          </div>
          <div style={{ fontSize: '13px', color: 'var(--ql-ink-muted)', marginTop: '4px' }}>
            {filteredCount} matching filters
          </div>
        </div>

        <div className="ql-card" style={{ padding: '16px' }}>
          <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--ql-ink-subtle)', textTransform: 'uppercase' }}>
            Hygiene Rating
          </div>
          <div style={{ fontSize: '26px', fontWeight: 800, color: 'var(--ql-ink)', marginTop: '4px' }}>
            {avgHygieneRating}{' '}
            <span style={{ fontSize: '14px', fontWeight: 700, color: 'var(--ql-teal-ink)' }}>★ / 5.0</span>
          </div>
          <div style={{ fontSize: '13px', color: 'var(--ql-ink-muted)', marginTop: '4px' }}>
            Partner washroom avg
          </div>
        </div>

        <div className="ql-card" style={{ padding: '16px' }}>
          <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--ql-ink-subtle)', textTransform: 'uppercase' }}>
            Queue Wait
          </div>
          <div
            style={{
              fontSize: '26px',
              fontWeight: 800,
              color: queueSummary.pending_count > 0 ? 'var(--ql-amber-ink)' : 'var(--ql-teal-ink)',
              marginTop: '4px',
            }}
          >
            {queueSummary.pending_count === 0 ? '0 min' : `~${queueSummary.estimated_wait_mins} min`}
          </div>
          <div style={{ fontSize: '13px', color: 'var(--ql-ink-muted)', marginTop: '4px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {effectiveQueueHotel ? effectiveQueueHotel.name : 'Select hotel'}
          </div>
        </div>
      </div>

      {/* Active Token Pass (with Countdown, Gate Landmark Photo, and Offline Cached Badge) */}
      {activeToken && (
        <div
          role="status"
          className="ql-card"
          style={{
            padding: '16px 18px',
            marginBottom: '16px',
            border:
              activeStatusUpper === 'APPROVED' || activeStatusUpper === 'CHECKED_IN' || activeStatusUpper === 'COMPLETED'
                ? '1.5px solid #0f766e'
                : activeStatusUpper === 'REJECTED' || activeStatusUpper === 'EXPIRED'
                ? '1.5px solid var(--ql-danger-border)'
                : '1.5px solid var(--ql-amber-border)',
            background:
              activeStatusUpper === 'APPROVED' || activeStatusUpper === 'CHECKED_IN' || activeStatusUpper === 'COMPLETED'
                ? 'var(--ql-mint-tint)'
                : activeStatusUpper === 'REJECTED' || activeStatusUpper === 'EXPIRED'
                ? 'var(--ql-danger-bg)'
                : 'var(--ql-amber-bg)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '14px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flex: '1 1 320px', minWidth: 0 }}>
            {activeGateUrl && (
              <div style={{ flexShrink: 0, textAlign: 'center' }}>
                <img
                  src={activeGateUrl}
                  alt={`Main entrance of ${activeToken.washroomName}`}
                  style={{
                    width: '78px',
                    height: '78px',
                    borderRadius: '10px',
                    objectFit: 'cover',
                    border: '1.5px solid var(--ql-border-strong)',
                    display: 'block',
                  }}
                />
                <span style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--ql-ink-muted)' }}>
                  Gate Landmark
                </span>
              </div>
            )}

            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <strong style={{ fontSize: '18px', color: 'var(--ql-ink)' }}>{activeToken.code}</strong>

                {activeToken.verificationCode && activeToken.verificationCode !== activeToken.code && (
                  <span
                    style={{
                      background: 'var(--ql-surface)',
                      color: 'var(--ql-ink-muted)',
                      border: '1px solid var(--ql-border)',
                      padding: '2px 8px',
                      borderRadius: '6px',
                      fontSize: '11.5px',
                      fontWeight: 700,
                    }}
                  >
                    PIN {activeToken.verificationCode}
                  </span>
                )}

                <span
                  style={{
                    background: 'var(--ql-surface)',
                    color: (STATUS_STYLES[activeStatusUpper] || STATUS_STYLES.PENDING).color,
                    border: `1px solid ${(STATUS_STYLES[activeStatusUpper] || STATUS_STYLES.PENDING).border}`,
                    padding: '2px 9px',
                    borderRadius: '6px',
                    fontSize: '12px',
                    fontWeight: 700,
                  }}
                >
                  {activeToken.status}
                </span>

                {showCountdown && (
                  <span
                    style={{
                      background: 'var(--ql-surface)',
                      color: 'var(--ql-amber-ink)',
                      border: '1px solid var(--ql-amber-border)',
                      padding: '2px 9px',
                      borderRadius: '6px',
                      fontSize: '12px',
                      fontWeight: 800,
                    }}
                  >
                    ⏱ {remainingLabel}
                  </span>
                )}

                {(isOffline || activeToken.fromOfflineCache) && (
                  <span
                    style={{
                      background: 'var(--ql-surface)',
                      color: 'var(--ql-ink)',
                      border: '1px solid var(--ql-border-strong)',
                      padding: '2px 9px',
                      borderRadius: '6px',
                      fontSize: '11.5px',
                      fontWeight: 700,
                    }}
                  >
                    Offline Mode — Saved Pass
                  </span>
                )}
              </div>

              <div style={{ fontSize: '14.5px', color: 'var(--ql-ink)', marginTop: '4px', fontWeight: 700 }}>
                {activeToken.washroomName}
                {activeToken.area ? (
                  <span style={{ fontWeight: 500, color: 'var(--ql-ink-muted)' }}> · {activeToken.area}</span>
                ) : null}
              </div>

              <div style={{ fontSize: '13px', color: 'var(--ql-ink-muted)', marginTop: '2px' }}>
                {activeToken.serviceLabel || 'Washroom'} · ₹{activeToken.totalFee ?? 10}
                {activeToken.queuePosition ? ` · Queue #${activeToken.queuePosition}` : ''}
                {activeToken.managerNote ? ` · ${activeToken.managerNote}` : ''}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {onShowTokenRoute && (
              <button
                type="button"
                onClick={() => onShowTokenRoute(activeToken)}
                className="ql-btn-primary"
                style={{ padding: '8px 14px', fontSize: '13.5px' }}
              >
                Route on map
              </button>
            )}

            {activeToken.id && activeStatusUpper === 'ON_THE_WAY' && (
              <button
                type="button"
                disabled={tokenActionBusy}
                onClick={async () => {
                  setTokenActionBusy(true);
                  setTokenActionMsg('');
                  try {
                    const res = await arriveToken(activeToken.id);
                    setTokenActionMsg(res?.message || 'Marked as Arrived!');
                  } catch (err) {
                    setTokenActionMsg(err?.response?.data?.detail || 'Could not update arrival.');
                  } finally {
                    setTokenActionBusy(false);
                  }
                }}
                className="ql-btn-primary"
                style={{ padding: '8px 13px', fontSize: '13px' }}
              >
                {tokenActionBusy ? 'Updating…' : "I've Arrived"}
              </button>
            )}

            {activeToken.id && activeStatusUpper === 'CHECKED_IN' && !activeToken.grace_extended && (
              <button
                type="button"
                disabled={tokenActionBusy}
                onClick={async () => {
                  setTokenActionBusy(true);
                  setTokenActionMsg('');
                  try {
                    const res = await extendTokenSession(activeToken.id);
                    setTokenActionMsg(res?.message || 'Session extended!');
                  } catch (err) {
                    setTokenActionMsg(err?.response?.data?.detail || 'Could not extend session.');
                  } finally {
                    setTokenActionBusy(false);
                  }
                }}
                className="ql-btn-secondary"
                style={{ padding: '8px 13px', fontSize: '13px' }}
              >
                {tokenActionBusy ? '…' : '+5 Min Extra'}
              </button>
            )}

            {tokenActionMsg && (
              <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--ql-teal-ink)' }}>
                {tokenActionMsg}
              </span>
            )}

            {activeToken.id &&
              (activeStatusUpper === 'PENDING' || activeStatusUpper === 'APPROVED' || activeStatusUpper === 'CHECKED_IN') &&
              onCompleteVisit && (
                <button
                  type="button"
                  disabled={completingVisit}
                  onClick={() => onCompleteVisit(activeToken)}
                  className="ql-btn-secondary"
                  style={{ padding: '8px 13px', fontSize: '13px' }}
                >
                  {completingVisit ? 'Saving…' : 'Complete & Rate'}
                </button>
              )}

            {activeStatusUpper === 'COMPLETED' && !activeToken.hasFeedback && onRateBooking && (
              <button
                type="button"
                onClick={() =>
                  onRateBooking({
                    restroomId: activeToken.restroomId,
                    restroomName: activeToken.washroomName,
                    tokenId: activeToken.id,
                    tokenCode: activeToken.code,
                  })
                }
                className="ql-btn-primary"
                style={{ padding: '8px 14px', fontSize: '13.5px' }}
              >
                Rate Visit ★
              </button>
            )}

            {onDismissActiveToken && (
              <button
                type="button"
                onClick={onDismissActiveToken}
                className="ql-btn-secondary"
                style={{ padding: '8px 12px', fontSize: '13px' }}
              >
                Dismiss
              </button>
            )}
          </div>
        </div>
      )}

      {/* Per-Hotel Isolated Queue & Booking History */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
          gap: '16px',
        }}
      >
        <div className="ql-card" style={{ padding: '18px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--ql-ink)' }}>
              Hotel Queue Status
            </h3>
            <span
              style={{
                background: 'var(--ql-mint-tint)',
                color: 'var(--ql-teal-ink)',
                border: '1px solid var(--ql-mint-border)',
                padding: '2px 8px',
                borderRadius: '6px',
                fontSize: '11.5px',
                fontWeight: 700,
              }}
            >
              Isolated per hotel
            </span>
          </div>

          {washrooms.length > 0 && (
            <select
              aria-label="Select hotel to inspect queue"
              value={effectiveQueueHotel?.id || ''}
              onChange={(e) => setSelectedQueueHotelId(e.target.value)}
              style={{
                width: '100%',
                padding: '9px 12px',
                borderRadius: '10px',
                border: '1px solid var(--ql-border-strong)',
                background: 'var(--ql-surface)',
                fontSize: '14px',
                fontWeight: 600,
                color: 'var(--ql-ink)',
                marginBottom: '12px',
              }}
            >
              {washrooms.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({w.city})
                </option>
              ))}
            </select>
          )}

          {effectiveQueueHotel && (
            <div
              className="ql-surface-subtle"
              style={{
                borderRadius: '10px',
                padding: '12px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '10px',
                flexWrap: 'wrap',
              }}
            >
              <div>
                <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--ql-ink)' }}>
                  {queueSummary.pending_count} waiting · ~{queueSummary.estimated_wait_mins}m wait
                </div>
                <div style={{ fontSize: '12.5px', color: 'var(--ql-ink-muted)', marginTop: '2px' }}>
                  {queueSummary.approved_recent_count || 0} active recently
                </div>
              </div>

              {onSelectHotelForRoute && (
                <button
                  type="button"
                  onClick={() => onSelectHotelForRoute(effectiveQueueHotel)}
                  className="ql-btn-secondary"
                  style={{ padding: '7px 12px', fontSize: '13px' }}
                >
                  Show route
                </button>
              )}
            </div>
          )}
        </div>

        <div className="ql-card" style={{ padding: '18px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', gap: '8px', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: '6px' }}>
              <button
                type="button"
                onClick={() => setRightTab('bookings')}
                className={rightTab === 'bookings' ? 'ql-btn-primary' : 'ql-btn-secondary'}
                style={{ padding: '5px 10px', fontSize: '12.5px' }}
              >
                Recent Bookings ({mergedHistory.length})
              </button>
              <button
                type="button"
                onClick={() => setRightTab('rewards')}
                className={rightTab === 'rewards' ? 'ql-btn-primary' : 'ql-btn-secondary'}
                style={{ padding: '5px 10px', fontSize: '12.5px' }}
              >
                🎁 My Rewards / Offers ({rewards.length})
              </button>
            </div>
          </div>

          {rightTab === 'rewards' ? (
            rewards.length === 0 ? (
              <div
                className="ql-surface-subtle"
                style={{
                  borderStyle: 'dashed',
                  borderRadius: '10px',
                  padding: '14px',
                  fontSize: '13.5px',
                  color: 'var(--ql-ink-muted)',
                }}
              >
                No reward coupons yet. Submit feedback after a washroom visit to unlock hotel offers!
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '190px', overflowY: 'auto' }}>
                {rewards.map((rw) => (
                  <div
                    key={rw.code}
                    className="ql-surface-subtle"
                    style={{
                      padding: '10px 12px',
                      borderRadius: '10px',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '10px',
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--ql-ink)' }}>
                        {rw.offer_title}
                      </div>
                      <div style={{ fontSize: '11.5px', color: 'var(--ql-ink-muted)' }}>
                        {rw.hotel_name}{rw.offer_terms ? ` · ${rw.offer_terms}` : ''}
                      </div>
                      <div style={{ fontSize: '12px', fontWeight: 800, color: 'var(--ql-teal-ink)', marginTop: '2px', letterSpacing: '0.5px' }}>
                        {rw.code}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="ql-btn-secondary"
                      style={{ padding: '5px 10px', fontSize: '11.5px', whiteSpace: 'nowrap' }}
                      onClick={() => {
                        if (navigator.clipboard) {
                          navigator.clipboard.writeText(rw.code).catch(() => {});
                        }
                        setCopiedRewardCode(rw.code);
                        setTimeout(() => setCopiedRewardCode(''), 1800);
                      }}
                    >
                      {copiedRewardCode === rw.code ? 'Copied!' : 'Copy'}
                    </button>
                  </div>
                ))}
              </div>
            )
          ) : loadingHistory ? (
            <div style={{ fontSize: '14px', color: 'var(--ql-ink-subtle)' }}>Loading…</div>
          ) : mergedHistory.length === 0 ? (
            <div
              className="ql-surface-subtle"
              style={{
                borderStyle: 'dashed',
                borderRadius: '10px',
                padding: '14px',
                fontSize: '13.5px',
                color: 'var(--ql-ink-muted)',
              }}
            >
              No bookings yet. Select a washroom below to issue a token.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '190px', overflowY: 'auto' }}>
              {mergedHistory.map((item) => {
                const stKey = String(item.status || 'PENDING').toUpperCase();
                const st = STATUS_STYLES[stKey] || STATUS_STYLES.PENDING;
                const canRate =
                  onRateBooking &&
                  item.restroom_id &&
                  !item.has_feedback &&
                  (stKey === 'COMPLETED' || stKey === 'APPROVED' || stKey === 'CHECKED_IN');

                return (
                  <div
                    key={item.token_id || item.token_code}
                    className="ql-surface-subtle"
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '10px',
                      padding: '9px 12px',
                      borderRadius: '10px',
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--ql-ink)' }}>
                        {item.token_code}{' '}
                        <span style={{ fontWeight: 500, color: 'var(--ql-ink-muted)', fontSize: '13px' }}>
                          · {item.restroom_name || 'Washroom'}
                        </span>
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--ql-ink-subtle)' }}>
                        {formatHistoryTime(item.created_at)}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      {canRate && (
                        <button
                          type="button"
                          onClick={() =>
                            onRateBooking({
                              restroomId: item.restroom_id,
                              restroomName: item.restroom_name,
                              tokenId: item.token_id,
                              tokenCode: item.token_code,
                            })
                          }
                          style={{
                            padding: '3px 8px',
                            borderRadius: '6px',
                            border: '1px solid var(--ql-mint-border)',
                            background: 'var(--ql-mint-tint)',
                            color: 'var(--ql-teal-ink)',
                            fontSize: '11.5px',
                            fontWeight: 700,
                          }}
                        >
                          ★ Rate
                        </button>
                      )}
                      <span
                        style={{
                          padding: '3px 8px',
                          borderRadius: '6px',
                          fontSize: '11px',
                          fontWeight: 700,
                          background: st.bg,
                          color: st.color,
                          border: `1px solid ${st.border}`,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {st.label}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
