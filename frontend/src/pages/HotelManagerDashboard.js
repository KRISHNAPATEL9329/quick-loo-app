import React, { useCallback, useEffect, useState } from 'react';
import {
  checkInToken,
  checkOutToken,
  decideToken,
  deleteRestroomGatePhoto,
  deleteRestroomPhoto,
  getAllTokens,
  getHotelChatThreads,
  getHotelComplaints,
  getHotelGroupedTokens,
  getRestroomById,
  redeemRestroomCoupon,
  resolveMediaUrl,
  sendBookingMessage,
  updateComplaintStatus,
  updateRestroomListing,
  updateRestroomOffer,
  updateRestroomStatus,
  uploadRestroomGatePhoto,
  uploadRestroomPhotos,
  verifyRestroomCoupon,
} from '../services/api';
import { computeSecondsRemaining, formatCountdownMmSs } from '../utils/offlinePassCache';
import { buildRestroomFallbackSvg } from '../utils/washroomImages';

const mapStatusToLabel = (status) => (!status || status === 'Open' ? 'Open & Ready' : status);

export default function HotelManagerDashboard({
  currentUser,
  onLogout,
  onSwitchToUserView,
  theme = 'light',
  onToggleTheme,
}) {
  const managedRestroomId = currentUser?.managed_restroom_id || '';

  const [restroom, setRestroom] = useState(null);
  const [loadingRestroom, setLoadingRestroom] = useState(true);
  const [washroomStatus, setWashroomStatus] = useState('Open & Ready');
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const [listingForm, setListingForm] = useState({
    name: '',
    address: '',
    base_fee: '10',
    is_free: false,
    hygiene: '',
    timings: 'Open 24 Hours',
    facilitiesText: 'Sanitizer, Clean Water, Tissue, Verified Partner',
    is_accessible: true,
    men: '2',
    ladies: '2',
    child: '1',
    lat: '',
    lng: '',
  });
  const [savingListing, setSavingListing] = useState(false);
  const [listingMsg, setListingMsg] = useState('');
  const [listingErr, setListingErr] = useState('');

  // Multi-photo upload (up to 5 photos) & Gate Landmark photo
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoMsg, setPhotoMsg] = useState('');
  const [photoErr, setPhotoErr] = useState('');
  const [gateFile, setGateFile] = useState(null);
  const [uploadingGate, setUploadingGate] = useState(false);
  const [gateMsg, setGateMsg] = useState('');
  const [gateErr, setGateErr] = useState('');

  // Live 1-second tick for 15-min token countdown timers
  const [tickNow, setTickNow] = useState(Date.now());

  // Token queue
  const [tokenInput, setTokenInput] = useState('');
  const [verifyMsg, setVerifyMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [tokens, setTokens] = useState([]);
  const [loadingTokens, setLoadingTokens] = useState(true);
  const [busyTokenId, setBusyTokenId] = useState(null);

  // Isolated hotel booking chats
  const [chatThreads, setChatThreads] = useState([]);
  const [activeThreadId, setActiveThreadId] = useState('');
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [chatErr, setChatErr] = useState('');

  // Per-hotel Feedback Offer & Counter Coupon Redemption
  const [offerForm, setOfferForm] = useState({
    enabled: false,
    title: '',
    terms: '',
    coupon_prefix: 'QLR',
  });
  const [savingOffer, setSavingOffer] = useState(false);
  const [offerMsg, setOfferMsg] = useState('');
  const [offerErr, setOfferErr] = useState('');

  const [couponCodeInput, setCouponCodeInput] = useState('');
  const [verifiedCoupon, setVerifiedCoupon] = useState(null);
  const [couponChecking, setCouponChecking] = useState(false);
  const [couponRedeeming, setCouponRedeeming] = useState(false);
  const [couponMsg, setCouponMsg] = useState('');
  const [couponErr, setCouponErr] = useState('');

  // Per-hotel Complaints / Issues
  const [complaints, setComplaints] = useState([]);
  const [complaintFilter, setComplaintFilter] = useState('');
  const [loadingComplaints, setLoadingComplaints] = useState(false);
  const [busyComplaintId, setBusyComplaintId] = useState('');

  // 3-tab Priority Queue (Active Inside, Waiting at Venue, Coming Soon)
  const [queueTab, setQueueTab] = useState('waiting');
  const [groupedTokens, setGroupedTokens] = useState({
    active_inside: [],
    waiting_at_venue: [],
    coming_soon: [],
    slot_summary: {},
  });

  const applyRestroomData = useCallback((doc) => {
    if (!doc) return;
    setRestroom(doc);
    setWashroomStatus(mapStatusToLabel(doc.status));
    const feeVal = Number(doc.base_fee ?? 10);
    const facArr = Array.isArray(doc.facilities)
      ? doc.facilities
      : Array.isArray(doc.amenities)
      ? doc.amenities
      : ['Sanitizer', 'Clean Water', 'Tissue'];

    setListingForm({
      name: doc.name || '',
      address: doc.address || doc.area || '',
      base_fee: String(feeVal),
      is_free: Boolean(doc.is_free) || feeVal === 0,
      hygiene: doc.hygiene || '',
      timings: doc.timings || 'Open 24 Hours',
      facilitiesText: facArr.join(', '),
      is_accessible: doc.is_accessible !== undefined ? Boolean(doc.is_accessible) : true,
      men: String(doc.slots?.men ?? 0),
      ladies: String(doc.slots?.ladies ?? 0),
      child: String(doc.slots?.child ?? 0),
      lat: doc.lat !== undefined && doc.lat !== null ? String(doc.lat) : '',
      lng: doc.lng !== undefined && doc.lng !== null ? String(doc.lng) : '',
    });

    const fo = doc.feedback_offer || {};
    setOfferForm({
      enabled: Boolean(fo.enabled),
      title: fo.title || '',
      terms: fo.terms || '',
      coupon_prefix: fo.coupon_prefix || 'QLR',
    });
  }, []);

  const loadRestroom = useCallback(async () => {
    if (!managedRestroomId) {
      setLoadingRestroom(false);
      return;
    }
    setLoadingRestroom(true);
    try {
      const res = await getRestroomById(managedRestroomId);
      const doc = res?.data || res;
      applyRestroomData(doc);
    } catch (err) {
      setListingErr(err?.response?.data?.detail || 'Could not load assigned washroom details.');
    } finally {
      setLoadingRestroom(false);
    }
  }, [managedRestroomId, applyRestroomData]);

  const loadTokens = useCallback(
    async (showLoader = false) => {
      if (!managedRestroomId) {
        setTokens([]);
        setLoadingTokens(false);
        return;
      }
      if (showLoader) setLoadingTokens(true);
      try {
        const res = await getAllTokens('ALL', 30, managedRestroomId);
        const list = Array.isArray(res?.tokens)
          ? res.tokens
          : Array.isArray(res?.data)
          ? res.data
          : [];
        setTokens(list);
        try {
          const grouped = await getHotelGroupedTokens(managedRestroomId);
          setGroupedTokens({
            active_inside: grouped?.active_inside || [],
            waiting_at_venue: grouped?.waiting_at_venue || [],
            coming_soon: grouped?.coming_soon || [],
            slot_summary: grouped?.slot_summary || {},
          });
        } catch {
          // ignore if grouped endpoint unavailable
        }
        setErrorMsg('');
      } catch (err) {
        setErrorMsg(err?.response?.data?.detail || 'Failed to load tokens from server.');
      } finally {
        if (showLoader) setLoadingTokens(false);
      }
    },
    [managedRestroomId]
  );

  const loadComplaints = useCallback(async () => {
    if (!managedRestroomId) {
      setComplaints([]);
      return;
    }
    setLoadingComplaints(true);
    try {
      const res = await getHotelComplaints(managedRestroomId, complaintFilter);
      setComplaints(Array.isArray(res?.complaints) ? res.complaints : []);
    } catch {
      setComplaints([]);
    } finally {
      setLoadingComplaints(false);
    }
  }, [managedRestroomId, complaintFilter]);

  useEffect(() => {
    loadComplaints();
  }, [loadComplaints]);

  const loadChats = useCallback(async () => {
    if (!managedRestroomId) {
      setChatThreads([]);
      return;
    }
    try {
      const res = await getHotelChatThreads(managedRestroomId);
      const threads = Array.isArray(res?.threads) ? res.threads : [];
      setChatThreads(threads);
      if (threads.length > 0) {
        setActiveThreadId((prev) =>
          prev && threads.some((t) => t.token_id === prev) ? prev : threads[0].token_id
        );
      }
    } catch (_err) {
      // ignore transient polling errors
    }
  }, [managedRestroomId]);

  useEffect(() => {
    loadRestroom();
  }, [loadRestroom]);

  useEffect(() => {
    loadTokens(true);
    loadChats();
    if (!managedRestroomId) return undefined;
    const interval = setInterval(() => {
      loadTokens(false);
      loadChats();
    }, 3000);
    return () => clearInterval(interval);
  }, [loadTokens, loadChats, managedRestroomId]);

  useEffect(() => {
    const t = setInterval(() => setTickNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const handleDecision = async (tokenObj, decision) => {
    if (!tokenObj?.token_id || !managedRestroomId) return;
    setBusyTokenId(tokenObj.token_id);
    setVerifyMsg('');
    setErrorMsg('');
    try {
      const note =
        decision === 'APPROVED'
          ? `Approved by ${currentUser?.name || 'Hotel Manager'}`
          : decision === 'CHECKED_IN'
          ? `Checked in by ${currentUser?.name || 'Hotel Manager'}`
          : decision === 'COMPLETED'
          ? `Completed by ${currentUser?.name || 'Hotel Manager'}`
          : `Rejected by ${currentUser?.name || 'Hotel Manager'}`;

      await decideToken(tokenObj.token_id, {
        decision,
        restroom_id: managedRestroomId,
        manager_note: note,
      });
      setVerifyMsg(`Token ${tokenObj.token_code} is now ${decision}.`);
      await loadTokens(false);
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || `Could not mark token as ${decision}.`);
    } finally {
      setBusyTokenId(null);
    }
  };

  const handleVerifyByCode = async (e) => {
    e.preventDefault();
    const cleaned = tokenInput.trim().toUpperCase();
    setVerifyMsg('');
    setErrorMsg('');

    if (!cleaned) {
      setErrorMsg('Enter a token code (e.g. QL-8102).');
      return;
    }

    const matched = tokens.find((t) => String(t.token_code || '').toUpperCase() === cleaned);
    if (!matched) {
      setErrorMsg(`Token ${cleaned} not found for your hotel.`);
      return;
    }

    await handleDecision(matched, 'APPROVED');
    setTokenInput('');
  };

  const handleWashroomStatusChange = async (nextLabel) => {
    if (!managedRestroomId) return;
    setWashroomStatus(nextLabel);
    setUpdatingStatus(true);
    setVerifyMsg('');
    setErrorMsg('');

    const backendStatus = nextLabel === 'Open & Ready' ? 'Open' : nextLabel;
    try {
      const res = await updateRestroomStatus(managedRestroomId, backendStatus);
      if (res?.data) applyRestroomData(res.data);
      setVerifyMsg(`Status updated to "${nextLabel}".`);
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Could not update status.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleSaveListing = async (e) => {
    e.preventDefault();
    if (!managedRestroomId) return;
    setSavingListing(true);
    setListingMsg('');
    setListingErr('');

    const facilities = listingForm.facilitiesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const payload = {
      name: listingForm.name.trim(),
      address: listingForm.address.trim(),
      is_free: Boolean(listingForm.is_free),
      base_fee: listingForm.is_free ? 0 : Number(listingForm.base_fee),
      hygiene: listingForm.hygiene.trim(),
      timings: listingForm.timings.trim() || 'Open 24 Hours',
      facilities,
      is_accessible: Boolean(listingForm.is_accessible),
      slots: {
        men: Math.max(0, parseInt(listingForm.men, 10) || 0),
        ladies: Math.max(0, parseInt(listingForm.ladies, 10) || 0),
        child: Math.max(0, parseInt(listingForm.child, 10) || 0),
      },
      lat: listingForm.lat !== '' ? Number(listingForm.lat) : undefined,
      lng: listingForm.lng !== '' ? Number(listingForm.lng) : undefined,
    };

    if (!payload.name || !payload.address || !payload.hygiene) {
      setListingErr('Name, Address, and Cleanliness label are required.');
      setSavingListing(false);
      return;
    }

    if (Number.isNaN(payload.base_fee) || payload.base_fee < 0) {
      setListingErr('Base fee must be a valid non-negative number.');
      setSavingListing(false);
      return;
    }

    try {
      const res = await updateRestroomListing(managedRestroomId, payload);
      if (res?.data) applyRestroomData(res.data);
      setListingMsg('Hotel washroom details saved.');
    } catch (err) {
      setListingErr(err?.response?.data?.detail || 'Failed to update washroom listing.');
    } finally {
      setSavingListing(false);
    }
  };

  const handleMultiPhotoUpload = async (e) => {
    e.preventDefault();
    if (!managedRestroomId) return;
    if (!selectedFiles.length) {
      setPhotoErr('Choose up to 5 image files first.');
      return;
    }

    setUploadingPhoto(true);
    setPhotoMsg('');
    setPhotoErr('');
    try {
      const res = await uploadRestroomPhotos(managedRestroomId, selectedFiles);
      if (res?.data) applyRestroomData(res.data);
      setSelectedFiles([]);
      setPhotoMsg(res?.message || 'Washroom photos uploaded.');
    } catch (err) {
      setPhotoErr(err?.response?.data?.detail || 'Failed to upload photos.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleRemovePhoto = async (imageUrl) => {
    if (!managedRestroomId) return;
    setPhotoMsg('');
    setPhotoErr('');
    try {
      const res = await deleteRestroomPhoto(managedRestroomId, imageUrl);
      if (res?.data) applyRestroomData(res.data);
      setPhotoMsg('Photo removed.');
    } catch (err) {
      setPhotoErr(err?.response?.data?.detail || 'Failed to remove photo.');
    }
  };

  const handleGatePhotoUpload = async (e) => {
    e.preventDefault();
    if (!managedRestroomId || !gateFile) {
      setGateErr('Select a Main Entrance / Gate photo first.');
      return;
    }
    setUploadingGate(true);
    setGateMsg('');
    setGateErr('');
    try {
      const res = await uploadRestroomGatePhoto(managedRestroomId, gateFile);
      if (res?.data) applyRestroomData(res.data);
      setGateFile(null);
      setGateMsg('Main entrance / gate landmark photo uploaded.');
    } catch (err) {
      setGateErr(err?.response?.data?.detail || 'Failed to upload gate photo.');
    } finally {
      setUploadingGate(false);
    }
  };

  const handleRemoveGatePhoto = async () => {
    if (!managedRestroomId) return;
    setGateMsg('');
    setGateErr('');
    try {
      const res = await deleteRestroomGatePhoto(managedRestroomId);
      if (res?.data) applyRestroomData(res.data);
      setGateMsg('Gate landmark photo removed.');
    } catch (err) {
      setGateErr(err?.response?.data?.detail || 'Failed to remove gate photo.');
    }
  };

  const handleSendManagerReply = async (e) => {
    e.preventDefault();
    const clean = replyText.trim();
    if (!clean || !activeThreadId || !managedRestroomId) return;
    setSendingReply(true);
    setChatErr('');
    try {
      await sendBookingMessage(activeThreadId, {
        sender_role: 'manager',
        sender_name: currentUser?.name || restroom?.name || 'Hotel Manager',
        text: clean,
        restroom_id: managedRestroomId,
      });
      setReplyText('');
      await loadChats();
    } catch (err) {
      setChatErr(err?.response?.data?.detail || 'Could not send reply.');
    } finally {
      setSendingReply(false);
    }
  };

  const approvedCount = tokens.filter((t) => t.status === 'APPROVED' || t.status === 'CHECKED_IN' || t.status === 'COMPLETED').length;
  const pendingCount = tokens.filter((t) => t.status === 'PENDING').length;
  const uploadedGallery = Array.isArray(restroom?.images) ? restroom.images : [];
  const gateImageUrl = restroom?.gate_image ? resolveMediaUrl(restroom.gate_image) : null;
  const activeThread = chatThreads.find((t) => t.token_id === activeThreadId) || chatThreads[0] || null;

  const inputStyle = {
    width: '100%',
    padding: '9px 11px',
    borderRadius: '10px',
    border: '1px solid var(--ql-border-strong)',
    fontSize: '13.5px',
    boxSizing: 'border-box',
  };

  return (
    <div style={{ minHeight: '100vh', background: 'var(--ql-canvas)', color: 'var(--ql-ink)' }}>
      <header
        className="ql-header"
        style={{
          padding: '12px 22px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '20px', fontWeight: 800, color: 'var(--ql-ink)' }}>
            Quick{' '}
            <span style={{ background: '#0f766e', color: '#fff', padding: '2px 9px', borderRadius: '8px' }}>
              Loo
            </span>
          </span>
          <span
            style={{
              background: 'var(--ql-mint-tint)',
              color: 'var(--ql-teal-ink)',
              border: '1px solid var(--ql-mint-border)',
              fontSize: '12px',
              fontWeight: 700,
              padding: '4px 10px',
              borderRadius: '8px',
            }}
          >
            Hotel Manager Portal
          </span>
          {managedRestroomId && (
            <span
              className="ql-surface-subtle"
              style={{
                color: 'var(--ql-ink-muted)',
                fontSize: '12px',
                fontWeight: 700,
                padding: '4px 10px',
                borderRadius: '8px',
              }}
            >
              {restroom?.name || 'Loading…'} ({managedRestroomId.slice(-6)})
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13.5px', flexWrap: 'wrap' }}>
          <strong>{currentUser?.name || 'Hotel Manager'}</strong>
          {onToggleTheme && (
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              className="ql-btn-secondary"
              style={{ padding: '7px 11px', fontSize: '13px' }}
            >
              {theme === 'dark' ? '☀ Light' : '☾ Dark'}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              loadRestroom();
              loadTokens(true);
              loadChats();
            }}
            className="ql-btn-secondary"
            style={{ padding: '7px 12px', fontSize: '13px' }}
          >
            Refresh
          </button>
          {onSwitchToUserView && (
            <button
              type="button"
              onClick={onSwitchToUserView}
              className="ql-btn-secondary"
              style={{ padding: '7px 12px', fontSize: '13px' }}
            >
              User View
            </button>
          )}
          <button
            type="button"
            onClick={onLogout}
            style={{
              background: '#ef4444',
              color: '#fff',
              border: 'none',
              padding: '7px 14px',
              borderRadius: '10px',
              fontWeight: 700,
              fontSize: '13px',
            }}
          >
            Logout
          </button>
        </div>
      </header>

      <main style={{ maxWidth: '1120px', margin: '22px auto', padding: '0 16px 48px' }}>
        {!managedRestroomId ? (
          <div
            style={{
              background: '#fef2f2',
              border: '1px solid #fecaca',
              color: '#991b1b',
              padding: '16px',
              borderRadius: '12px',
              fontSize: '14px',
              fontWeight: 600,
            }}
          >
            No assigned hotel restroom ID found. Logout and sign in again to link your isolated hotel washroom.
          </div>
        ) : (
          <>
            {/* Top KPI Row */}
            <div className="ql-stats-grid" style={{ marginBottom: '18px' }}>
              <div className="ql-card" style={{ padding: '16px' }}>
                <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 700 }}>WASHROOM STATUS</div>
                <div style={{ fontSize: '20px', fontWeight: 800, color: '#0f766e', marginTop: '4px' }}>
                  {loadingRestroom ? 'Loading…' : washroomStatus}
                </div>
              </div>
              <div className="ql-card" style={{ padding: '16px' }}>
                <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 700 }}>PENDING TOKENS</div>
                <div style={{ fontSize: '22px', fontWeight: 800, color: '#b45309', marginTop: '4px' }}>
                  {pendingCount}
                </div>
              </div>
              <div className="ql-card" style={{ padding: '16px' }}>
                <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 700 }}>APPROVED TOKENS</div>
                <div style={{ fontSize: '22px', fontWeight: 800, color: '#0f766e', marginTop: '4px' }}>
                  {approvedCount}
                </div>
              </div>
              <div className="ql-card" style={{ padding: '16px' }}>
                <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 700 }}>UPLOADED PHOTOS</div>
                <div style={{ fontSize: '22px', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>
                  {uploadedGallery.length} / 5
                </div>
              </div>
            </div>

            {/* Verify Token & Update Status */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))',
                gap: '16px',
                marginBottom: '18px',
              }}
            >
              <div className="ql-card" style={{ padding: '18px' }}>
                <h3 style={{ margin: '0 0 8px', fontSize: '17px' }}>Verify &amp; Approve Token</h3>
                <form onSubmit={handleVerifyByCode} style={{ display: 'flex', gap: '8px' }}>
                  <input
                    type="text"
                    placeholder="e.g. QL-8102"
                    value={tokenInput}
                    onChange={(e) => setTokenInput(e.target.value)}
                    style={{ ...inputStyle, flex: 1 }}
                  />
                  <button type="submit" className="ql-btn-primary" style={{ padding: '9px 16px', fontSize: '13.5px' }}>
                    Approve
                  </button>
                </form>
                {verifyMsg && (
                  <div style={{ marginTop: '8px', fontSize: '13px', fontWeight: 700, color: '#0f766e' }}>{verifyMsg}</div>
                )}
                {errorMsg && (
                  <div style={{ marginTop: '8px', fontSize: '13px', fontWeight: 700, color: '#dc2626' }}>{errorMsg}</div>
                )}
              </div>

              <div className="ql-card" style={{ padding: '18px' }}>
                <h3 style={{ margin: '0 0 8px', fontSize: '17px' }}>Availability Status</h3>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  {['Open & Ready', 'Cleaning / Busy', 'Temporarily Closed'].map((status) => (
                    <button
                      key={status}
                      type="button"
                      disabled={updatingStatus}
                      onClick={() => handleWashroomStatusChange(status)}
                      style={{
                        padding: '9px 12px',
                        borderRadius: '10px',
                        border: washroomStatus === status ? '1px solid #0f766e' : '1px solid #cbd5e1',
                        background: washroomStatus === status ? '#0f766e' : '#ffffff',
                        color: washroomStatus === status ? '#ffffff' : '#334155',
                        fontWeight: 600,
                        fontSize: '13px',
                      }}
                    >
                      {status}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Listing Setup & Multi-Photo Upload */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
                gap: '16px',
                marginBottom: '18px',
              }}
            >
              <div className="ql-card" style={{ padding: '18px' }}>
                <h3 style={{ margin: '0 0 12px', fontSize: '17px' }}>Hotel Washroom Details</h3>
                <form onSubmit={handleSaveListing} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>
                      Hotel / Washroom Name
                    </label>
                    <input
                      type="text"
                      value={listingForm.name}
                      onChange={(e) => setListingForm((p) => ({ ...p, name: e.target.value }))}
                      style={inputStyle}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>
                      Address
                    </label>
                    <input
                      type="text"
                      value={listingForm.address}
                      onChange={(e) => setListingForm((p) => ({ ...p, address: e.target.value }))}
                      style={inputStyle}
                    />
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>
                        Pricing
                      </label>
                      <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                        <button
                          type="button"
                          onClick={() => setListingForm((p) => ({ ...p, is_free: !p.is_free }))}
                          style={{
                            padding: '9px 10px',
                            borderRadius: '10px',
                            border: listingForm.is_free ? '1px solid #0f766e' : '1px solid #cbd5e1',
                            background: listingForm.is_free ? '#ecfdf5' : '#ffffff',
                            color: listingForm.is_free ? '#0f766e' : '#475569',
                            fontWeight: 700,
                            fontSize: '12.5px',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {listingForm.is_free ? 'Free ✓' : 'Paid'}
                        </button>
                        {!listingForm.is_free && (
                          <input
                            type="number"
                            min="0"
                            value={listingForm.base_fee}
                            onChange={(e) => setListingForm((p) => ({ ...p, base_fee: e.target.value }))}
                            style={inputStyle}
                            placeholder="₹"
                          />
                        )}
                      </div>
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>
                        Open Timings
                      </label>
                      <input
                        type="text"
                        value={listingForm.timings}
                        onChange={(e) => setListingForm((p) => ({ ...p, timings: e.target.value }))}
                        placeholder="e.g. Open 24 Hours"
                        style={inputStyle}
                      />
                    </div>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>
                      Cleanliness Status
                    </label>
                    <input
                      type="text"
                      value={listingForm.hygiene}
                      onChange={(e) => setListingForm((p) => ({ ...p, hygiene: e.target.value }))}
                      placeholder="e.g. Sanitized & Clean"
                      style={inputStyle}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>
                      Facilities (comma-separated)
                    </label>
                    <input
                      type="text"
                      value={listingForm.facilitiesText}
                      onChange={(e) => setListingForm((p) => ({ ...p, facilitiesText: e.target.value }))}
                      placeholder="Sanitizer, Clean Water, Tissue, Baby Care"
                      style={inputStyle}
                    />
                  </div>

                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13.5px', fontWeight: 600 }}>
                    <input
                      type="checkbox"
                      checked={listingForm.is_accessible}
                      onChange={(e) => setListingForm((p) => ({ ...p, is_accessible: e.target.checked }))}
                    />
                    <span>Wheelchair / Step-Free Accessible</span>
                  </label>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                    {[
                      { key: 'men', label: 'Men' },
                      { key: 'ladies', label: 'Ladies' },
                      { key: 'child', label: 'Child' },
                    ].map((s) => (
                      <div key={s.key}>
                        <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#475569', marginBottom: '3px' }}>
                          {s.label}
                        </label>
                        <input
                          type="number"
                          min="0"
                          value={listingForm[s.key]}
                          onChange={(e) => setListingForm((p) => ({ ...p, [s.key]: e.target.value }))}
                          style={inputStyle}
                        />
                      </div>
                    ))}
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#475569', marginBottom: '3px' }}>
                        Latitude
                      </label>
                      <input
                        type="number"
                        step="any"
                        value={listingForm.lat}
                        onChange={(e) => setListingForm((p) => ({ ...p, lat: e.target.value }))}
                        style={inputStyle}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#475569', marginBottom: '3px' }}>
                        Longitude
                      </label>
                      <input
                        type="number"
                        step="any"
                        value={listingForm.lng}
                        onChange={(e) => setListingForm((p) => ({ ...p, lng: e.target.value }))}
                        style={inputStyle}
                      />
                    </div>
                  </div>

                  <button type="submit" disabled={savingListing} className="ql-btn-primary" style={{ padding: '10px 16px', fontSize: '13.5px' }}>
                    {savingListing ? 'Saving…' : 'Save Details'}
                  </button>

                  {listingMsg && <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#0f766e' }}>{listingMsg}</div>}
                  {listingErr && <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#dc2626' }}>{listingErr}</div>}
                </form>
              </div>

              {/* Multi-Photo Gallery Manager (up to 5 photos) */}
              <div className="ql-card" style={{ padding: '18px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                  <h3 style={{ margin: 0, fontSize: '17px' }}>Washroom Photos ({uploadedGallery.length}/5)</h3>
                </div>

                {uploadedGallery.length === 0 ? (
                  <div
                    style={{
                      borderRadius: '10px',
                      overflow: 'hidden',
                      border: '1px solid #e2e8f0',
                      marginBottom: '12px',
                      background: '#f1f5f9',
                    }}
                  >
                    <img
                      src={buildRestroomFallbackSvg(restroom?.name || 'Partner Washroom')}
                      alt="No photos uploaded yet"
                      style={{ width: '100%', height: '180px', objectFit: 'cover', display: 'block' }}
                    />
                  </div>
                ) : (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))',
                      gap: '10px',
                      marginBottom: '14px',
                    }}
                  >
                    {uploadedGallery.map((url, idx) => {
                      const fullUrl = resolveMediaUrl(url) || buildRestroomFallbackSvg(restroom?.name);
                      return (
                        <div
                          key={`${url}-${idx}`}
                          style={{
                            position: 'relative',
                            borderRadius: '10px',
                            overflow: 'hidden',
                            border: '1px solid #cbd5e1',
                            background: '#f8fafc',
                          }}
                        >
                          <img
                            src={fullUrl}
                            alt={`Washroom ${idx + 1}`}
                            style={{ width: '100%', height: '95px', objectFit: 'cover', display: 'block' }}
                          />
                          <button
                            type="button"
                            onClick={() => handleRemovePhoto(url)}
                            aria-label={`Remove photo ${idx + 1}`}
                            style={{
                              position: 'absolute',
                              top: '5px',
                              right: '5px',
                              width: '24px',
                              height: '24px',
                              borderRadius: '6px',
                              border: 'none',
                              background: 'rgba(15, 23, 42, 0.8)',
                              color: '#ffffff',
                              fontSize: '12px',
                              fontWeight: 700,
                            }}
                          >
                            ✕
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                <form onSubmit={handleMultiPhotoUpload} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <input
                    type="file"
                    multiple
                    accept="image/*"
                    onChange={(e) => {
                      setSelectedFiles(Array.from(e.target.files || []));
                      setPhotoMsg('');
                      setPhotoErr('');
                    }}
                    style={{ fontSize: '13px' }}
                  />
                  {selectedFiles.length > 0 && (
                    <div style={{ fontSize: '12.5px', color: '#475569' }}>
                      {selectedFiles.length} file(s) ready to upload
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={uploadingPhoto || selectedFiles.length === 0 || uploadedGallery.length >= 5}
                    className="ql-btn-primary"
                    style={{ padding: '10px 16px', fontSize: '13.5px' }}
                  >
                    {uploadingPhoto ? 'Uploading…' : 'Upload Photos (Max 5)'}
                  </button>

                  {photoMsg && <div style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--ql-teal-ink)' }}>{photoMsg}</div>}
                  {photoErr && <div style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--ql-danger-ink)' }}>{photoErr}</div>}
                </form>

                {/* Dedicated Main Entrance / Gate Landmark Photo Slot */}
                <div style={{ borderTop: '1px solid var(--ql-border)', marginTop: '18px', paddingTop: '16px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: 'var(--ql-ink)' }}>
                      Main Entrance / Gate Landmark Photo
                    </h4>
                    <span style={{ fontSize: '11.5px', fontWeight: 600, color: 'var(--ql-ink-subtle)' }}>
                      Shown on user pass &amp; map
                    </span>
                  </div>

                  {gateImageUrl ? (
                    <div style={{ position: 'relative', borderRadius: '10px', overflow: 'hidden', border: '1px solid var(--ql-border)', marginBottom: '10px' }}>
                      <img
                        src={gateImageUrl}
                        alt="Main entrance gate landmark"
                        style={{ width: '100%', height: '140px', objectFit: 'cover', display: 'block' }}
                      />
                      <button
                        type="button"
                        onClick={handleRemoveGatePhoto}
                        style={{
                          position: 'absolute',
                          top: '8px',
                          right: '8px',
                          padding: '4px 9px',
                          borderRadius: '8px',
                          border: 'none',
                          background: 'rgba(15, 23, 42, 0.82)',
                          color: '#ffffff',
                          fontSize: '12px',
                          fontWeight: 700,
                        }}
                      >
                        Remove Gate Photo
                      </button>
                    </div>
                  ) : (
                    <div
                      className="ql-surface-subtle"
                      style={{
                        borderStyle: 'dashed',
                        borderRadius: '10px',
                        padding: '12px',
                        fontSize: '12.5px',
                        color: 'var(--ql-ink-muted)',
                        marginBottom: '10px',
                      }}
                    >
                      No gate photo uploaded yet. Add a clear photo of your hotel gate or signage so travelers spot it easily from the road.
                    </div>
                  )}

                  <form onSubmit={handleGatePhotoUpload} style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        setGateFile(e.target.files?.[0] || null);
                        setGateMsg('');
                        setGateErr('');
                      }}
                      style={{ flex: '1 1 180px', fontSize: '12.5px' }}
                    />
                    <button
                      type="submit"
                      disabled={uploadingGate || !gateFile}
                      className="ql-btn-secondary"
                      style={{ padding: '8px 14px', fontSize: '13px' }}
                    >
                      {uploadingGate ? 'Uploading…' : 'Upload Gate Photo'}
                    </button>
                  </form>
                  {gateMsg && <div style={{ marginTop: '6px', fontSize: '12.5px', fontWeight: 700, color: 'var(--ql-teal-ink)' }}>{gateMsg}</div>}
                  {gateErr && <div style={{ marginTop: '6px', fontSize: '12.5px', fontWeight: 700, color: 'var(--ql-danger-ink)' }}>{gateErr}</div>}
                </div>
              </div>
            </div>

            {/* Live Guest Booking Chats (Strict Hotel Isolation) */}
            <div className="ql-card" style={{ padding: '18px', marginBottom: '18px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
                <h3 style={{ margin: 0, fontSize: '17px' }}>
                  Guest Booking Chat ({chatThreads.length})
                </h3>
                <span style={{ fontSize: '12.5px', color: '#64748b' }}>
                  Isolated to {restroom?.name || 'this hotel'} · Direct reply pauses AI auto-reply
                </span>
              </div>

              {chatThreads.length === 0 ? (
                <div style={{ fontSize: '13.5px', color: '#64748b', background: '#f8fafc', padding: '12px', borderRadius: '10px' }}>
                  No guest bookings yet. Messages sent by guests after booking appear here.
                </div>
              ) : (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'minmax(220px, 0.36fr) 1fr',
                    gap: '14px',
                  }}
                >
                  {/* Threads List */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '300px', overflowY: 'auto' }}>
                    {chatThreads.map((th) => {
                      const active = th.token_id === activeThread?.token_id;
                      return (
                        <button
                          key={th.token_id}
                          type="button"
                          onClick={() => setActiveThreadId(th.token_id)}
                          style={{
                            textAlign: 'left',
                            padding: '10px 12px',
                            borderRadius: '10px',
                            border: active ? '1.5px solid #0f766e' : '1px solid #e2e8f0',
                            background: active ? '#ecfdf5' : '#f8fafc',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '13px', fontWeight: 700, color: '#0f172a' }}>
                            <span>{th.token_code} · {th.user_name}</span>
                            <span style={{ fontSize: '11px', color: '#0f766e' }}>{th.message_count}</span>
                          </div>
                          <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {th.last_message ? th.last_message.text : 'No messages yet'}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Active Chat Thread */}
                  <div
                    style={{
                      border: '1px solid #e2e8f0',
                      borderRadius: '12px',
                      background: '#f8fafc',
                      display: 'flex',
                      flexDirection: 'column',
                      height: '300px',
                      overflow: 'hidden',
                    }}
                  >
                    <div style={{ flex: 1, padding: '12px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {!activeThread || activeThread.messages.length === 0 ? (
                        <div style={{ fontSize: '13px', color: '#64748b' }}>
                          No messages in {activeThread?.token_code}. Send a proactive welcome note below.
                        </div>
                      ) : (
                        activeThread.messages.map((m) => {
                          const isMgr = m.sender_role === 'manager';
                          const isAi = m.is_ai || m.sender_role === 'ai_assistant';
                          return (
                            <div
                              key={m.message_id}
                              style={{
                                alignSelf: isMgr ? 'flex-end' : 'flex-start',
                                maxWidth: '82%',
                              }}
                            >
                              <div style={{ fontSize: '11px', fontWeight: 700, color: isAi ? '#b45309' : isMgr ? '#0f766e' : '#475569', marginBottom: '2px' }}>
                                {isAi ? '🤖 AI Desk' : isMgr ? 'You (Manager)' : m.sender_name}
                              </div>
                              <div
                                style={{
                                  background: isMgr ? '#0f766e' : isAi ? '#fffbeb' : '#ffffff',
                                  color: isMgr ? '#ffffff' : '#0f172a',
                                  border: isMgr ? 'none' : '1px solid #e2e8f0',
                                  padding: '8px 11px',
                                  borderRadius: '10px',
                                  fontSize: '13px',
                                  lineHeight: 1.4,
                                }}
                              >
                                {m.text}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>

                    {chatErr && (
                      <div style={{ padding: '4px 12px', fontSize: '12px', color: '#dc2626', fontWeight: 600 }}>
                        {chatErr}
                      </div>
                    )}

                    <form
                      onSubmit={handleSendManagerReply}
                      style={{ padding: '8px 10px', borderTop: '1px solid #e2e8f0', background: '#ffffff', display: 'flex', gap: '8px' }}
                    >
                      <input
                        type="text"
                        placeholder={activeThread ? `Reply to ${activeThread.user_name}…` : 'Select a booking…'}
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                        style={{ ...inputStyle, flex: 1 }}
                      />
                      <button
                        type="submit"
                        disabled={sendingReply || !replyText.trim() || !activeThread}
                        className="ql-btn-primary"
                        style={{ padding: '8px 14px', fontSize: '13px' }}
                      >
                        Reply
                      </button>
                    </form>
                  </div>
                </div>
              )}
            </div>

            {/* Live Customer Washroom Tokens */}
            <div className="ql-card" style={{ padding: '18px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
                <h3 style={{ margin: 0, fontSize: '17px' }}>
                  Token Queue ({tokens.length})
                </h3>
                <span style={{ fontSize: '12.5px', color: '#64748b' }}>
                  Filtered to {restroom?.name || 'your washroom'}
                </span>
              </div>

              {loadingTokens ? (
                <div style={{ fontSize: '13px', color: '#64748b' }}>Loading tokens…</div>
              ) : tokens.length === 0 ? (
                <div style={{ fontSize: '13px', color: '#64748b', background: '#f8fafc', padding: '12px', borderRadius: '10px' }}>
                  No tokens booked for this washroom yet.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {tokens.map((t) => {
                    const isBusy = busyTokenId === t.token_id;
                    const secsLeft =
                      (t.status === 'PENDING' || t.status === 'APPROVED') && !t.checked_in_at
                        ? computeSecondsRemaining(t.expires_at, t.remaining_seconds)
                        : null;
                    // Reference tickNow so countdown ticks every second
                    void tickNow;

                    const badgeStyle =
                      t.status === 'APPROVED' || t.status === 'CHECKED_IN' || t.status === 'COMPLETED'
                        ? { background: 'var(--ql-mint-tint)', color: 'var(--ql-teal-ink)', border: '1px solid var(--ql-mint-border)' }
                        : t.status === 'REJECTED'
                        ? { background: 'var(--ql-danger-bg)', color: 'var(--ql-danger-ink)', border: '1px solid var(--ql-danger-border)' }
                        : t.status === 'EXPIRED'
                        ? { background: 'var(--ql-surface-subtle)', color: 'var(--ql-ink-muted)', border: '1px solid var(--ql-border)' }
                        : { background: 'var(--ql-amber-bg)', color: 'var(--ql-amber-ink)', border: '1px solid var(--ql-amber-border)' };

                    return (
                      <div
                        key={t.token_id}
                        className="ql-surface-subtle"
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          gap: '10px',
                          padding: '10px 12px',
                          borderRadius: '10px',
                          fontSize: '13.5px',
                        }}
                      >
                        <div>
                          <strong>{t.token_code}</strong>{' '}
                          <span style={{ color: 'var(--ql-ink-muted)' }}>· {t.user_name || 'Guest'}</span>
                          {t.queue_position ? (
                            <span style={{ color: 'var(--ql-ink-subtle)', fontSize: '12px' }}> · #{t.queue_position}</span>
                          ) : null}
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          {secsLeft !== null && (
                            <span
                              style={{
                                padding: '3px 8px',
                                borderRadius: '6px',
                                fontSize: '11.5px',
                                fontWeight: 800,
                                background: 'var(--ql-surface)',
                                color: secsLeft <= 120 ? 'var(--ql-danger-ink)' : 'var(--ql-amber-ink)',
                                border: '1px solid var(--ql-border)',
                              }}
                            >
                              ⏱ {formatCountdownMmSs(secsLeft)}
                            </span>
                          )}

                          <span
                            style={{
                              padding: '3px 9px',
                              borderRadius: '6px',
                              fontWeight: 700,
                              fontSize: '11.5px',
                              ...badgeStyle,
                            }}
                          >
                            {t.status}
                          </span>

                          {t.status === 'PENDING' && (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleDecision(t, 'APPROVED')}
                                className="ql-btn-primary"
                                style={{ padding: '6px 12px', fontSize: '12px' }}
                              >
                                {isBusy ? '…' : 'Approve'}
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleDecision(t, 'REJECTED')}
                                style={{
                                  padding: '6px 12px',
                                  borderRadius: '8px',
                                  border: 'none',
                                  background: '#dc2626',
                                  color: '#fff',
                                  fontWeight: 700,
                                  fontSize: '12px',
                                }}
                              >
                                {isBusy ? '…' : 'Reject'}
                              </button>
                            </>
                          )}

                          {t.status === 'APPROVED' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDecision(t, 'CHECKED_IN')}
                              className="ql-btn-primary"
                              style={{ padding: '6px 12px', fontSize: '12px' }}
                            >
                              {isBusy ? '…' : 'Check In'}
                            </button>
                          )}

                          {(t.status === 'APPROVED' || t.status === 'CHECKED_IN') && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDecision(t, 'COMPLETED')}
                              className="ql-btn-secondary"
                              style={{ padding: '6px 12px', fontSize: '12px' }}
                            >
                              {isBusy ? '…' : 'Complete'}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Per-hotel Offer After Feedback & Counter Coupon Verification */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '16px', marginTop: '16px' }}>
              <div className="ql-card" style={{ padding: '18px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                  <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>🎁 Offer After Feedback</h3>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontSize: '13px', fontWeight: 600 }}>
                    <input
                      type="checkbox"
                      checked={offerForm.enabled}
                      onChange={(e) => setOfferForm((prev) => ({ ...prev, enabled: e.target.checked }))}
                    />
                    {offerForm.enabled ? 'Active' : 'Off'}
                  </label>
                </div>
                <p style={{ margin: '0 0 12px', fontSize: '12px', color: 'var(--ql-text-muted)' }}>
                  Reward guests who submit feedback for this hotel with a single-use counter coupon.
                </p>

                <div style={{ display: 'grid', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px' }}>Offer Title</label>
                    <input
                      type="text"
                      className="ql-input"
                      placeholder="e.g., 10% off on Tea/Snacks"
                      value={offerForm.title}
                      onChange={(e) => setOfferForm((prev) => ({ ...prev, title: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px' }}>Short Terms / Validity</label>
                    <input
                      type="text"
                      className="ql-input"
                      placeholder="e.g., Valid today only at counter"
                      value={offerForm.terms}
                      onChange={(e) => setOfferForm((prev) => ({ ...prev, terms: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px' }}>Optional Coupon Prefix</label>
                    <input
                      type="text"
                      className="ql-input"
                      maxLength={10}
                      placeholder="e.g., CHAI10"
                      value={offerForm.coupon_prefix}
                      onChange={(e) => setOfferForm((prev) => ({ ...prev, coupon_prefix: e.target.value.toUpperCase() }))}
                    />
                  </div>
                </div>

                {offerMsg && <p style={{ margin: '10px 0 0', fontSize: '12px', color: '#0f766e', fontWeight: 600 }}>{offerMsg}</p>}
                {offerErr && <p style={{ margin: '10px 0 0', fontSize: '12px', color: '#dc2626', fontWeight: 600 }}>{offerErr}</p>}

                <button
                  type="button"
                  disabled={savingOffer || !managedRestroomId}
                  className="ql-btn-primary"
                  style={{ marginTop: '12px', width: '100%' }}
                  onClick={async () => {
                    if (!managedRestroomId) return;
                    setSavingOffer(true);
                    setOfferMsg('');
                    setOfferErr('');
                    try {
                      const res = await updateRestroomOffer(managedRestroomId, offerForm);
                      if (res?.data) applyRestroomData(res.data);
                      setOfferMsg('Feedback offer saved for this hotel.');
                    } catch (err) {
                      setOfferErr(err?.response?.data?.detail || 'Failed to save offer.');
                    } finally {
                      setSavingOffer(false);
                    }
                  }}
                >
                  {savingOffer ? 'Saving…' : 'Save Feedback Offer'}
                </button>
              </div>

              <div className="ql-card" style={{ padding: '18px' }}>
                <h3 style={{ margin: '0 0 8px', fontSize: '16px', fontWeight: 700 }}>🎟️ Verify / Redeem Coupon</h3>
                <p style={{ margin: '0 0 12px', fontSize: '12px', color: 'var(--ql-text-muted)' }}>
                  Check a guest's coupon code at the counter and mark it as redeemed.
                </p>

                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    type="text"
                    className="ql-input"
                    placeholder="Enter code (e.g., CHAI10-A1B2C3)"
                    value={couponCodeInput}
                    onChange={(e) => {
                      setCouponCodeInput(e.target.value.toUpperCase());
                      setVerifiedCoupon(null);
                      setCouponMsg('');
                      setCouponErr('');
                    }}
                  />
                  <button
                    type="button"
                    disabled={couponChecking || !couponCodeInput.trim() || !managedRestroomId}
                    className="ql-btn-secondary"
                    onClick={async () => {
                      setCouponChecking(true);
                      setCouponMsg('');
                      setCouponErr('');
                      setVerifiedCoupon(null);
                      try {
                        const res = await verifyRestroomCoupon(managedRestroomId, couponCodeInput.trim());
                        setVerifiedCoupon(res?.coupon || null);
                      } catch (err) {
                        setCouponErr(err?.response?.data?.detail || 'Coupon not found for this hotel.');
                      } finally {
                        setCouponChecking(false);
                      }
                    }}
                  >
                    {couponChecking ? '…' : 'Check'}
                  </button>
                </div>

                {verifiedCoupon && (
                  <div style={{ marginTop: '12px', padding: '12px', borderRadius: '10px', border: '1px solid var(--ql-border)', background: 'var(--ql-surface-soft)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                      <strong style={{ fontSize: '14px', letterSpacing: '0.5px' }}>{verifiedCoupon.code}</strong>
                      <span
                        style={{
                          fontSize: '11px',
                          fontWeight: 700,
                          padding: '2px 8px',
                          borderRadius: '999px',
                          background: verifiedCoupon.status === 'active' ? 'rgba(15, 118, 110, 0.14)' : 'rgba(220, 38, 38, 0.12)',
                          color: verifiedCoupon.status === 'active' ? '#0f766e' : '#dc2626',
                        }}
                      >
                        {verifiedCoupon.status === 'active' ? 'VALID & ACTIVE' : 'ALREADY REDEEMED'}
                      </span>
                    </div>
                    <div style={{ fontSize: '13px', fontWeight: 600 }}>{verifiedCoupon.offer_title}</div>
                    {verifiedCoupon.offer_terms && (
                      <div style={{ fontSize: '12px', color: 'var(--ql-text-muted)', marginTop: '2px' }}>{verifiedCoupon.offer_terms}</div>
                    )}
                    <div style={{ fontSize: '11px', color: 'var(--ql-text-muted)', marginTop: '6px' }}>
                      Guest: {verifiedCoupon.user_name || 'Guest'}
                    </div>
                    {verifiedCoupon.status === 'active' && (
                      <button
                        type="button"
                        disabled={couponRedeeming}
                        className="ql-btn-primary"
                        style={{ marginTop: '10px', width: '100%' }}
                        onClick={async () => {
                          setCouponRedeeming(true);
                          setCouponMsg('');
                          setCouponErr('');
                          try {
                            const res = await redeemRestroomCoupon(managedRestroomId, verifiedCoupon.code);
                            setVerifiedCoupon(res?.coupon || null);
                            setCouponMsg(res?.message || 'Coupon marked as Redeemed!');
                          } catch (err) {
                            setCouponErr(err?.response?.data?.detail || 'Could not redeem coupon.');
                          } finally {
                            setCouponRedeeming(false);
                          }
                        }}
                      >
                        {couponRedeeming ? 'Redeeming…' : 'Mark as Redeemed'}
                      </button>
                    )}
                  </div>
                )}

                {couponMsg && <p style={{ margin: '10px 0 0', fontSize: '12px', color: '#0f766e', fontWeight: 600 }}>{couponMsg}</p>}
                {couponErr && <p style={{ margin: '10px 0 0', fontSize: '12px', color: '#dc2626', fontWeight: 600 }}>{couponErr}</p>}
              </div>
            </div>

            {/* Fair Priority Queue: Active Inside / Waiting at Venue / Coming Soon */}
            <div className="ql-card" style={{ padding: '18px', marginTop: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>🚦 Priority Stall Queue</h3>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => setQueueTab('active')}
                    className={queueTab === 'active' ? 'ql-btn-primary' : 'ql-btn-secondary'}
                    style={{ padding: '5px 10px', fontSize: '12px' }}
                  >
                    Active Inside ({groupedTokens.active_inside.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setQueueTab('waiting')}
                    className={queueTab === 'waiting' ? 'ql-btn-primary' : 'ql-btn-secondary'}
                    style={{ padding: '5px 10px', fontSize: '12px' }}
                  >
                    Waiting at Venue ({groupedTokens.waiting_at_venue.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setQueueTab('coming')}
                    className={queueTab === 'coming' ? 'ql-btn-primary' : 'ql-btn-secondary'}
                    style={{ padding: '5px 10px', fontSize: '12px' }}
                  >
                    Coming Soon ({groupedTokens.coming_soon.length})
                  </button>
                </div>
              </div>

              {(() => {
                const list =
                  queueTab === 'active'
                    ? groupedTokens.active_inside
                    : queueTab === 'waiting'
                    ? groupedTokens.waiting_at_venue
                    : groupedTokens.coming_soon;
                if (list.length === 0) {
                  return (
                    <p style={{ fontSize: '13px', color: 'var(--ql-text-muted)', margin: 0 }}>
                      No users in this queue right now.
                    </p>
                  );
                }
                return (
                  <div style={{ display: 'grid', gap: '8px' }}>
                    {list.map((t) => {
                      const secs = computeSecondsRemaining(t.expires_at, t.remaining_seconds);
                      return (
                        <div
                          key={t.token_id}
                          style={{
                            padding: '10px 12px',
                            borderRadius: '10px',
                            border: '1px solid var(--ql-border)',
                            background: 'var(--ql-surface-soft)',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '10px',
                            flexWrap: 'wrap',
                          }}
                        >
                          <div>
                            <div style={{ fontSize: '13.5px', fontWeight: 700 }}>
                              {t.token_code} · {t.user_name || 'Guest'} ({String(t.category || 'men').toUpperCase()})
                            </div>
                            <div style={{ fontSize: '12px', color: 'var(--ql-text-muted)' }}>
                              Status: <strong>{t.status}</strong> · Timer: {formatCountdownMmSs(secs)}
                              {t.distance_meters != null ? ` · ${Math.round(t.distance_meters)}m away` : ''}
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: '6px' }}>
                            {queueTab === 'active' && (
                              <button
                                type="button"
                                className="ql-btn-secondary"
                                style={{ padding: '5px 10px', fontSize: '12px' }}
                                onClick={async () => {
                                  await checkOutToken(t.token_id);
                                  await loadTokens(false);
                                }}
                              >
                                Check-Out
                              </button>
                            )}
                            {queueTab === 'waiting' && (
                              <button
                                type="button"
                                className="ql-btn-primary"
                                style={{ padding: '5px 10px', fontSize: '12px' }}
                                onClick={async () => {
                                  await checkInToken(t.token_id);
                                  await loadTokens(false);
                                }}
                              >
                                Check-In (Assign Stall)
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>

            {/* Per-hotel Complaints / Issues */}
            <div className="ql-card" style={{ padding: '18px', marginTop: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>🛠️ Complaints / Issues</h3>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {['', 'OPEN', 'IN_PROGRESS', 'RESOLVED'].map((st) => (
                    <button
                      key={st || 'ALL'}
                      type="button"
                      onClick={() => setComplaintFilter(st)}
                      className={complaintFilter === st ? 'ql-btn-primary' : 'ql-btn-secondary'}
                      style={{ padding: '4px 10px', fontSize: '12px' }}
                    >
                      {st || 'ALL'}
                    </button>
                  ))}
                </div>
              </div>

              {loadingComplaints ? (
                <p style={{ fontSize: '13px', color: 'var(--ql-text-muted)' }}>Loading complaints…</p>
              ) : complaints.length === 0 ? (
                <p style={{ fontSize: '13px', color: 'var(--ql-text-muted)', margin: 0 }}>
                  No complaints found for this hotel.
                </p>
              ) : (
                <div style={{ display: 'grid', gap: '10px' }}>
                  {complaints.map((c) => {
                    const isBusy = busyComplaintId === c.id;
                    return (
                      <div
                        key={c.id}
                        style={{
                          padding: '12px',
                          borderRadius: '10px',
                          border: '1px solid var(--ql-border)',
                          background: 'var(--ql-surface-soft)',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'flex-start',
                          gap: '12px',
                          flexWrap: 'wrap',
                        }}
                      >
                        <div style={{ flex: 1, minWidth: '220px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '4px' }}>
                            <strong style={{ fontSize: '13.5px' }}>{c.category}</strong>
                            <span style={{ fontSize: '11px', fontWeight: 700, padding: '2px 7px', borderRadius: '999px', background: 'rgba(245, 158, 11, 0.14)', color: '#b45309' }}>
                              {c.severity}
                            </span>
                            <span style={{ fontSize: '11px', fontWeight: 700, padding: '2px 7px', borderRadius: '999px', background: c.status === 'RESOLVED' ? 'rgba(15, 118, 110, 0.14)' : 'rgba(220, 38, 38, 0.12)', color: c.status === 'RESOLVED' ? '#0f766e' : '#dc2626' }}>
                              {c.status}
                            </span>
                          </div>
                          <p style={{ margin: '0 0 4px', fontSize: '13px' }}>{c.description}</p>
                          <div style={{ fontSize: '11.5px', color: 'var(--ql-text-muted)' }}>
                            Guest: {c.user_name || 'Guest'}{c.token_id ? ` · Token: ${c.token_id}` : ''}
                          </div>
                        </div>

                        <div style={{ display: 'flex', gap: '6px' }}>
                          {c.status === 'OPEN' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              className="ql-btn-secondary"
                              style={{ padding: '5px 10px', fontSize: '12px' }}
                              onClick={async () => {
                                setBusyComplaintId(c.id);
                                try {
                                  await updateComplaintStatus(c.id, { status: 'IN_PROGRESS' });
                                  await loadComplaints();
                                } finally {
                                  setBusyComplaintId('');
                                }
                              }}
                            >
                              {isBusy ? '…' : 'In Progress'}
                            </button>
                          )}
                          {c.status !== 'RESOLVED' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              className="ql-btn-primary"
                              style={{ padding: '5px 10px', fontSize: '12px' }}
                              onClick={async () => {
                                setBusyComplaintId(c.id);
                                try {
                                  await updateComplaintStatus(c.id, { status: 'RESOLVED' });
                                  await loadComplaints();
                                } finally {
                                  setBusyComplaintId('');
                                }
                              }}
                            >
                              {isBusy ? '…' : 'Resolve'}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
