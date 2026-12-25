import React, { useState } from 'react';
import { submitRestroomFeedback } from '../services/api';
import { saveCachedReward } from '../utils/offlinePassCache';

const FEEDBACK_CHIPS = [
  'Clean & Sanitized',
  'Water & Tissue Available',
  'Safe & Well-Lit',
  'Easy to Locate',
  'Staff Helpful',
];

export default function FeedbackModal({
  target, // { restroomId, restroomName, tokenId, tokenCode }
  currentUser,
  onClose,
  onSubmitted,
}) {
  const [rating, setRating] = useState(5);
  const [selectedTags, setSelectedTags] = useState(['Clean & Sanitized']);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [unlockedCoupon, setUnlockedCoupon] = useState(null);
  const [copied, setCopied] = useState(false);

  if (!target) return null;

  const toggleTag = (tag) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!target.restroomId || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await submitRestroomFeedback(target.restroomId, {
        rating,
        tags: selectedTags,
        comment: comment.trim() || undefined,
        token_id: target.tokenId || undefined,
        user_name: currentUser?.name || currentUser?.username || 'Guest',
      });
      if (res?.reward_coupon) {
        saveCachedReward(res.reward_coupon);
      }
      if (onSubmitted) {
        onSubmitted({
          restroomId: target.restroomId,
          tokenId: target.tokenId,
          hygieneRating: res?.hygiene_rating,
          reviewCount: res?.review_count,
          updatedRestroom: res?.data,
          rewardCoupon: res?.reward_coupon || null,
        });
      }
      if (res?.reward_coupon) {
        setUnlockedCoupon(res.reward_coupon);
      } else {
        onClose();
      }
    } catch (err) {
      setError(err?.response?.data?.detail || 'Could not submit feedback right now.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="feedback-modal-title"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.58)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        zIndex: 96,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="ql-modal"
        style={{
          borderRadius: '18px',
          maxWidth: '450px',
          width: '100%',
          padding: '22px',
          boxShadow: '0 22px 48px rgba(15, 23, 42, 0.28)',
        }}
      >
        {unlockedCoupon ? (
          <div style={{ textAlign: 'center', padding: '6px 0' }}>
            <div style={{ fontSize: '34px', marginBottom: '6px' }}>🎁</div>
            <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--ql-teal-ink)', textTransform: 'uppercase' }}>
              Reward Unlocked!
            </div>
            <h3 style={{ margin: '4px 0 6px', fontSize: '20px', fontWeight: 800, color: 'var(--ql-ink)' }}>
              {unlockedCoupon.offer_title}
            </h3>
            <div style={{ fontSize: '13px', color: 'var(--ql-ink-muted)', marginBottom: '12px' }}>
              {unlockedCoupon.hotel_name}
              {unlockedCoupon.offer_terms ? ` · ${unlockedCoupon.offer_terms}` : ''}
            </div>

            <div
              style={{
                padding: '12px 14px',
                borderRadius: '12px',
                border: '1.5px dashed var(--ql-teal-ink)',
                background: 'var(--ql-mint-tint)',
                marginBottom: '12px',
              }}
            >
              <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--ql-teal-ink)', marginBottom: '4px' }}>
                SINGLE-USE COUNTER COUPON
              </div>
              <div style={{ fontSize: '22px', fontWeight: 800, letterSpacing: '1.2px', color: 'var(--ql-ink)' }}>
                {unlockedCoupon.code}
              </div>
            </div>

            <p style={{ margin: '0 0 14px', fontSize: '12px', color: 'var(--ql-ink-muted)' }}>
              Saved to your <strong>My Rewards / Offers</strong> tab for offline counter use.
            </p>

            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                className="ql-btn-secondary"
                style={{ flex: 1, padding: '10px', fontSize: '14px' }}
                onClick={() => {
                  if (navigator.clipboard) {
                    navigator.clipboard.writeText(unlockedCoupon.code).catch(() => {});
                  }
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
              >
                {copied ? 'Copied!' : 'Copy Code'}
              </button>
              <button
                type="button"
                className="ql-btn-primary"
                style={{ flex: 1, padding: '10px', fontSize: '14px' }}
                onClick={onClose}
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px', marginBottom: '12px' }}>
          <div>
            <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--ql-teal-ink)', textTransform: 'uppercase' }}>
              Visit Feedback {target.tokenCode ? `· ${target.tokenCode}` : ''}
            </div>
            <h3 id="feedback-modal-title" style={{ margin: '2px 0 0', fontSize: '19px', fontWeight: 700, color: 'var(--ql-ink)' }}>
              {target.restroomName || 'Rate this Washroom'}
            </h3>
          </div>
          <button
            type="button"
            aria-label="Close feedback modal"
            onClick={onClose}
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '8px',
              border: '1px solid var(--ql-border)',
              background: 'var(--ql-surface-subtle)',
              color: 'var(--ql-ink)',
              fontWeight: 700,
            }}
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {/* 1-5 Star Rating */}
          <div>
            <div style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--ql-ink-muted)', marginBottom: '6px' }}>
              Tap rating ({rating} / 5)
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              {[1, 2, 3, 4, 5].map((star) => {
                const active = star <= rating;
                return (
                  <button
                    key={star}
                    type="button"
                    aria-label={`Rate ${star} stars`}
                    onClick={() => setRating(star)}
                    style={{
                      flex: 1,
                      padding: '8px 0',
                      borderRadius: '10px',
                      border: active ? '1.5px solid #f59e0b' : '1px solid var(--ql-border)',
                      background: active ? 'var(--ql-amber-bg)' : 'var(--ql-surface-subtle)',
                      color: active ? '#f59e0b' : 'var(--ql-ink-subtle)',
                      fontSize: '20px',
                      fontWeight: 800,
                    }}
                  >
                    ★
                  </button>
                );
              })}
            </div>
          </div>

          {/* 1-Tap Quick Chips */}
          <div>
            <div style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--ql-ink-muted)', marginBottom: '6px' }}>
              What stood out?
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {FEEDBACK_CHIPS.map((chip) => {
                const selected = selectedTags.includes(chip);
                return (
                  <button
                    key={chip}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleTag(chip)}
                    style={{
                      padding: '6px 11px',
                      borderRadius: '999px',
                      border: selected ? '1px solid #0f766e' : '1px solid var(--ql-border-strong)',
                      background: selected ? 'var(--ql-mint-tint)' : 'var(--ql-surface)',
                      color: selected ? 'var(--ql-teal-ink)' : 'var(--ql-ink-muted)',
                      fontSize: '12.5px',
                      fontWeight: 600,
                    }}
                  >
                    {selected ? `✓ ${chip}` : chip}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Optional Short Comment */}
          <div>
            <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, color: 'var(--ql-ink-muted)', marginBottom: '4px' }}>
              Optional note
            </label>
            <textarea
              rows={2}
              maxLength={400}
              placeholder="Cleanliness, lighting, or directions tip…"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              style={{
                width: '100%',
                padding: '9px 11px',
                borderRadius: '10px',
                border: '1px solid var(--ql-border-strong)',
                fontSize: '13.5px',
                resize: 'vertical',
              }}
            />
          </div>

          {error && (
            <div style={{ color: 'var(--ql-danger-ink)', fontSize: '13px', fontWeight: 600 }}>
              {error}
            </div>
          )}

          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              onClick={onClose}
              className="ql-btn-secondary"
              style={{ flex: 1, padding: '10px', fontSize: '14px' }}
            >
              Skip
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="ql-btn-primary"
              style={{ flex: 1, padding: '10px', fontSize: '14px' }}
            >
              {submitting ? 'Saving…' : 'Submit feedback'}
            </button>
          </div>
        </form>
          </>
        )}
      </div>
    </div>
  );
}
