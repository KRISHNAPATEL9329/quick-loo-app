import React, { useState } from 'react';
import { submitComplaint } from '../services/api';

const CATEGORIES = [
  'Cleanliness/Dirty',
  'No Water',
  'Broken Lock/Door',
  'No Soap/Tissue',
  'Bad Smell',
  'Overcharging/Staff',
  'Safety',
  'Other',
];

const SEVERITIES = ['Low', 'Medium', 'High/Urgent'];

export default function ComplaintModal({
  target, // { restroomId, hotelName, tokenId, tokenCode }
  currentUser,
  onClose,
}) {
  const [category, setCategory] = useState('Cleanliness/Dirty');
  const [severity, setSeverity] = useState('Medium');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submittedMsg, setSubmittedMsg] = useState('');

  if (!target) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!target.restroomId || submitting) return;
    if (description.trim().length < 3) {
      setError('Please describe the issue briefly (at least 3 characters).');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const res = await submitComplaint({
        hotel_id: target.restroomId,
        restroom_id: target.restroomId,
        token_id: target.tokenId || undefined,
        user_id: currentUser?.id || currentUser?._id || undefined,
        user_name: currentUser?.name || currentUser?.username || 'Guest',
        category,
        severity,
        description: description.trim(),
      });
      setSubmittedMsg(res?.message || 'Aapki shikayat hotel manager ko bhej di gayi hai.');
    } catch (err) {
      setError(err?.response?.data?.detail || 'Could not submit complaint right now.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="complaint-modal-title"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.58)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        zIndex: 98,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="ql-modal"
        style={{
          borderRadius: '18px',
          maxWidth: '470px',
          width: '100%',
          padding: '22px',
          boxShadow: '0 22px 48px rgba(15, 23, 42, 0.28)',
        }}
      >
        {submittedMsg ? (
          <div style={{ textAlign: 'center', padding: '10px 0' }}>
            <div style={{ fontSize: '34px', marginBottom: '8px' }}>✅</div>
            <h3 style={{ margin: '0 0 6px', fontSize: '18px', fontWeight: 700, color: 'var(--ql-ink)' }}>
              Complaint Submitted
            </h3>
            <p style={{ margin: '0 0 16px', fontSize: '14px', color: 'var(--ql-ink-muted)' }}>
              {submittedMsg}
            </p>
            <button type="button" className="ql-btn-primary" style={{ width: '100%', padding: '10px' }} onClick={onClose}>
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' }}>
              <div>
                <div style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--ql-danger-ink)', textTransform: 'uppercase' }}>
                  Report Issue {target.tokenCode ? `· ${target.tokenCode}` : ''}
                </div>
                <h3 id="complaint-modal-title" style={{ margin: '2px 0 0', fontSize: '18px', fontWeight: 700, color: 'var(--ql-ink)' }}>
                  {target.hotelName || 'Hotel Washroom'}
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close complaint modal"
                onClick={onClose}
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '8px',
                  border: '1px solid var(--ql-border)',
                  background: 'var(--ql-surface-subtle)',
                  color: 'var(--ql-ink)',
                  cursor: 'pointer',
                }}
              >
                ✕
              </button>
            </div>

            <div style={{ marginBottom: '12px' }}>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '6px' }}>
                Issue Category
              </label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    style={{
                      padding: '5px 10px',
                      borderRadius: '999px',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      border: category === cat ? '1px solid var(--ql-teal-ink)' : '1px solid var(--ql-border)',
                      background: category === cat ? 'var(--ql-mint-tint)' : 'var(--ql-surface-subtle)',
                      color: category === cat ? 'var(--ql-teal-ink)' : 'var(--ql-ink-muted)',
                    }}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ marginBottom: '12px' }}>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '6px' }}>
                Severity
              </label>
              <div style={{ display: 'flex', gap: '8px' }}>
                {SEVERITIES.map((sev) => (
                  <button
                    key={sev}
                    type="button"
                    onClick={() => setSeverity(sev)}
                    style={{
                      flex: 1,
                      padding: '6px 8px',
                      borderRadius: '8px',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      border: severity === sev ? '1px solid var(--ql-teal-ink)' : '1px solid var(--ql-border)',
                      background: severity === sev ? 'var(--ql-mint-tint)' : 'var(--ql-surface-subtle)',
                      color: severity === sev ? 'var(--ql-teal-ink)' : 'var(--ql-ink-muted)',
                    }}
                  >
                    {sev}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ marginBottom: '12px' }}>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '6px' }}>
                Describe the problem
              </label>
              <textarea
                rows={3}
                className="ql-input"
                maxLength={800}
                placeholder="e.g., Washroom mein paani nahi aa raha / lock kharab hai..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                style={{ width: '100%', resize: 'vertical' }}
              />
            </div>

            {error && <p style={{ margin: '0 0 10px', fontSize: '12px', color: '#dc2626', fontWeight: 600 }}>{error}</p>}

            <div style={{ display: 'flex', gap: '8px' }}>
              <button type="button" className="ql-btn-secondary" style={{ flex: 1, padding: '10px' }} onClick={onClose}>
                Cancel
              </button>
              <button type="submit" disabled={submitting} className="ql-btn-primary" style={{ flex: 1, padding: '10px' }}>
                {submitting ? 'Submitting…' : 'Submit Complaint'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
