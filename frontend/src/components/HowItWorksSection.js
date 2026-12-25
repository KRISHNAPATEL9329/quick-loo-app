import React, { useEffect, useRef, useState } from 'react';

const WALKTHROUGH_STEPS = [
  {
    id: 'discover',
    number: '01',
    title: 'Locate nearby washrooms',
    meta: 'Live GPS radius · Verified hotels',
  },
  {
    id: 'inspect',
    number: '02',
    title: 'Check hygiene & queue wait',
    meta: 'Ratings · Stalls · Isolated hotel queue',
  },
  {
    id: 'navigate',
    number: '03',
    title: 'Follow live route on map',
    meta: 'Walk · Bike · Drive + Google Maps',
  },
  {
    id: 'access',
    number: '04',
    title: 'Issue 10-min token & enter',
    meta: 'QL-XXXX pass · Manager approval',
  },
];

function AmbientCanvas({ isPlaying }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let animId = null;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = 480;
    const height = 280;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    const dots = Array.from({ length: 12 }, (_, i) => ({
      x: ((i * 71) % width) + 14,
      y: ((i * 47) % height) + 14,
      r: 2.5 + (i % 3),
      vy: -0.18 - (i % 3) * 0.06,
      alpha: 0.08 + (i % 3) * 0.04,
    }));

    const drawFrame = () => {
      ctx.clearRect(0, 0, width, height);
      dots.forEach((p) => {
        if (isPlaying && !prefersReduced) {
          p.y += p.vy;
          if (p.y < -8) p.y = height + 8;
        }
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = '#0f766e';
        ctx.globalAlpha = p.alpha;
        ctx.fill();
      });
      ctx.globalAlpha = 1;
      if (isPlaying && !prefersReduced) {
        animId = window.requestAnimationFrame(drawFrame);
      }
    };

    drawFrame();
    return () => {
      if (animId) window.cancelAnimationFrame(animId);
    };
  }, [isPlaying]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
    />
  );
}

