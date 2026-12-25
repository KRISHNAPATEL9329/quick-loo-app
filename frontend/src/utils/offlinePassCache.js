const CACHE_KEY = 'quickloo_offline_token_pass';

export function saveCachedTokenPass(tokenObj) {
  if (!tokenObj) return;
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ ...tokenObj, cachedAt: Date.now() }));
  } catch (_err) {
    // ignore storage quota errors
  }
}

export function loadCachedTokenPass() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.code) return null;
    if (parsed.expiresAt) {
      const expMs = new Date(parsed.expiresAt).getTime();
      if (Number.isFinite(expMs) && Date.now() > expMs && !parsed.checkedInAt && parsed.status !== 'COMPLETED') {
        // Still keep expired status marked accurately
        return { ...parsed, status: 'EXPIRED', remainingSeconds: 0 };
      }
    }
    return parsed;
  } catch (_err) {
    return null;
  }
}

export function clearCachedTokenPass() {
  try {
    localStorage.removeItem(CACHE_KEY);
  } catch (_err) {
    // ignore
  }
}

export function computeSecondsRemaining(expiresAtIso, fallbackSeconds = null) {
  if (expiresAtIso) {
    const expMs = new Date(expiresAtIso).getTime();
    if (Number.isFinite(expMs)) {
      return Math.max(0, Math.floor((expMs - Date.now()) / 1000));
    }
  }
  return typeof fallbackSeconds === 'number' ? Math.max(0, fallbackSeconds) : 0;
}

export function formatCountdownMmSs(seconds) {
  if (typeof seconds !== 'number' || seconds < 0) return '00:00';
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

const REWARD_COUPONS_KEY = 'quickloo_reward_coupons_v1';

export function loadCachedRewards() {
  try {
    const raw = localStorage.getItem(REWARD_COUPONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCachedReward(coupon) {
  if (!coupon || !coupon.code) return loadCachedRewards();
  try {
    const existing = loadCachedRewards();
    const filtered = existing.filter((c) => c.code !== coupon.code);
    const next = [coupon, ...filtered].slice(0, 30);
    localStorage.setItem(REWARD_COUPONS_KEY, JSON.stringify(next));
    return next;
  } catch {
    return [];
  }
}
