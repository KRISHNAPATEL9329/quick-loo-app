import React, { useEffect, useRef, useState } from 'react';
import { getHelpConfig, sendHelpChat } from '../services/api';

const FAQ_ITEMS = [
  {
    q: 'How do I book a washroom token?',
    a: 'Tap "Book token" on any Open washroom, choose guest count and duration, and confirm. A QL-XXXX pass is sent directly to that hotel.',
  },
  {
    q: 'How long is a token valid?',
    a: 'Pending tokens stay valid for 10 minutes. Queues are isolated per hotel so wait times reflect that specific location.',
  },
  {
    q: 'How is hygiene checked?',
    a: 'Partner hotels display uploaded photos, hygiene status tags, ratings, stall counts, and accessibility status.',
  },
  {
    q: 'What if GPS permission is denied?',
    a: 'Quick-Loo falls back to default coordinates so you can still browse washrooms, issue tokens, and open Google Maps.',
  },
  {
    q: 'When should I use SOS & Safety?',
    a: 'Tap "SOS & Safety" for immediate access to Indian helplines (112, 181, 100, 108), live GPS link sharing, and nearby open spots.',
  },
];

const QUICK_CHIPS = [
  'How do I book a token?',
  'Token kitni der valid rehta hai?',
  'How is hygiene verified?',
  'Emergency SOS kaise use karein?',
];

const INITIAL_MESSAGE = {
  id: 'welcome',
  role: 'assistant',
  text: 'Ask about bookings, tokens, hygiene, GPS routes, or safety in English, Hindi, or Hinglish.',
};