function StepMotionScene({ stepIndex }) {
  if (stepIndex === 0) {
    return (
      <svg viewBox="0 0 460 260" width="100%" height="100%" role="img" aria-label="Discover nearby washrooms">
        <rect x="16" y="14" width="428" height="232" rx="14" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
        <path d="M16 82 H444 M16 148 H444 M130 14 V246 M235 14 V246 M340 14 V246" stroke="#f1f5f9" strokeWidth="1.5" />

        <circle cx="230" cy="134" r="34" fill="#0f766e" opacity="0.14" className="ql-anim-pulse-ring" />
        <circle cx="230" cy="134" r="60" fill="none" stroke="#0f766e" strokeWidth="1.5" strokeDasharray="5 5" opacity="0.35" />
        <circle cx="230" cy="134" r="11" fill="#0f766e" stroke="#ffffff" strokeWidth="3" />
        <text x="230" y="160" textAnchor="middle" fontSize="11" fontWeight="700" fill="#0f766e">GPS</text>

        <g className="ql-anim-float">
          <rect x="46" y="34" width="144" height="44" rx="10" fill="#ecfdf5" stroke="#a7f3d0" strokeWidth="1.5" />
          <text x="60" y="53" fontSize="11.5" fontWeight="700" fill="#0f172a">MP Nagar Hotel</text>
          <text x="60" y="69" fontSize="10.5" fontWeight="600" fill="#0f766e">320 m · 4.9★</text>
        </g>

        <g className="ql-anim-float" style={{ animationDelay: '0.5s' }}>
          <rect x="278" y="42" width="144" height="44" rx="10" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
          <text x="292" y="61" fontSize="11.5" fontWeight="700" fill="#0f172a">Lakeview Lounge</text>
          <text x="292" y="77" fontSize="10.5" fontWeight="600" fill="#475569">580 m · Open</text>
        </g>

        <g className="ql-anim-float" style={{ animationDelay: '1s' }}>
          <rect x="260" y="182" width="152" height="44" rx="10" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
          <text x="274" y="201" fontSize="11.5" fontWeight="700" fill="#0f172a">Habibganj Link</text>
          <text x="274" y="217" fontSize="10.5" fontWeight="600" fill="#0f766e">750 m · Step-free</text>
        </g>
      </svg>
    );
  }

  if (stepIndex === 1) {
    return (
      <svg viewBox="0 0 460 260" width="100%" height="100%" role="img" aria-label="Check hygiene, slots, and queue">
        <rect x="24" y="16" width="412" height="228" rx="14" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
        <rect x="44" y="34" width="372" height="48" rx="10" fill="#ecfdf5" stroke="#a7f3d0" strokeWidth="1" />
        <text x="60" y="56" fontSize="13.5" fontWeight="700" fill="#0f172a">MP Nagar Partner Washroom</text>
        <text x="60" y="72" fontSize="11" fontWeight="600" fill="#0f766e">Sanitized · 24x7 Attendant</text>
        <rect x="336" y="45" width="66" height="26" rx="6" fill="#0f766e" className="ql-anim-pop" />
        <text x="369" y="62" textAnchor="middle" fontSize="12" fontWeight="700" fill="#ffffff">4.9 ★</text>

        <g className="ql-anim-slide-fade">
          <rect x="44" y="96" width="114" height="60" rx="10" fill="#f8fafc" stroke="#e2e8f0" />
          <text x="101" y="118" textAnchor="middle" fontSize="11" fontWeight="700" fill="#64748b">MEN</text>
          <text x="101" y="142" textAnchor="middle" fontSize="20" fontWeight="800" fill="#0f172a">3 Free</text>

          <rect x="173" y="96" width="114" height="60" rx="10" fill="#f8fafc" stroke="#e2e8f0" />
          <text x="230" y="118" textAnchor="middle" fontSize="11" fontWeight="700" fill="#64748b">LADIES</text>
          <text x="230" y="142" textAnchor="middle" fontSize="20" fontWeight="800" fill="#0f172a">2 Free</text>

          <rect x="302" y="96" width="114" height="60" rx="10" fill="#f8fafc" stroke="#e2e8f0" />
          <text x="359" y="118" textAnchor="middle" fontSize="11" fontWeight="700" fill="#64748b">ACCESS</text>
          <text x="359" y="142" textAnchor="middle" fontSize="17" fontWeight="800" fill="#0f766e">Step-free</text>
        </g>

        <rect x="44" y="172" width="372" height="48" rx="10" fill="#fffbeb" stroke="#fde68a" />
        <text x="62" y="194" fontSize="12.5" fontWeight="700" fill="#b45309">Hotel Queue: 1 waiting</text>
        <text x="62" y="210" fontSize="11" fontWeight="600" fill="#475569">Est. ~3 min · Isolated per hotel</text>
      </svg>
    );
  }

  if (stepIndex === 2) {
    return (
      <svg viewBox="0 0 460 260" width="100%" height="100%" role="img" aria-label="Google Maps style live route">
        <rect x="20" y="14" width="420" height="232" rx="14" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
        <path d="M20 82 H440 M20 156 H440 M135 14 V246 M315 14 V246" stroke="#f1f5f9" strokeWidth="3" />

        <path
          d="M 86 190 C 145 190, 155 124, 218 124 C 280 124, 290 68, 366 68"
          fill="none"
          stroke="#cbd5e1"
          strokeWidth="6"
          strokeLinecap="round"
        />
        <path
          d="M 86 190 C 145 190, 155 124, 218 124 C 280 124, 290 68, 366 68"
          fill="none"
          stroke="#0f766e"
          strokeWidth="6"
          strokeLinecap="round"
          className="ql-anim-dash"
        />

        <circle cx="86" cy="190" r="10" fill="#0f172a" stroke="#ffffff" strokeWidth="3" />
        <circle cx="366" cy="68" r="12" fill="#0f766e" stroke="#ffffff" strokeWidth="3" />

        <rect x="40" y="196" width="380" height="36" rx="10" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
        <text x="56" y="219" fontSize="12.5" fontWeight="800" fill="#0f766e">4 min (350 m)</text>
        <text x="166" y="219" fontSize="11.5" fontWeight="600" fill="#475569">Walk · Bike · Drive</text>
        <rect x="304" y="203" width="106" height="22" rx="6" fill="#0f766e" />
        <text x="357" y="218" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#ffffff">Google Maps ↗</text>
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 460 260" width="100%" height="100%" role="img" aria-label="Book token and access washroom">
      <rect x="36" y="16" width="388" height="228" rx="14" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
      <rect x="64" y="38" width="332" height="126" rx="12" fill="#f8fafc" stroke="#e2e8f0" strokeWidth="1.5" />
      <text x="84" y="64" fontSize="11" fontWeight="700" fill="#64748b">DIGITAL ACCESS PASS</text>
      <text x="84" y="102" fontSize="28" fontWeight="800" fill="#0f172a">QL-4821</text>
      <text x="84" y="126" fontSize="12.5" fontWeight="600" fill="#475569">MP Nagar Partner · Valid 10:00</text>
      <text x="84" y="146" fontSize="11.5" fontWeight="700" fill="#0f766e">1 Guest · ₹10</text>

      <g className="ql-anim-pop">
        <rect x="282" y="76" width="96" height="32" rx="8" fill="#ecfdf5" stroke="#a7f3d0" />
        <text x="330" y="96" textAnchor="middle" fontSize="12" fontWeight="800" fill="#0f766e">APPROVED</text>
      </g>

      <rect x="64" y="180" width="332" height="40" rx="10" fill="#ecfdf5" stroke="#a7f3d0" />
      <text x="230" y="205" textAnchor="middle" fontSize="12.5" fontWeight="700" fill="#0f766e">
        Show code at reception for entry
      </text>
    </svg>
  );
}

export default function HowItWorksSection({ onQuickAction }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);

  useEffect(() => {
    if (!isPlaying) return undefined;
    const timer = setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % WALKTHROUGH_STEPS.length);
    }, 4500);
    return () => clearInterval(timer);
  }, [isPlaying]);

  const currentStep = WALKTHROUGH_STEPS[activeIndex];

  return (
    <section
      id="how-quickloo-works"
      aria-labelledby="how-quickloo-heading"
      className="ql-card"
      style={{ padding: '22px', marginBottom: '24px' }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
          marginBottom: '16px',
        }}
      >
        <h2 id="how-quickloo-heading" style={{ margin: 0, fontSize: '20px', fontWeight: 700, color: 'var(--ql-ink)' }}>
          How Quick-Loo Works
        </h2>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            onClick={() => setActiveIndex((prev) => (prev - 1 + WALKTHROUGH_STEPS.length) % WALKTHROUGH_STEPS.length)}
            aria-label="Previous step"
            className="ql-btn-secondary"
            style={{ padding: '6px 12px', fontSize: '13px' }}
          >
            Prev
          </button>
          <button
            type="button"
            onClick={() => setIsPlaying((p) => !p)}
            aria-pressed={isPlaying}
            className="ql-btn-primary"
            style={{ padding: '6px 14px', fontSize: '13px' }}
          >
            {isPlaying ? 'Pause' : 'Play'}
          </button>
          <button
            type="button"
            onClick={() => setActiveIndex((prev) => (prev + 1) % WALKTHROUGH_STEPS.length)}
            aria-label="Next step"
            className="ql-btn-secondary"
            style={{ padding: '6px 12px', fontSize: '13px' }}
          >
            Next
          </button>
        </div>
      </div>

      <div className="ql-how-grid">
        <div
          className="ql-surface-subtle"
          style={{
            position: 'relative',
            borderRadius: '14px',
            padding: '14px',
            minHeight: '280px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            overflow: 'hidden',
          }}
        >
          <AmbientCanvas isPlaying={isPlaying} />

          <div key={currentStep.id} className="ql-anim-slide-fade" style={{ position: 'relative', zIndex: 1, flex: 1 }}>
            <StepMotionScene stepIndex={activeIndex} />
          </div>

          <div
            style={{
              position: 'relative',
              zIndex: 1,
              marginTop: '10px',
              display: 'grid',
              gridTemplateColumns: 'repeat(4, 1fr)',
              gap: '6px',
            }}
          >
            {WALKTHROUGH_STEPS.map((step, idx) => {
              const isCurrent = idx === activeIndex;
              const isDone = idx < activeIndex;
              return (
                <button
                  key={step.id}
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  aria-label={`Step ${idx + 1}: ${step.title}`}
                  style={{
                    height: '6px',
                    padding: 0,
                    border: 'none',
                    borderRadius: '999px',
                    background: '#e2e8f0',
                    overflow: 'hidden',
                  }}
                >
                  <span
                    key={isCurrent && isPlaying ? `playing-${activeIndex}` : `static-${idx}`}
                    style={{
                      display: 'block',
                      height: '100%',
                      borderRadius: '999px',
                      background: isCurrent || isDone ? '#0f766e' : 'transparent',
                      width: isDone ? '100%' : isCurrent && !isPlaying ? '100%' : '0%',
                      animation: isCurrent && isPlaying ? 'qlProgressFill 4.5s linear forwards' : 'none',
                    }}
                  />
                </button>
              );
            })}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {WALKTHROUGH_STEPS.map((step, idx) => {
              const isActive = idx === activeIndex;
              return (
                <button
                  key={step.id}
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  aria-current={isActive ? 'step' : undefined}
                  style={{
                    textAlign: 'left',
                    padding: '12px 14px',
                    borderRadius: '12px',
                    border: isActive ? '1.5px solid #0f766e' : '1px solid var(--ql-border)',
                    background: isActive ? 'var(--ql-mint-tint)' : 'var(--ql-surface)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                  }}
                >
                  <span
                    style={{
                      minWidth: '30px',
                      height: '30px',
                      borderRadius: '8px',
                      background: isActive ? '#0f766e' : 'var(--ql-surface-subtle)',
                      color: isActive ? '#ffffff' : 'var(--ql-ink-muted)',
                      fontWeight: 700,
                      fontSize: '13px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {step.number}
                  </span>
                  <div>
                    <div style={{ fontSize: '15px', fontWeight: 700, color: 'var(--ql-ink)' }}>
                      {step.title}
                    </div>
                    <div style={{ fontSize: '12.5px', color: 'var(--ql-ink-muted)' }}>
                      {step.meta}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {onQuickAction && (
            <button
              type="button"
              onClick={() => onQuickAction(currentStep.id)}
              className="ql-btn-primary"
              style={{ padding: '10px 16px', fontSize: '14px', width: '100%' }}
            >
              Find washrooms near me
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
