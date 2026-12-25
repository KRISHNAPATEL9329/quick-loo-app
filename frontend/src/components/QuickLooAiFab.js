import React from 'react';

export default function QuickLooAiFab({
  isOpen = false,
  hasActiveBooking = false,
  onClick,
}) {
  if (isOpen) return null;

  return (
    <button
      type="button"
      onClick={onClick}
      className="ql-ai-fab"
      aria-label={hasActiveBooking ? 'Open hotel booking & Quick-Loo AI chat' : 'Ask Quick-Loo AI'}
      title={hasActiveBooking ? 'Booking Chat + Quick-Loo AI' : 'Ask Quick-Loo AI'}
    >
      {/* Bot / Sparkle Crisp SVG + Online Dot */}
      <span style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 3v2" />
          <rect x="4" y="7" width="16" height="12" rx="4" />
          <circle cx="9.5" cy="13" r="1.2" fill="currentColor" stroke="none" />
          <circle cx="14.5" cy="13" r="1.2" fill="currentColor" stroke="none" />
          <path d="M9.5 16h5" />
          <path d="M19 3l.6 1.4L21 5l-1.4.6L19 7l-.6-1.4L17 5l1.4-.6z" fill="currentColor" stroke="none" />
        </svg>

        {/* Subtle green online dot */}
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: '-3px',
            right: '-4px',
            width: '9px',
            height: '9px',
            borderRadius: '999px',
            background: '#10b981',
            border: '2px solid #0f766e',
          }}
        />
      </span>

      {/* Small AI Pill Badge */}
      <span
        style={{
          background: '#ecfdf5',
          color: '#0f766e',
          fontSize: '10.5px',
          fontWeight: 800,
          padding: '2px 6px',
          borderRadius: '999px',
          lineHeight: 1.1,
          letterSpacing: '0.03em',
        }}
      >
        AI
      </span>

      {/* Expandable Desktop Hover Label */}
      <span className="ql-ai-fab-label">
        {hasActiveBooking ? 'Hotel & AI Chat' : 'Ask Quick-Loo AI'}
      </span>
    </button>
  );
}