export default function HelpCenterSection({ onOpenSos }) {
  const [openFaqIndex, setOpenFaqIndex] = useState(0);
  const [geminiReady, setGeminiReady] = useState(null);
  const [messages, setMessages] = useState([INITIAL_MESSAGE]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState('');

  const threadEndRef = useRef(null);

  useEffect(() => {
    let active = true;
    getHelpConfig()
      .then((cfg) => {
        if (active) setGeminiReady(Boolean(cfg?.gemini_configured));
      })
      .catch(() => {
        if (active) setGeminiReady(null);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (threadEndRef.current) {
      threadEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [messages, sending]);

  const submitQuestion = async (rawText) => {
    const trimmed = String(rawText || '').trim();
    if (!trimmed || sending) return;

    setChatError('');
    const userMsg = { id: `u-${Date.now()}`, role: 'user', text: trimmed };
    const historyPayload = messages
      .filter((m) => m.id !== 'welcome')
      .slice(-8)
      .map((m) => ({ role: m.role, text: m.text }));

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setSending(true);

    try {
      const res = await sendHelpChat({ message: trimmed, history: historyPayload });
      const replyText = res?.reply || 'No response returned.';
      setMessages((prev) => [...prev, { id: `a-${Date.now()}`, role: 'assistant', text: replyText }]);
      setGeminiReady(true);
    } catch (err) {
      setChatError(err?.response?.data?.detail || 'Help assistant unavailable right now.');
    } finally {
      setSending(false);
    }
  };

  return (
    <section
      id="help-center"
      aria-labelledby="help-center-heading"
      className="ql-card"
      style={{ padding: '22px' }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '10px',
          marginBottom: '16px',
        }}
      >
        <h2 id="help-center-heading" style={{ margin: 0, fontSize: '20px', fontWeight: 700, color: '#0f172a' }}>
          Help Center
        </h2>

        {onOpenSos && (
          <button
            type="button"
            onClick={onOpenSos}
            style={{
              background: '#fef2f2',
              color: '#dc2626',
              border: '1px solid #fecaca',
              borderRadius: '10px',
              padding: '7px 14px',
              fontSize: '13px',
              fontWeight: 700,
            }}
          >
            SOS &amp; Helplines
          </button>
        )}
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
          gap: '18px',
          alignItems: 'stretch',
        }}
      >
        {/* FAQs */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {FAQ_ITEMS.map((item, idx) => {
            const isOpen = openFaqIndex === idx;
            return (
              <div
                key={item.q}
                style={{
                  border: isOpen ? '1.5px solid #0f766e' : '1px solid #e2e8f0',
                  borderRadius: '12px',
                  background: isOpen ? '#ecfdf5' : '#f8fafc',
                }}
              >
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenFaqIndex(isOpen ? -1 : idx)}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    padding: '12px 14px',
                    background: 'transparent',
                    border: 'none',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '10px',
                    fontSize: '14px',
                    fontWeight: 700,
                    color: '#0f172a',
                  }}
                >
                  <span>{item.q}</span>
                  <span style={{ color: '#0f766e', fontSize: '16px' }}>{isOpen ? '−' : '+'}</span>
                </button>
                {isOpen && (
                  <div style={{ padding: '0 14px 12px', fontSize: '13.5px', color: '#475569', lineHeight: 1.5 }}>
                    {item.a}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Gemini AI Chat */}
        <div
          style={{
            background: '#f8fafc',
            border: '1px solid #e2e8f0',
            borderRadius: '14px',
            padding: '16px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            minHeight: '380px',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '8px',
              paddingBottom: '10px',
              borderBottom: '1px solid #e2e8f0',
              marginBottom: '10px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span
                aria-hidden="true"
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '8px',
                  background: '#0f766e',
                  color: '#ffffff',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '16px',
                }}
              >
                🤖
              </span>
              <div>
                <div style={{ fontSize: '14.5px', fontWeight: 700, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span>Support Chat</span>
                  <span
                    style={{
                      background: '#ecfdf5',
                      color: '#0f766e',
                      border: '1px solid #a7f3d0',
                      padding: '1px 7px',
                      borderRadius: '6px',
                      fontSize: '11px',
                      fontWeight: 700,
                    }}
                  >
                    Gemini
                  </span>
                </div>
                {geminiReady === false && (
                  <div style={{ fontSize: '11.5px', color: '#b45309' }}>
                    Set GEMINI_API_KEY in backend/.env
                  </div>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setMessages([INITIAL_MESSAGE]);
                setChatError('');
              }}
              className="ql-btn-secondary"
              style={{ padding: '5px 10px', fontSize: '12px' }}
            >
              Clear
            </button>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '10px' }}>
            {QUICK_CHIPS.map((chip) => (
              <button
                key={chip}
                type="button"
                disabled={sending}
                onClick={() => submitQuestion(chip)}
                style={{
                  background: '#ffffff',
                  border: '1px solid #cbd5e1',
                  color: '#0f172a',
                  borderRadius: '8px',
                  padding: '5px 10px',
                  fontSize: '12px',
                  fontWeight: 600,
                }}
              >
                {chip}
              </button>
            ))}
          </div>

          <div
            aria-live="polite"
            style={{
              flex: 1,
              background: '#ffffff',
              border: '1px solid #e2e8f0',
              borderRadius: '10px',
              padding: '12px',
              maxHeight: '220px',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              marginBottom: '10px',
            }}
          >
            {messages.map((m) => {
              const isUser = m.role === 'user';
              return (
                <div
                  key={m.id}
                  style={{
                    alignSelf: isUser ? 'flex-end' : 'flex-start',
                    maxWidth: '86%',
                    background: isUser ? '#0f766e' : '#f1f5f9',
                    color: isUser ? '#ffffff' : '#0f172a',
                    padding: '8px 12px',
                    borderRadius: '10px',
                    fontSize: '13.5px',
                    lineHeight: 1.45,
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {m.text}
                </div>
              );
            })}

            {sending && (
              <div style={{ alignSelf: 'flex-start', fontSize: '12.5px', color: '#475569' }}>
                Replying…
              </div>
            )}
            <div ref={threadEndRef} />
          </div>

          {chatError && (
            <div
              role="alert"
              style={{
                background: '#fffbeb',
                border: '1px solid #fde68a',
                color: '#b45309',
                borderRadius: '8px',
                padding: '7px 10px',
                fontSize: '12px',
                fontWeight: 600,
                marginBottom: '8px',
              }}
            >
              {chatError}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitQuestion(input);
            }}
            style={{ display: 'flex', gap: '8px' }}
          >
            <input
              type="text"
              aria-label="Ask Quick-Loo support"
              placeholder="Ask in English, Hindi, or Hinglish…"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              style={{
                flex: 1,
                padding: '9px 12px',
                borderRadius: '10px',
                border: '1px solid #cbd5e1',
                fontSize: '14px',
                background: '#ffffff',
              }}
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="ql-btn-primary"
              style={{ padding: '9px 16px', fontSize: '14px' }}
            >
              Send
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
