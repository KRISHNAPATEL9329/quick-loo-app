import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getBookingChat,
  requestBookingAiReply,
  sendBookingMessage,
  sendHelpChat,
} from '../services/api';

const GENERAL_QUICK_CHIPS = [
  'Wait time?',
  'Directions',
  'Hygiene rating',
  'Cancel token',
  'Report Issue / Complaint',
];

const BOOKING_QUICK_CHIPS = [
  'Wait time?',
  'Directions',
  'Hygiene rating',
  'Cancel token',
  'Report Issue / Complaint',
];

const deriveActionsForMessage = (text, hasActiveToken) => {
  const lower = String(text || '').toLowerCase();
  const actions = [];
  if (/(sos|112|181|emergency|unsafe|helpline|ambulance|police)/.test(lower)) {
    actions.push({ id: 'open_sos', label: 'SOS / Call 112' });
  }
  if (/(route|nearest|direction|walk|distance|entrance|map|kahan|paas)/.test(lower)) {
    actions.push({ id: 'open_route', label: 'Open Route' });
  }
  if (hasActiveToken && /(token|queue|wait|booking|status|pass|approved|pending)/.test(lower)) {
    actions.push({ id: 'view_token', label: 'View Token' });
  }
  return actions.slice(0, 3);
};

export default function BookingChatDrawer({
  activeToken,
  currentUser,
  washrooms = [],
  radiusKm = 2,
  isOpen,
  onClose,
  onOpenRoute,
  onOpenComplaint,
  onViewToken,
  onOpenSos,
}) {
  // 'booking' when active token exists, 'general' otherwise (user can also toggle when activeToken exists)
  const [chatScope, setChatScope] = useState(activeToken?.id ? 'booking' : 'general');

  // Booking chat state
  const [bookingMessages, setBookingMessages] = useState([]);
  const [loadingBooking, setLoadingBooking] = useState(false);
  const [managerReplied, setManagerReplied] = useState(false);

  // General Quick-Loo AI state
  const [generalMessages, setGeneralMessages] = useState([]);

  // Shared UI state
  const [sending, setSending] = useState(false);
  const [aiReplying, setAiReplying] = useState(false);
  const [input, setInput] = useState('');
  const [chatError, setChatError] = useState('');
  const [handoverNote, setHandoverNote] = useState('');

  // Voice-to-Text (Web Speech API)
  const [voiceLang, setVoiceLang] = useState(() =>
    currentUser?.preferred_language === 'Hindi' || currentUser?.preferred_language === 'Hinglish'
      ? 'hi-IN'
      : 'en-IN'
  );
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef(null);

  // Text-to-Speech (Web Speech API)
  const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState(null);
  const lastSpokenIdRef = useRef(null);

  const stopSpeaking = useCallback(() => {
    if (!ttsSupported) return;
    window.speechSynthesis.cancel();
    setSpeakingMsgId(null);
  }, [ttsSupported]);

  const speakText = useCallback(
    (text, msgId = 'custom') => {
      if (!ttsSupported || !text) return;
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(String(text));
      utter.lang = voiceLang;
      utter.rate = 1.0;
      utter.onend = () => setSpeakingMsgId(null);
      utter.onerror = () => setSpeakingMsgId(null);
      setSpeakingMsgId(msgId);
      window.speechSynthesis.speak(utter);
    },
    [ttsSupported, voiceLang]
  );

  useEffect(() => {
    return () => {
      if (ttsSupported) window.speechSynthesis.cancel();
    };
  }, [ttsSupported]);

  useEffect(() => {
    if (!autoSpeak || !ttsSupported || !isOpen) return;
    const list = chatScope === 'booking' ? bookingMessages : generalMessages;
    if (!list.length) return;
    const last = list[list.length - 1];
    const lastId = last?.message_id || last?.id || `${list.length}-${last?.text?.slice(0, 12)}`;
    if (last && last.sender_role !== 'user' && last.text && lastSpokenIdRef.current !== lastId) {
      lastSpokenIdRef.current = lastId;
      speakText(last.text, lastId);
    }
  }, [autoSpeak, ttsSupported, isOpen, chatScope, bookingMessages, generalMessages, speakText]);

  const threadEndRef = useRef(null);
  const aiTimerRef = useRef(null);

  const tokenId = activeToken?.id || null;
  const userName = currentUser?.name || currentUser?.username || 'Guest';
  const languageHint = currentUser?.preferred_language || '';

  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

  useEffect(() => {
    if (tokenId) {
      setChatScope('booking');
    } else {
      setChatScope('general');
    }
  }, [tokenId]);

  const loadBookingMessages = useCallback(
    async (showLoader = false) => {
      if (!tokenId) return;
      if (showLoader) setLoadingBooking(true);
      try {
        const res = await getBookingChat(tokenId);
        setBookingMessages(Array.isArray(res?.messages) ? res.messages : []);
        setManagerReplied(Boolean(res?.manager_replied));
      } catch (_err) {
        // ignore transient polling errors
      } finally {
        if (showLoader) setLoadingBooking(false);
      }
    },
    [tokenId]
  );

  useEffect(() => {
    if (!isOpen || !tokenId || chatScope !== 'booking') return undefined;
    loadBookingMessages(true);
    const interval = setInterval(() => loadBookingMessages(false), 3000);
    return () => clearInterval(interval);
  }, [isOpen, tokenId, chatScope, loadBookingMessages]);

  useEffect(() => {
    return () => {
      if (aiTimerRef.current) clearTimeout(aiTimerRef.current);
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch (_err) {}
      }
    };
  }, []);

  useEffect(() => {
    if (threadEndRef.current) {
      threadEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [bookingMessages, generalMessages, aiReplying, chatScope]);

  const generalContext = useMemo(() => {
    const openOnes = washrooms.filter((w) => w.status === 'Open');
    const nearest = openOnes[0] || washrooms[0] || null;
    const freeCount = washrooms.filter((w) => Number(w.baseFee) === 0 || w.isFree).length;
    const paidCount = Math.max(0, washrooms.length - freeCount);
    return {
      radius_km: radiusKm,
      nearby_count: washrooms.length,
      nearest_summary: nearest
        ? `${nearest.name} (${nearest.distanceKm ?? '?'} km, ${nearest.walkMins} min walk, ${
            Number(nearest.baseFee) === 0 ? 'Free' : `₹${nearest.baseFee}`
          }, Queue: ${nearest.queueSummary?.pending_count ?? 0})`
        : null,
      free_count: freeCount,
      paid_count: paidCount,
      active_token_code: activeToken?.code || null,
      active_token_status: activeToken?.status || null,
      active_hotel_name: activeToken?.washroomName || null,
      preferred_language: languageHint || undefined,
    };
  }, [washrooms, radiusKm, activeToken, languageHint]);

  if (!isOpen) return null;

  const isBookingMode = Boolean(tokenId && chatScope === 'booking');
  const displayedMessages = isBookingMode ? bookingMessages : generalMessages;
  const quickChips = isBookingMode ? BOOKING_QUICK_CHIPS : GENERAL_QUICK_CHIPS;

  const triggerBookingAiFallback = async (messageText) => {
    if (!tokenId) return;
    setAiReplying(true);
    try {
      const aiRes = await requestBookingAiReply({
        token_id: tokenId,
        user_message: messageText,
        language_hint: languageHint || undefined,
      });
      if (aiRes?.message) {
        setBookingMessages((prev) => {
          const exists = prev.some((m) => m.message_id === aiRes.message.message_id);
          return exists ? prev : [...prev, aiRes.message];
        });
      }
    } catch (err) {
      const detail = err?.response?.data?.detail;
      if (detail) setChatError(detail);
    } finally {
      setAiReplying(false);
    }
  };

  const handleSend = async (rawText) => {
    const clean = String(rawText || '').trim();
    if (!clean || sending) return;
    setChatError('');
    setHandoverNote('');
    setInput('');

    if (isBookingMode) {
      setSending(true);
      try {
        const res = await sendBookingMessage(tokenId, {
          sender_role: 'user',
          sender_name: userName,
          text: clean,
          restroom_id: activeToken.restroomId,
        });
        if (res?.message) {
          setBookingMessages((prev) => [...prev, res.message]);
        }

        if (aiTimerRef.current) clearTimeout(aiTimerRef.current);
        aiTimerRef.current = setTimeout(() => {
          triggerBookingAiFallback(clean);
        }, 1400);
      } catch (err) {
        setChatError(err?.response?.data?.detail || 'Could not send message.');
      } finally {
        setSending(false);
      }
      return;
    }

    // General Quick-Loo AI Mode (Gemini backend)
    const userMsg = {
      message_id: `u-${Date.now()}`,
      sender_role: 'user',
      sender_name: userName,
      text: clean,
      is_ai: false,
    };
    const historyPayload = generalMessages.slice(-8).map((m) => ({
      role: m.sender_role === 'user' ? 'user' : 'assistant',
      text: m.text,
    }));

    setGeneralMessages((prev) => [...prev, userMsg]);
    setAiReplying(true);
    try {
      const res = await sendHelpChat({
        message: clean,
        history: historyPayload,
        context: generalContext,
      });
      const replyText = res?.reply || 'No response received.';
      const actions = Array.isArray(res?.suggested_actions)
        ? res.suggested_actions
        : deriveActionsForMessage(`${clean} ${replyText}`, Boolean(activeToken));

      setGeneralMessages((prev) => [
        ...prev,
        {
          message_id: `ai-${Date.now()}`,
          sender_role: 'ai_assistant',
          sender_name: 'Quick-Loo AI',
          text: replyText,
          is_ai: true,
          actions,
        },
      ]);
    } catch (err) {
      setChatError(err?.response?.data?.detail || 'Quick-Loo AI is unavailable right now.');
    } finally {
      setAiReplying(false);
    }
  };

  const handleToggleVoice = () => {
    setChatError('');
    if (!speechSupported) {
      setChatError('Voice input is not supported in this browser. Type your message instead.');
      return;
    }

    if (isListening && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch (_err) {}
      setIsListening(false);
      return;
    }

    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    try {
      const rec = new SpeechRec();
      rec.lang = voiceLang;
      rec.interimResults = false;
      rec.maxAlternatives = 1;

      rec.onstart = () => setIsListening(true);
      rec.onresult = (event) => {
        const transcript = event?.results?.[0]?.[0]?.transcript || '';
        if (transcript.trim()) {
          setInput((prev) => (prev ? `${prev} ${transcript.trim()}` : transcript.trim()));
        }
      };
      rec.onerror = (event) => {
        setIsListening(false);
        if (event?.error === 'not-allowed') {
          setChatError('Microphone permission denied. Allow mic access or type your message.');
        } else if (event?.error !== 'aborted') {
          setChatError('Could not capture voice. Please try speaking again.');
        }
      };
      rec.onend = () => setIsListening(false);

      recognitionRef.current = rec;
      rec.start();
    } catch (_err) {
      setIsListening(false);
      setChatError('Could not start voice input on this device.');
    }
  };

  const handleHumanHandover = async (type) => {
    setChatError('');
    setHandoverNote('');
    const labelText =
      type === 'issue'
        ? '[Issue Reported] User reported a cleanliness or access issue and requested Hotel Manager review.'
        : '[Manager Requested] User would like to speak directly with the Hotel Manager.';

    if (tokenId) {
      if (chatScope !== 'booking') setChatScope('booking');
      setSending(true);
      try {
        const res = await sendBookingMessage(tokenId, {
          sender_role: 'user',
          sender_name: userName,
          text: labelText,
          restroom_id: activeToken.restroomId,
        });
        if (res?.message) {
          setBookingMessages((prev) => [...prev, res.message]);
        }
        setHandoverNote(`Sent directly to ${activeToken.washroomName} manager queue.`);
      } catch (err) {
        setChatError(err?.response?.data?.detail || 'Could not reach hotel manager queue.');
      } finally {
        setSending(false);
      }
      return;
    }

    if (type === 'issue') {
      handleSend('I want to report a washroom cleanliness or access issue.');
    } else {
      setHandoverNote('Book a washroom token to ping that hotel manager directly, or use SOS for urgent help.');
    }
  };

  const handleActionButton = (actionId) => {
    if (actionId === 'open_sos' && onOpenSos) {
      onOpenSos();
    } else if (actionId === 'open_route' && onOpenRoute) {
      const target = activeToken
        ? {
            id: activeToken.restroomId,
            name: activeToken.washroomName,
            area: activeToken.area,
            lat: activeToken.lat,
            lng: activeToken.lng,
            walkMins: activeToken.walkMins || 3,
          }
        : washrooms[0];
      if (target) onOpenRoute(target);
    } else if (actionId === 'view_token' && onViewToken) {
      onViewToken();
    } else if (actionId === 'talk_to_manager') {
      setChatScope('booking');
    } else if (actionId === 'report_issue' && onOpenComplaint) {
      const targetRestroomId = activeToken?.restroomId || washrooms[0]?.id || '';
      const targetHotelName = activeToken?.washroomName || washrooms[0]?.name || 'Hotel Washroom';
      onOpenComplaint({
        restroomId: targetRestroomId,
        hotelName: targetHotelName,
        tokenId: activeToken?.id || null,
        tokenCode: activeToken?.tokenCode || null,
      });
    }
  };

  return (
    <aside
      role="dialog"
      aria-label={isBookingMode ? `Booking chat with ${activeToken.washroomName}` : 'Quick-Loo AI Assistant'}
      className="ql-modal"
      style={{
        position: 'fixed',
        right: '18px',
        bottom: '18px',
        width: 'min(400px, calc(100vw - 24px))',
        height: '530px',
        maxHeight: 'calc(100vh - 82px)',
        borderRadius: '16px',
        boxShadow: '0 18px 42px rgba(15, 23, 42, 0.28)',
        zIndex: 90,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {/* Header */}
      <div
        style={{
          background: '#0f766e',
          color: '#ffffff',
          padding: '12px 14px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '10px',
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: '15px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '7px' }}>
            <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {isBookingMode ? activeToken.washroomName : 'Quick-Loo AI'}
            </span>
            <span
              style={{
                background: '#ecfdf5',
                color: '#0f766e',
                fontSize: '10.5px',
                fontWeight: 800,
                padding: '1px 7px',
                borderRadius: '999px',
                flexShrink: 0,
              }}
            >
              AI
            </span>
          </div>
          <div style={{ fontSize: '12px', opacity: 0.92 }}>
            {isBookingMode
              ? `Token ${activeToken.code} · ${managerReplied ? 'Manager online' : 'Manager + AI Desk'}`
              : `${washrooms.length} spots within ${radiusKm} km · Gemini AI`}
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close chat drawer"
          style={{
            width: '30px',
            height: '30px',
            borderRadius: '8px',
            border: 'none',
            background: 'rgba(255, 255, 255, 0.18)',
            color: '#ffffff',
            fontWeight: 700,
            flexShrink: 0,
          }}
        >
          ✕
        </button>
      </div>

      {/* Context Switcher when an active token exists */}
      {tokenId && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '4px',
            padding: '6px 10px',
            background: 'var(--ql-surface-subtle)',
            borderBottom: '1px solid var(--ql-border)',
          }}
        >
          <button
            type="button"
            onClick={() => setChatScope('booking')}
            style={{
              padding: '5px 8px',
              borderRadius: '7px',
              border: 'none',
              fontSize: '12px',
              fontWeight: 700,
              background: isBookingMode ? 'var(--ql-surface)' : 'transparent',
              color: isBookingMode ? 'var(--ql-teal-ink)' : 'var(--ql-ink-muted)',
            }}
          >
            Hotel Desk ({activeToken.code})
          </button>
          <button
            type="button"
            onClick={() => setChatScope('general')}
            style={{
              padding: '5px 8px',
              borderRadius: '7px',
              border: 'none',
              fontSize: '12px',
              fontWeight: 700,
              background: !isBookingMode ? 'var(--ql-surface)' : 'transparent',
              color: !isBookingMode ? 'var(--ql-teal-ink)' : 'var(--ql-ink-muted)',
            }}
          >
            General Quick-Loo AI
          </button>
        </div>
      )}

      {/* 1-Tap Quick Chips */}
      <div
        style={{
          padding: '8px 10px',
          borderBottom: '1px solid var(--ql-border)',
          background: 'var(--ql-surface-subtle)',
          display: 'flex',
          gap: '6px',
          overflowX: 'auto',
        }}
      >
        {quickChips.map((q) => (
          <button
            key={q}
            type="button"
            disabled={sending || aiReplying}
            onClick={() => handleSend(q)}
            style={{
              whiteSpace: 'nowrap',
              background: 'var(--ql-surface)',
              border: '1px solid var(--ql-border-strong)',
              color: 'var(--ql-ink)',
              borderRadius: '999px',
              padding: '5px 10px',
              fontSize: '11.5px',
              fontWeight: 600,
            }}
          >
            {q}
          </button>
        ))}
      </div>

      {/* Messages List */}
      <div
        aria-live="polite"
        style={{
          flex: 1,
          padding: '12px',
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: '9px',
          background: 'var(--ql-surface)',
        }}
      >
        {isBookingMode && loadingBooking ? (
          <div style={{ fontSize: '13px', color: 'var(--ql-ink-subtle)' }}>Loading chat…</div>
        ) : displayedMessages.length === 0 ? (
          <div
            className="ql-surface-subtle"
            style={{
              borderRadius: '10px',
              padding: '10px 12px',
              fontSize: '13px',
              color: 'var(--ql-ink-muted)',
            }}
          >
            {isBookingMode
              ? `Ask ${activeToken.washroomName} about entrance, wait time, or stalls. AI replies if the manager is busy.`
              : 'Tap a quick chip above or speak/type a question in English, Hindi, or Hinglish.'}
          </div>
        ) : (
          displayedMessages.map((m) => {
            const isUser = m.sender_role === 'user';
            const isAi = m.is_ai || m.sender_role === 'ai_assistant';
            const msgActions = isUser
              ? []
              : Array.isArray(m.actions) && m.actions.length > 0
              ? m.actions
              : deriveActionsForMessage(m.text, Boolean(activeToken));

            return (
              <div
                key={m.message_id}
                style={{
                  alignSelf: isUser ? 'flex-end' : 'flex-start',
                  maxWidth: '86%',
                }}
              >
                {!isUser && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      fontSize: '11px',
                      fontWeight: 700,
                      marginBottom: '2px',
                      color: isAi ? 'var(--ql-amber-ink)' : 'var(--ql-teal-ink)',
                    }}
                  >
                    <span>{isAi ? '🤖 Quick-Loo AI' : `👤 ${m.sender_name || 'Hotel Manager'}`}</span>
                    {ttsSupported && (
                      <button
                        type="button"
                        onClick={() => {
                          const mid = m.message_id || m.id || m.created_at || m.text;
                          if (speakingMsgId === mid) stopSpeaking();
                          else speakText(m.text, mid);
                        }}
                        title={speakingMsgId === (m.message_id || m.id || m.created_at || m.text) ? 'Stop speaking' : 'Listen to reply'}
                        aria-label={speakingMsgId === (m.message_id || m.id || m.created_at || m.text) ? 'Stop speaking' : 'Listen to reply'}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          padding: '0 4px',
                          cursor: 'pointer',
                          fontSize: '13px',
                          color: speakingMsgId === (m.message_id || m.id || m.created_at || m.text) ? '#dc2626' : '#0f766e',
                        }}
                      >
                        {speakingMsgId === (m.message_id || m.id || m.created_at || m.text) ? '⏹ Stop' : '🔊'}
                      </button>
                    )}
                  </div>
                )}
                <div
                  style={{
                    background: isUser ? '#0f766e' : isAi ? 'var(--ql-amber-bg)' : 'var(--ql-mint-tint)',
                    color: isUser ? '#ffffff' : 'var(--ql-ink)',
                    border: isUser
                      ? 'none'
                      : isAi
                      ? '1px solid var(--ql-amber-border)'
                      : '1px solid var(--ql-mint-border)',
                    padding: '8px 11px',
                    borderRadius: '10px',
                    fontSize: '13.5px',
                    lineHeight: 1.45,
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {m.text}

                  {/* Structured Action Cards inside AI replies */}
                  {isAi && msgActions.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '8px' }}>
                      {msgActions.map((act) => (
                        <button
                          key={act.id}
                          type="button"
                          onClick={() => handleActionButton(act.id)}
                          style={{
                            background: act.id === 'open_sos' ? 'var(--ql-danger-bg)' : 'var(--ql-surface)',
                            color: act.id === 'open_sos' ? 'var(--ql-danger-ink)' : 'var(--ql-teal-ink)',
                            border: act.id === 'open_sos' ? '1px solid var(--ql-danger-border)' : '1px solid var(--ql-mint-border)',
                            borderRadius: '8px',
                            padding: '4px 9px',
                            fontSize: '11.5px',
                            fontWeight: 700,
                          }}
                        >
                          {act.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}

        {aiReplying && (
          <div style={{ alignSelf: 'flex-start', fontSize: '12px', color: 'var(--ql-amber-ink)', fontWeight: 600 }}>
            AI is replying…
          </div>
        )}
        <div ref={threadEndRef} />
      </div>

      {/* Human Handover & Report Issue Pills */}
      <div
        style={{
          padding: '6px 10px',
          borderTop: '1px solid var(--ql-border)',
          background: 'var(--ql-surface-subtle)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '6px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          <button
            type="button"
            disabled={sending}
            onClick={() => handleHumanHandover('manager')}
            style={{
              background: 'var(--ql-mint-tint)',
              color: 'var(--ql-teal-ink)',
              border: '1px solid var(--ql-mint-border)',
              borderRadius: '999px',
              padding: '4px 10px',
              fontSize: '11.5px',
              fontWeight: 700,
            }}
          >
            Talk to Hotel Manager
          </button>
          <button
            type="button"
            disabled={sending}
            onClick={() => handleHumanHandover('issue')}
            style={{
              background: 'var(--ql-surface)',
              color: 'var(--ql-ink-muted)',
              border: '1px solid var(--ql-border-strong)',
              borderRadius: '999px',
              padding: '4px 10px',
              fontSize: '11.5px',
              fontWeight: 600,
            }}
          >
            Report Issue
          </button>
        </div>

        <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
          {ttsSupported && (
            <button
              type="button"
              onClick={() => {
                if (autoSpeak) stopSpeaking();
                setAutoSpeak((prev) => !prev);
              }}
              title="Auto-speak incoming replies"
              style={{
                background: autoSpeak ? '#0f766e' : 'var(--ql-surface)',
                border: '1px solid var(--ql-border-strong)',
                color: autoSpeak ? '#ffffff' : 'var(--ql-ink-muted)',
                borderRadius: '6px',
                padding: '3px 7px',
                fontSize: '11px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {autoSpeak ? '🔊 Auto: ON' : '🔇 Auto: OFF'}
            </button>
          )}
          {ttsSupported && speakingMsgId && (
            <button
              type="button"
              onClick={stopSpeaking}
              title="Stop voice playback"
              style={{
                background: 'var(--ql-danger-bg)',
                border: '1px solid var(--ql-danger-border)',
                color: 'var(--ql-danger-ink)',
                borderRadius: '6px',
                padding: '3px 7px',
                fontSize: '11px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              ⏹ Stop
            </button>
          )}
          <button
            type="button"
            onClick={() => setVoiceLang((prev) => (prev === 'en-IN' ? 'hi-IN' : 'en-IN'))}
            title="Switch voice recognition language"
            style={{
              background: 'var(--ql-surface)',
              border: '1px solid var(--ql-border-strong)',
              color: 'var(--ql-ink-muted)',
              borderRadius: '6px',
              padding: '3px 7px',
              fontSize: '11px',
              fontWeight: 700,
            }}
          >
            Mic: {voiceLang === 'hi-IN' ? 'HI' : 'EN'}
          </button>
        </div>
      </div>

      {(handoverNote || chatError) && (
        <div
          role={chatError ? 'alert' : 'status'}
          style={{
            background: chatError ? 'var(--ql-amber-bg)' : 'var(--ql-mint-tint)',
            borderTop: chatError ? '1px solid var(--ql-amber-border)' : '1px solid var(--ql-mint-border)',
            color: chatError ? 'var(--ql-amber-ink)' : 'var(--ql-teal-ink)',
            padding: '5px 12px',
            fontSize: '12px',
            fontWeight: 600,
          }}
        >
          {chatError || handoverNote}
        </div>
      )}

      {/* Input + Voice-to-Text Mic Button */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSend(input);
        }}
        style={{
          padding: '10px',
          borderTop: '1px solid var(--ql-border)',
          background: 'var(--ql-surface)',
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
        }}
      >
        <button
          type="button"
          onClick={handleToggleVoice}
          aria-label={isListening ? 'Stop voice input' : 'Speak query'}
          aria-pressed={isListening}
          title={
            speechSupported
              ? isListening
                ? 'Listening… tap to stop'
                : `Voice input (${voiceLang === 'hi-IN' ? 'Hindi' : 'English'})`
              : 'Voice input unsupported in this browser'
          }
          style={{
            width: '36px',
            height: '36px',
            borderRadius: '10px',
            border: isListening ? '1px solid #dc2626' : '1px solid var(--ql-border-strong)',
            background: isListening ? 'var(--ql-danger-bg)' : 'var(--ql-surface-subtle)',
            color: isListening ? 'var(--ql-danger-ink)' : 'var(--ql-teal-ink)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <svg
            width="17"
            height="17"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="9" y="2" width="6" height="12" rx="3" />
            <path d="M5 10a7 7 0 0 0 14 0" />
            <line x1="12" y1="17" x2="12" y2="22" />
            <line x1="8" y1="22" x2="16" y2="22" />
          </svg>
        </button>

        <input
          type="text"
          aria-label={isBookingMode ? 'Message hotel desk' : 'Ask Quick-Loo AI'}
          placeholder={
            isListening
              ? 'Listening…'
              : isBookingMode
              ? 'Message hotel desk…'
              : 'Ask Quick-Loo AI…'
          }
          value={input}
          onChange={(e) => setInput(e.target.value)}
          style={{
            flex: 1,
            padding: '9px 11px',
            borderRadius: '10px',
            border: '1px solid var(--ql-border-strong)',
            fontSize: '13.5px',
            background: 'var(--ql-surface)',
            color: 'var(--ql-ink)',
          }}
        />
        <button
          type="submit"
          disabled={sending || aiReplying || !input.trim()}
          className="ql-btn-primary"
          style={{ padding: '9px 14px', fontSize: '13.5px' }}
        >
          Send
        </button>
      </form>
    </aside>
  );
}
