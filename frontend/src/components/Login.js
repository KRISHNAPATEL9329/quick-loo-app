import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  getAuthCaptcha,
  getAuthConfig,
  googleLogin,
  loginUser,
  registerUser,
  resetUserPassword,
  sendOtp,
  verifyOtp,
} from '../services/api';
import { DEFAULT_FALLBACK_COORDS, getUserLiveLocation } from '../utils/locationHelper';

const SEEDED_MANAGERS = [
  { label: 'Hotel 1 (MP Nagar)', email: 'manager1@quickloo.local' },
  { label: 'Hotel 2 (Ashoka Garden)', email: 'manager2@quickloo.local' },
  { label: 'Hotel 3 (Rani Kamlapati)', email: 'manager3@quickloo.local' },
  { label: 'Hotel 4 (New Market)', email: 'manager4@quickloo.local' },
];

const EMAIL_REGEX = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

const formatCountdown = (seconds) => {
  const safe = Math.max(0, Number(seconds) || 0);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
};

export default function Login({ onLoginSuccess, onBackHome }) {
  const [loginRole, setLoginRole] = useState('user'); // 'user' | 'manager'
  const [authMethod, setAuthMethod] = useState('password'); // 'password' | 'otp'
  const [mode, setMode] = useState('login'); // 'login' | 'register' | 'forgot'

  // Shared registration fields
  const [name, setName] = useState('');
  const [dob, setDob] = useState('');
  const [age, setAge] = useState('');
  const [gender, setGender] = useState('Male');
  const [preferredLanguage, setPreferredLanguage] = useState('English');
  const [emailInput, setEmailInput] = useState('');
  const [phoneInput, setPhoneInput] = useState('');

  // User-only registration fields
  const [disabilityNeeds, setDisabilityNeeds] = useState('None');
  const [notificationPermission, setNotificationPermission] = useState(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return window.Notification.permission || 'default';
  });

  // Manager-only registration fields
  const [restroomName, setRestroomName] = useState('');
  const [restroomAddress, setRestroomAddress] = useState('');
  const [city, setCity] = useState('Bhopal');
  const [hotelLat, setHotelLat] = useState(String(DEFAULT_FALLBACK_COORDS.lat));
  const [hotelLng, setHotelLng] = useState(String(DEFAULT_FALLBACK_COORDS.lng));
  const [detectingHotelGps, setDetectingHotelGps] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);

  // Login / Password fields
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // Server-verified Numeric CAPTCHA
  const [captchaId, setCaptchaId] = useState('');
  const [captchaImageUri, setCaptchaImageUri] = useState('');
  const [captchaAnswer, setCaptchaAnswer] = useState('');
  const [loadingCaptcha, setLoadingCaptcha] = useState(false);

  // Real Email OTP state
  const [otpEmailInput, setOtpEmailInput] = useState('');
  const [otpStep, setOtpStep] = useState('request');
  const [otpCode, setOtpCode] = useState('');
  const [otpSecondsLeft, setOtpSecondsLeft] = useState(0);

  // Google SSO
  const [googleClientId, setGoogleClientId] = useState(
    (process.env.REACT_APP_GOOGLE_CLIENT_ID || '').trim() || null
  );
  const [googleSdkError, setGoogleSdkError] = useState('');
  const googleButtonRef = useRef(null);

  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const completeLogin = useCallback(
    (res, fallbackIdentifier = '', fallbackName = '') => {
      const backendUser = res?.user || {};
      onLoginSuccess({
        user_id: backendUser.user_id || null,
        name: backendUser.name || fallbackName || 'QuickLoo User',
        email: backendUser.email || null,
        phone: backendUser.phone || null,
        dob: backendUser.dob || null,
        age: backendUser.age || null,
        gender: backendUser.gender || null,
        preferred_language: backendUser.preferred_language || 'English',
        disability_needs: backendUser.disability_needs || null,
        notification_permission: backendUser.notification_permission || 'default',
        identifier: fallbackIdentifier || backendUser.email || backendUser.phone || '',
        role: backendUser.role || loginRole,
        managed_restroom_id: backendUser.managed_restroom_id || null,
        auth_provider: backendUser.auth_provider || 'password',
      });
    },
    [loginRole, onLoginSuccess]
  );

  const refreshCaptcha = useCallback(async () => {
    setLoadingCaptcha(true);
    setCaptchaAnswer('');
    try {
      const res = await getAuthCaptcha();
      setCaptchaId(res?.captcha_id || '');
      setCaptchaImageUri(res?.image_data_uri || '');
    } catch (_err) {
      setCaptchaId('');
      setCaptchaImageUri('');
    } finally {
      setLoadingCaptcha(false);
    }
  }, []);

  useEffect(() => {
    if (mode === 'register') {
      refreshCaptcha();
    }
  }, [mode, loginRole, refreshCaptcha]);

  useEffect(() => {
    let active = true;
    getAuthConfig()
      .then((cfg) => {
        if (active && cfg?.google_client_id && !(process.env.REACT_APP_GOOGLE_CLIENT_ID || '').trim()) {
          setGoogleClientId(cfg.google_client_id);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!googleClientId || !googleButtonRef.current) return undefined;

    let cancelled = false;
    const renderGoogleSdkButton = () => {
      if (cancelled || !window.google?.accounts?.id || !googleButtonRef.current) return;
      try {
        window.google.accounts.id.initialize({
          client_id: googleClientId,
          callback: async (response) => {
            if (!response?.credential) {
              setError('Google did not return an ID token.');
              return;
            }
            setError('');
            setInfoMsg('');
            setSubmitting(true);
            try {
              const res = await googleLogin({
                id_token: response.credential,
                role: loginRole,
                restroom_name: restroomName.trim() || undefined,
                restroom_address: restroomAddress.trim() || undefined,
              });
              completeLogin(res);
            } catch (err) {
              setError(err?.response?.data?.detail || 'Google Sign-In verification failed.');
            } finally {
              setSubmitting(false);
            }
          },
        });
        googleButtonRef.current.innerHTML = '';
        window.google.accounts.id.renderButton(googleButtonRef.current, {
          theme: 'outline',
          size: 'large',
          width: 340,
          text: 'continue_with',
        });
        setGoogleSdkError('');
      } catch (_err) {
        setGoogleSdkError('Could not initialize Google Sign-In.');
      }
    };

    if (window.google?.accounts?.id) {
      renderGoogleSdkButton();
      return undefined;
    }

    const existingScript = document.querySelector('script[data-google-gsi="true"]');
    if (existingScript) {
      existingScript.addEventListener('load', renderGoogleSdkButton);
      return () => {
        cancelled = true;
        existingScript.removeEventListener('load', renderGoogleSdkButton);
      };
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.setAttribute('data-google-gsi', 'true');
    script.onload = renderGoogleSdkButton;
    script.onerror = () => {
      if (!cancelled) setGoogleSdkError('Failed to load Google Sign-In script.');
    };
    document.body.appendChild(script);

    return () => {
      cancelled = true;
    };
  }, [googleClientId, loginRole, restroomName, restroomAddress, completeLogin]);

  useEffect(() => {
    if (authMethod !== 'otp' || otpStep !== 'verify' || otpSecondsLeft <= 0) return undefined;
    const timer = setInterval(() => {
      setOtpSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [authMethod, otpStep, otpSecondsLeft]);

  const handleRoleSwitch = (nextRole) => {
    setLoginRole(nextRole);
    setOtpStep('request');
    setOtpCode('');
    setError('');
    setInfoMsg('');
  };

  const handleRequestNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotificationPermission('unsupported');
      return;
    }
    try {
      const result = await window.Notification.requestPermission();
      setNotificationPermission(result || 'default');
    } catch (_err) {
      setNotificationPermission('denied');
    }
  };

  const handleDetectHotelCoords = async () => {
    setDetectingHotelGps(true);
    setError('');
    try {
      const coords = await getUserLiveLocation();
      setHotelLat(String(Number(coords.lat).toFixed(6)));
      setHotelLng(String(Number(coords.lng).toFixed(6)));
      setInfoMsg('Hotel GPS coordinates captured from browser.');
    } catch (err) {
      setError(err?.message || 'GPS unavailable. Enter hotel coordinates manually.');
    } finally {
      setDetectingHotelGps(false);
    }
  };

  const handleSendOtp = async (e) => {
    if (e) e.preventDefault();
    const cleanedEmail = otpEmailInput.trim().toLowerCase();
    setError('');
    setInfoMsg('');

    if (!EMAIL_REGEX.test(cleanedEmail)) {
      setError('Enter a valid email address.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await sendOtp({ email: cleanedEmail, role: loginRole });
      setOtpStep('verify');
      setOtpCode('');
      setOtpSecondsLeft(Number(res?.expires_in_seconds || 300));
      setInfoMsg(res?.message || `6-digit OTP sent to ${cleanedEmail}.`);
    } catch (err) {
      setError(err?.response?.data?.detail || 'Failed to send OTP email.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    const cleanedEmail = otpEmailInput.trim().toLowerCase();
    const otpClean = otpCode.trim();
    setError('');
    setInfoMsg('');

    if (!EMAIL_REGEX.test(cleanedEmail)) {
      setError('Enter a valid email address.');
      return;
    }
    if (!/^\d{6}$/.test(otpClean)) {
      setError('Enter the 6-digit numeric OTP.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await verifyOtp({
        email: cleanedEmail,
        otp: otpClean,
        role: loginRole,
        name: name.trim() || undefined,
        restroom_name: restroomName.trim() || undefined,
        restroom_address: restroomAddress.trim() || undefined,
      });
      completeLogin(res, cleanedEmail, name.trim());
    } catch (err) {
      setError(err?.response?.data?.detail || 'Email OTP verification failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');

    if (mode === 'forgot') {
      const cleanedEmail = identifier.trim().toLowerCase();
      if (!EMAIL_REGEX.test(cleanedEmail)) {
        setError('Enter your registered email address.');
        return;
      }
      if (!newPassword || newPassword.length < 4) {
        setError('New password must be at least 4 characters.');
        return;
      }
      setSubmitting(true);
      try {
        const res = await resetUserPassword({
          email: cleanedEmail,
          role: loginRole,
          new_password: newPassword,
        });
        setInfoMsg(res?.message || 'Password updated. Login now.');
        setPassword('');
        setNewPassword('');
        setMode('login');
      } catch (err) {
        setError(err?.response?.data?.detail || 'Could not reset password.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (mode === 'register') {
      const cleanName = name.trim();
      const cleanEmail = emailInput.trim().toLowerCase();
      const cleanPhone = phoneInput.replace(/[\s\-()]/g, '');
      const parsedAge = age ? parseInt(age, 10) : null;

      if (cleanName.length < 2) {
        setError('Enter your full name (min 2 characters).');
        return;
      }
      if (isManager) {
        if (!EMAIL_REGEX.test(cleanEmail)) {
          setError('Enter a valid email address.');
          return;
        }
        if (!/^\d{10}$/.test(cleanPhone)) {
          setError('Enter a 10-digit mobile number.');
          return;
        }
        if (!restroomName.trim() || !restroomAddress.trim()) {
          setError('Hotel/Venue Name and Address are required.');
          return;
        }
      } else {
        const hasValidEmail = cleanEmail && EMAIL_REGEX.test(cleanEmail);
        const hasValidPhone = cleanPhone && /^\d{10}$/.test(cleanPhone);
        if (!hasValidEmail && !hasValidPhone) {
          setError('Enter a valid 10-digit mobile number or email address.');
          return;
        }
      }
      if (!password || password.length < 4) {
        setError('Password must be at least 4 characters.');
        return;
      }
      if (!termsAccepted) {
        setError('Please agree to the Terms & Conditions.');
        return;
      }
      if (!captchaId || !/^\d{4,6}$/.test(captchaAnswer.trim())) {
        setError('Enter the numeric CAPTCHA shown below.');
        return;
      }

      setSubmitting(true);
      try {
        const payload = {
          name: cleanName,
          email: cleanEmail || undefined,
          phone: cleanPhone || undefined,
          password,
          role: loginRole,
          terms_accepted: termsAccepted,
          captcha_id: captchaId,
          captcha_answer: captchaAnswer.trim(),
        };

        if (isManager) {
          payload.restroom_name = restroomName.trim();
          payload.restroom_address = restroomAddress.trim();
          payload.city = city.trim() || 'Bhopal';
          payload.lat = Number(hotelLat);
          payload.lng = Number(hotelLng);
        }

        const res = await registerUser(payload);
        completeLogin(res, cleanEmail, cleanName);
      } catch (err) {
        setError(err?.response?.data?.detail || 'Registration failed.');
        refreshCaptcha();
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Login mode (Email OR Mobile + Password)
    const cleaned = identifier.trim();
    if (!cleaned) {
      setError('Enter Email or 10-digit Mobile number.');
      return;
    }
    if (/^\d+$/.test(cleaned) && cleaned.length !== 10) {
      setError('Mobile number must be 10 digits.');
      return;
    }
    if (!/^\d{10}$/.test(cleaned) && !EMAIL_REGEX.test(cleaned)) {
      setError('Enter a valid Email or 10-digit Mobile number.');
      return;
    }
    if (!password) {
      setError('Enter Password.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await loginUser({
        identifier: cleaned,
        password,
        role: loginRole,
      });
      completeLogin(res, cleaned);
    } catch (err) {
      setError(err?.response?.data?.detail || 'Invalid credentials or wrong role selected.');
    } finally {
      setSubmitting(false);
    }
  };

  const isManager = loginRole === 'manager';
  const accentColor = '#0f766e';

  const inputStyle = {
    width: '100%',
    padding: '10px 12px',
    borderRadius: '10px',
    border: '1px solid #cbd5e1',
    fontSize: '14px',
    boxSizing: 'border-box',
    background: '#ffffff',
  };

  const labelStyle = {
    display: 'block',
    fontSize: '12px',
    fontWeight: 700,
    color: '#475569',
    marginBottom: '4px',
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        width: '100%',
        background: '#f8fafc',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '28px 18px',
        boxSizing: 'border-box',
        flexWrap: 'wrap',
        gap: '28px',
      }}
    >
      {/* Brand Summary Column */}
      <div
        style={{
          flex: '1 1 340px',
          maxWidth: '440px',
          background: '#ffffff',
          borderRadius: '16px',
          padding: '28px',
          border: '1px solid #e2e8f0',
          boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)',
        }}
      >
        <h1 style={{ margin: '0 0 10px', fontSize: '34px', fontWeight: 800, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span>Quick</span>
          <span style={{ background: '#0f766e', color: '#fff', padding: '2px 12px', borderRadius: '10px' }}>
            Loo
          </span>
        </h1>

        <p style={{ margin: '0 0 18px', fontSize: '15.5px', fontWeight: 600, color: '#475569' }}>
          {isManager
            ? 'Partner hotel onboarding, isolated token queue, and live guest chat.'
            : 'Verified washrooms within 2 km, live hygiene photos, and instant tokens.'}
        </p>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: '8px',
            borderTop: '1px solid #e2e8f0',
            paddingTop: '16px',
            textAlign: 'center',
            fontSize: '12.5px',
            fontWeight: 700,
            color: '#0f766e',
          }}
        >
          <div style={{ background: '#ecfdf5', padding: '8px 6px', borderRadius: '8px', border: '1px solid #a7f3d0' }}>2 km GPS Filter</div>
          <div style={{ background: '#ecfdf5', padding: '8px 6px', borderRadius: '8px', border: '1px solid #a7f3d0' }}>Hotel Isolation</div>
          <div style={{ background: '#f8fafc', padding: '8px 6px', borderRadius: '8px', border: '1px solid #e2e8f0', color: '#0f172a' }}>Live Booking Chat</div>
        </div>
      </div>

      {/* Auth / Registration Card */}
      <div
        style={{
          width: '100%',
          maxWidth: mode === 'register' ? '500px' : '420px',
          background: '#ffffff',
          borderRadius: '16px',
          padding: '24px',
          border: '1px solid #e2e8f0',
          boxShadow: '0 8px 20px rgba(15, 23, 42, 0.07)',
        }}
      >
        {/* Role Switch Tabs */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '6px',
            background: '#f1f5f9',
            padding: '4px',
            borderRadius: '10px',
            marginBottom: '16px',
          }}
        >
          <button
            type="button"
            onClick={() => handleRoleSwitch('user')}
            style={{
              padding: '9px 10px',
              borderRadius: '8px',
              border: 'none',
              fontWeight: 700,
              fontSize: '14px',
              background: !isManager ? '#0f766e' : 'transparent',
              color: !isManager ? '#ffffff' : '#475569',
            }}
          >
            User
          </button>

          <button
            type="button"
            onClick={() => handleRoleSwitch('manager')}
            style={{
              padding: '9px 10px',
              borderRadius: '8px',
              border: 'none',
              fontWeight: 700,
              fontSize: '14px',
              background: isManager ? '#0f172a' : 'transparent',
              color: isManager ? '#ffffff' : '#475569',
            }}
          >
            Hotel Manager
          </button>
        </div>

        <h2 style={{ margin: '0 0 4px', fontSize: '21px', fontWeight: 700, color: '#0f172a' }}>
          {mode === 'forgot'
            ? `Reset ${isManager ? 'Manager' : 'User'} Password`
            : mode === 'register'
            ? isManager
              ? 'Hotel Manager Registration'
              : 'User Registration'
            : authMethod === 'otp'
            ? `${isManager ? 'Manager' : 'User'} Email OTP`
            : `${isManager ? 'Hotel Manager' : 'User'} Login`}
        </h2>
        <div style={{ fontSize: '13px', color: '#64748b', marginBottom: '14px' }}>
          {mode === 'register'
            ? isManager
              ? 'Creates an isolated hotel washroom listing automatically'
              : 'Find verified washrooms near your live GPS'
            : 'Use Email or 10-digit Mobile Number'}
        </div>

        {mode === 'login' && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: '6px',
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              padding: '4px',
              borderRadius: '10px',
              marginBottom: '14px',
            }}
          >
            <button
              type="button"
              onClick={() => {
                setAuthMethod('password');
                setError('');
                setInfoMsg('');
              }}
              style={{
                padding: '7px 8px',
                borderRadius: '7px',
                border: 'none',
                fontSize: '13px',
                fontWeight: 700,
                background: authMethod === 'password' ? '#0f172a' : 'transparent',
                color: authMethod === 'password' ? '#ffffff' : '#475569',
              }}
            >
              Password
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMethod('otp');
                setOtpStep('request');
                setError('');
                setInfoMsg('');
              }}
              style={{
                padding: '7px 8px',
                borderRadius: '7px',
                border: 'none',
                fontSize: '13px',
                fontWeight: 700,
                background: authMethod === 'otp' ? accentColor : 'transparent',
                color: authMethod === 'otp' ? '#ffffff' : '#475569',
              }}
            >
              Email OTP
            </button>
          </div>
        )}

        {mode === 'login' && authMethod === 'otp' ? (
          <form
            onSubmit={otpStep === 'request' ? handleSendOtp : handleVerifyOtp}
            style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}
          >
            {otpStep === 'request' ? (
              <>
                <input
                  type="email"
                  placeholder="Email address"
                  value={otpEmailInput}
                  onChange={(e) => setOtpEmailInput(e.target.value)}
                  style={inputStyle}
                />
                <input
                  type="text"
                  placeholder={isManager ? 'Manager name (if new)' : 'Full name (if new)'}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  style={inputStyle}
                />
                {isManager && (
                  <input
                    type="text"
                    placeholder="Hotel / Washroom name (if new)"
                    value={restroomName}
                    onChange={(e) => setRestroomName(e.target.value)}
                    style={inputStyle}
                  />
                )}
              </>
            ) : (
              <>
                <div
                  style={{
                    background: '#f8fafc',
                    border: '1px solid #cbd5e1',
                    borderRadius: '10px',
                    padding: '9px 12px',
                    fontSize: '12.5px',
                    color: '#334155',
                    display: 'flex',
                    justifyContent: 'space-between',
                  }}
                >
                  <span><strong>{otpEmailInput}</strong></span>
                  <span style={{ fontWeight: 700, color: otpSecondsLeft > 0 ? accentColor : '#dc2626' }}>
                    {otpSecondsLeft > 0 ? formatCountdown(otpSecondsLeft) : 'Expired'}
                  </span>
                </div>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="6-digit OTP"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                  style={{ ...inputStyle, letterSpacing: '3px', fontWeight: 700, textAlign: 'center' }}
                />
              </>
            )}

            {error && <div style={{ color: '#dc2626', fontSize: '13px', fontWeight: 600 }}>{error}</div>}
            {infoMsg && <div style={{ color: '#0f766e', fontSize: '13px', fontWeight: 600 }}>{infoMsg}</div>}

            <button
              type="submit"
              disabled={submitting}
              className="ql-btn-primary"
              style={{ width: '100%', padding: '11px', fontSize: '14.5px' }}
            >
              {submitting ? 'Please wait…' : otpStep === 'request' ? 'Send Email OTP' : 'Verify OTP'}
            </button>

            {otpStep === 'verify' && (
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px' }}>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleSendOtp()}
                  style={{ background: 'none', border: 'none', color: accentColor, textDecoration: 'underline', padding: 0 }}
                >
                  Resend OTP
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOtpStep('request');
                    setOtpCode('');
                    setError('');
                  }}
                  style={{ background: 'none', border: 'none', color: '#475569', textDecoration: 'underline', padding: 0 }}
                >
                  Change email
                </button>
              </div>
            )}
          </form>
        ) : mode === 'register' ? (
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div>
              <label style={labelStyle}>{isManager ? 'Manager Full Name' : 'Full Name'}</label>
              <input
                type="text"
                placeholder={isManager ? 'e.g. Rajesh Verma' : 'e.g. Ananya Sharma'}
                value={name}
                onChange={(e) => setName(e.target.value)}
                style={inputStyle}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <div>
                <label style={labelStyle}>Email</label>
                <input
                  type="email"
                  placeholder="name@example.com"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  style={inputStyle}
                />
              </div>
              <div>
                <label style={labelStyle}>Mobile Number (10 digits)</label>
                <input
                  type="tel"
                  maxLength={10}
                  placeholder="9876543210"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value.replace(/\D/g, ''))}
                  style={inputStyle}
                />
              </div>
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', fontWeight: 600, color: '#334155', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={termsAccepted}
                onChange={(e) => setTermsAccepted(e.target.checked)}
              />
              {isManager
                ? 'I agree to the Terms & Hygiene Guidelines'
                : 'I agree to the Terms & Conditions'}
            </label>

            <div>
              <label style={labelStyle}>Password</label>
              <input
                type="password"
                placeholder="Min 4 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                style={inputStyle}
              />
            </div>

            {/* Hotel Manager Onboarding Fields */}
            {isManager && (
              <div
                style={{
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  borderRadius: '12px',
                  padding: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <div style={{ fontSize: '12px', fontWeight: 800, color: '#0f766e', textTransform: 'uppercase' }}>
                  Hotel / Venue Details
                </div>
                <input
                  type="text"
                  placeholder="Hotel / Venue Name (e.g. Lakeview Residency)"
                  value={restroomName}
                  onChange={(e) => setRestroomName(e.target.value)}
                  style={inputStyle}
                />
                <input
                  type="text"
                  placeholder="Full Address (e.g. Sector B, Ashoka Garden, Bhopal)"
                  value={restroomAddress}
                  onChange={(e) => setRestroomAddress(e.target.value)}
                  style={inputStyle}
                />
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}>
                  <div>
                    <label style={labelStyle}>City</label>
                    <input
                      type="text"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      style={inputStyle}
                    />
                  </div>
                  <div>
                    <label style={labelStyle}>Latitude</label>
                    <input
                      type="number"
                      step="any"
                      value={hotelLat}
                      onChange={(e) => setHotelLat(e.target.value)}
                      style={inputStyle}
                    />
                  </div>
                  <div>
                    <label style={labelStyle}>Longitude</label>
                    <input
                      type="number"
                      step="any"
                      value={hotelLng}
                      onChange={(e) => setHotelLng(e.target.value)}
                      style={inputStyle}
                    />
                  </div>
                </div>
                <button
                  type="button"
                  disabled={detectingHotelGps}
                  onClick={handleDetectHotelCoords}
                  className="ql-btn-secondary"
                  style={{ padding: '7px 12px', fontSize: '12.5px', alignSelf: 'flex-start' }}
                >
                  {detectingHotelGps ? 'Detecting GPS…' : 'Use Current GPS for Hotel Pin'}
                </button>
              </div>
            )}

            {/* Fresh Random Numeric CAPTCHA */}
            <div
              style={{
                background: '#f8fafc',
                border: '1px solid #cbd5e1',
                borderRadius: '12px',
                padding: '10px 12px',
              }}
            >
              <label style={labelStyle}>Security Check — Enter the 5-digit number</label>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                {captchaImageUri ? (
                  <img
                    src={captchaImageUri}
                    alt="Numeric CAPTCHA challenge"
                    style={{ height: '48px', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#ffffff' }}
                  />
                ) : (
                  <div style={{ fontSize: '12.5px', color: '#64748b' }}>
                    {loadingCaptcha ? 'Loading CAPTCHA…' : 'CAPTCHA unavailable'}
                  </div>
                )}
                <button
                  type="button"
                  onClick={refreshCaptcha}
                  disabled={loadingCaptcha}
                  className="ql-btn-secondary"
                  style={{ padding: '7px 11px', fontSize: '12px' }}
                >
                  ↻ Refresh
                </button>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="Enter digits"
                  value={captchaAnswer}
                  onChange={(e) => setCaptchaAnswer(e.target.value.replace(/\D/g, ''))}
                  style={{ ...inputStyle, flex: '1 1 110px', fontWeight: 700, letterSpacing: '2px' }}
                />
              </div>
            </div>

            {error && <div style={{ color: '#dc2626', fontSize: '13px', fontWeight: 600 }}>{error}</div>}
            {infoMsg && <div style={{ color: '#0f766e', fontSize: '13px', fontWeight: 600 }}>{infoMsg}</div>}

            <button
              type="submit"
              disabled={submitting}
              className="ql-btn-primary"
              style={{
                width: '100%',
                padding: '11px',
                fontSize: '14.5px',
                background: isManager ? '#0f172a' : undefined,
                borderColor: isManager ? '#0f172a' : undefined,
              }}
            >
              {submitting
                ? 'Creating account…'
                : isManager
                ? 'Register Hotel & Open Dashboard'
                : 'Create User Account'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div>
              <label style={labelStyle}>Email or 10-digit Mobile Number</label>
              <input
                type="text"
                placeholder="email@example.com or 9876543210"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                style={inputStyle}
              />
            </div>

            {mode !== 'forgot' ? (
              <div>
                <label style={labelStyle}>Password</label>
                <input
                  type="password"
                  placeholder="Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  style={inputStyle}
                />
              </div>
            ) : (
              <div>
                <label style={labelStyle}>New Password</label>
                <input
                  type="password"
                  placeholder="Enter new password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  style={inputStyle}
                />
              </div>
            )}

            {error && <div style={{ color: '#dc2626', fontSize: '13px', fontWeight: 600 }}>{error}</div>}
            {infoMsg && <div style={{ color: '#0f766e', fontSize: '13px', fontWeight: 600 }}>{infoMsg}</div>}

            <button
              type="submit"
              disabled={submitting}
              className="ql-btn-primary"
              style={{
                width: '100%',
                padding: '11px',
                fontSize: '14.5px',
                background: isManager ? '#0f172a' : undefined,
                borderColor: isManager ? '#0f172a' : undefined,
              }}
            >
              {submitting
                ? 'Please wait…'
                : mode === 'forgot'
                ? 'Update Password'
                : isManager
                ? 'Login as Hotel Manager'
                : 'Login as User'}
            </button>
          </form>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', margin: '14px 0 10px' }}>
          <div style={{ flex: 1, height: '1px', background: '#e2e8f0' }} />
          <span style={{ fontSize: '11px', fontWeight: 700, color: '#64748b' }}>OR</span>
          <div style={{ flex: 1, height: '1px', background: '#e2e8f0' }} />
        </div>

        {googleClientId ? (
          <div style={{ marginBottom: '10px' }}>
            <div ref={googleButtonRef} style={{ display: 'flex', justifyContent: 'center' }} />
            {googleSdkError && (
              <div style={{ marginTop: '6px', color: '#dc2626', fontSize: '11.5px', textAlign: 'center' }}>
                {googleSdkError}
              </div>
            )}
          </div>
        ) : (
          <div
            style={{
              padding: '8px 10px',
              borderRadius: '8px',
              border: '1px dashed #cbd5e1',
              background: '#f8fafc',
              color: '#64748b',
              fontSize: '12px',
              textAlign: 'center',
              marginBottom: '10px',
            }}
          >
            Google SSO unavailable — set <code>REACT_APP_GOOGLE_CLIENT_ID</code> &amp;{' '}
            <code>GOOGLE_CLIENT_ID</code> in <code>.env</code>.
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            setAuthMethod('password');
            setMode((prev) => (prev === 'register' ? 'login' : 'register'));
            setError('');
            setInfoMsg('');
          }}
          className="ql-btn-secondary"
          style={{ width: '100%', padding: '9px', fontSize: '13.5px' }}
        >
          {mode === 'register'
            ? `Back to ${isManager ? 'Manager' : 'User'} Login`
            : `New ${isManager ? 'Hotel Partner' : 'User'}? Register`}
        </button>

        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '10px', fontSize: '12.5px' }}>
          <button
            type="button"
            onClick={() => {
              setAuthMethod('password');
              setMode((prev) => (prev === 'forgot' ? 'login' : 'forgot'));
              setError('');
              setInfoMsg('');
            }}
            style={{
              background: 'none',
              border: 'none',
              color: accentColor,
              textDecoration: 'underline',
              padding: 0,
            }}
          >
            {mode === 'forgot' ? 'Back to Login' : 'Forgot Password?'}
          </button>

          {onBackHome && (
            <button
              type="button"
              onClick={onBackHome}
              style={{
                background: 'none',
                border: 'none',
                color: '#475569',
                textDecoration: 'underline',
                padding: 0,
              }}
            >
              ← Back to map
            </button>
          )}
        </div>

        {isManager && mode === 'login' && authMethod === 'password' && (
          <div
            style={{
              marginTop: '12px',
              padding: '10px',
              borderRadius: '10px',
              background: '#ecfdf5',
              border: '1px solid #a7f3d0',
            }}
          >
            <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#0f766e', marginBottom: '6px' }}>
              Seeded Hotel Partners (pass: manager123)
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {SEEDED_MANAGERS.map((mgr) => (
                <button
                  key={mgr.email}
                  type="button"
                  onClick={() => {
                    setIdentifier(mgr.email);
                    setPassword('manager123');
                    setError('');
                  }}
                  style={{
                    padding: '4px 8px',
                    borderRadius: '6px',
                    border: '1px solid #a7f3d0',
                    background: '#ffffff',
                    color: '#0f766e',
                    fontSize: '11.5px',
                    fontWeight: 600,
                  }}
                >
                  {mgr.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
