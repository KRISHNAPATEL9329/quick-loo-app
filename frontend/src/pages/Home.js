import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import BookingChatDrawer from '../components/BookingChatDrawer';
import EmergencySosModal from '../components/EmergencySosModal';
import FeedbackModal from '../components/FeedbackModal';
import ComplaintModal from '../components/ComplaintModal';
import HowItWorksSection from '../components/HowItWorksSection';
import LocationButton from '../components/LocationButton';
import PhotoPreviewModal from '../components/PhotoPreviewModal';
import PlaceCard from '../components/PlaceCard';
import QuickLooAiFab from '../components/QuickLooAiFab';
import RouteMap from '../components/RouteMap';
import UserDashboardOverview from '../components/UserDashboardOverview';
import {
  completeTokenVisit,
  getNearbyRestrooms,
  getRoute,
  getTokenStatus,
  getUserTokenHistory,
  requestToken,
  resolveMediaUrl,
} from '../services/api';
import {
  calculateDistanceKm,
  DEFAULT_FALLBACK_COORDS,
  estimateWalkMinutes,
  getUserLiveLocation,
} from '../utils/locationHelper';
import {
  clearCachedTokenPass,
  computeSecondsRemaining,
  formatCountdownMmSs,
  loadCachedTokenPass,
  saveCachedTokenPass,
} from '../utils/offlinePassCache';

const BASE_WASHROOMS = [
  {
    id: '6b12e9638f714e7c6ed48d3e',
    name: 'MP Nagar Public Loo',
    area: 'MP Nagar Zone 1, Bhopal',
    city: 'Bhopal',
    lat: 23.2332,
    lng: 77.4343,
    walkMins: 2,
    baseFee: 10,
    hygiene: 'Sanitized & Clean',
    hygieneRating: 4.8,
    isAccessible: true,
    amenities: ['Sanitizer', 'Clean Water', 'Tissue', 'Verified Partner'],
    queueSummary: { pending_count: 0, approved_recent_count: 2, estimated_wait_mins: 0 },
    status: 'Open',
    image: '/w1.jpg',
    slots: { men: 3, ladies: 2, child: 1 },
  },
  {
    id: '6b15637ea6a26956ec0d2d96',
    name: 'Ashoka Garden Family Loo',
    area: 'Ashoka Garden, Bhopal',
    city: 'Bhopal',
    lat: 23.2665,
    lng: 77.4275,
    walkMins: 3,
    baseFee: 5,
    hygiene: 'Clean Water & Tissue',
    hygieneRating: 4.7,
    isAccessible: true,
    amenities: ['Family Cabin', 'Clean Water', 'Tissue', 'Baby Care'],
    queueSummary: { pending_count: 0, approved_recent_count: 1, estimated_wait_mins: 0 },
    status: 'Open',
    image: '/w2.jpg',
    slots: { men: 2, ladies: 2, child: 2 },
  },
  {
    id: '6b15637ea6a26956ec0d2d97',
    name: 'Rani Kamlapati Link Restroom',
    area: 'Habibganj / Rani Kamlapati Area, Bhopal',
    city: 'Bhopal',
    lat: 23.2313,
    lng: 77.4396,
    walkMins: 4,
    baseFee: 10,
    hygiene: '24x7 Attendant',
    hygieneRating: 4.9,
    isAccessible: true,
    amenities: ['24x7 Attendant', 'Wheelchair Ramp', 'Sanitizer', 'Tissue'],
    queueSummary: { pending_count: 1, approved_recent_count: 3, estimated_wait_mins: 3 },
    status: 'Open',
    image: '/w3.jpg',
    slots: { men: 4, ladies: 3, child: 1 },
  },
  {
    id: '6b15637ea6a26956ec0d2d98',
    name: 'New Market Smart Washroom',
    area: 'New Market, Bhopal',
    city: 'Bhopal',
    lat: 23.2512,
    lng: 77.4021,
    walkMins: 5,
    baseFee: 5,
    hygiene: 'Odor-Free & Sanitized',
    hygieneRating: 4.6,
    isAccessible: true,
    amenities: ['Auto Flush', 'Sanitizer', 'Clean Water'],
    queueSummary: { pending_count: 0, approved_recent_count: 1, estimated_wait_mins: 0 },
    status: 'Cleaning / Busy',
    image: '/w4.jpg',
    slots: { men: 1, ladies: 2, child: 1 },
  },
  {
    id: '6b15637ea6a26956ec0d2d99',
    name: 'Vijay Nagar Express Restroom',
    area: 'Vijay Nagar, Indore',
    city: 'Indore',
    lat: 22.7533,
    lng: 75.8937,
    walkMins: 2,
    baseFee: 10,
    hygiene: '24x7 Attendant',
    hygieneRating: 4.9,
    isAccessible: true,
    amenities: ['24x7 Attendant', 'Sanitizer', 'Tissue', 'Step-Free'],
    queueSummary: { pending_count: 0, approved_recent_count: 2, estimated_wait_mins: 0 },
    status: 'Open',
    image: '/w5.jpg',
    slots: { men: 3, ladies: 3, child: 2 },
  },
  {
    id: '6b15637ea6a26956ec0d2d9a',
    name: 'Palasia Hygiene Lounge',
    area: 'AB Road, Palasia, Indore',
    city: 'Indore',
    lat: 22.7244,
    lng: 75.8839,
    walkMins: 4,
    baseFee: 10,
    hygiene: 'Premium Sanitized',
    hygieneRating: 4.9,
    isAccessible: true,
    amenities: ['Premium Lounge', 'Hot Water', 'Sanitizer', 'Accessible'],
    queueSummary: { pending_count: 0, approved_recent_count: 2, estimated_wait_mins: 0 },
    status: 'Open',
    image: '/w6.jpg',
    slots: { men: 2, ladies: 2, child: 1 },
  },
];

const SERVICE_TYPES = [
  { id: 'washroom', label: 'Washroom', mins: 5, multiplier: 1 },
  { id: 'latrine', label: 'Latrine', mins: 15, multiplier: 1.5 },
  { id: 'bath', label: 'Bath + Washroom', mins: 30, multiplier: 3 },
];

const DEFAULT_USER_COORDS = { lat: DEFAULT_FALLBACK_COORDS.lat, lng: DEFAULT_FALLBACK_COORDS.lng };
const isMongoObjectId = (val) => typeof val === 'string' && /^[a-fA-F0-9]{24}$/.test(val.trim());

const estimateModeMinutes = (distKm, mode, fallbackMins) => {
  if (distKm === null || Number.isNaN(distKm)) return fallbackMins;
  const speed = mode === 'driving' ? 25 : mode === 'bike' ? 15 : 4.5;
  return Math.max(1, Math.round((distKm / speed) * 60));
};

const normalizeWashrooms = (rawList) => {
  if (!Array.isArray(rawList) || rawList.length === 0) return BASE_WASHROOMS;
  return rawList.map((item, idx) => {
    const fallback = BASE_WASHROOMS[idx % BASE_WASHROOMS.length];
    const lat = Number(item.lat ?? item.latitude ?? item.location?.coordinates?.[1] ?? fallback.lat);
    const lng = Number(item.lng ?? item.lon ?? item.longitude ?? item.location?.coordinates?.[0] ?? fallback.lng);
    const walkMins = Number(item.walk_mins ?? item.walkMins ?? item.estimated_minutes ?? fallback.walkMins);
    const baseFee = Number(item.base_fee ?? item.baseFee ?? item.fee ?? fallback.baseFee);
    const distanceKm =
      item.distance_km !== undefined && item.distance_km !== null ? Number(item.distance_km) : null;
    const hygieneRating = Number(item.hygiene_rating ?? item.hygieneRating ?? fallback.hygieneRating ?? 4.8);
    const reviewCount = Number(item.review_count ?? item.reviewCount ?? 0);
    const rawImages = Array.isArray(item.images) ? item.images : [];
    const resolvedImages = rawImages
      .map((u) => resolveMediaUrl(u))
      .filter(Boolean);
    const primaryImage = resolveMediaUrl(item.image ?? item.image_url) || resolvedImages[0] || fallback.image;
    const gateImage = resolveMediaUrl(item.gate_image ?? item.gateImage) || null;

    return {
      id: String(item.id ?? item._id ?? item.restroom_id ?? fallback.id),
      name: item.name ?? item.title ?? fallback.name,
      area: item.area ?? item.address ?? fallback.area,
      city: item.city ?? fallback.city,
      lat,
      lng,
      distanceKm: Number.isFinite(distanceKm) ? distanceKm : null,
      walkMins: Number.isFinite(walkMins) && walkMins > 0 ? Math.round(walkMins) : fallback.walkMins,
      baseFee: Number.isFinite(baseFee) && baseFee >= 0 ? baseFee : fallback.baseFee,
      isFree: Boolean(item.is_free) || baseFee === 0,
      hygiene: item.hygiene ?? item.status_note ?? fallback.hygiene,
      hygieneRating: Number.isFinite(hygieneRating) ? hygieneRating : 4.8,
      reviewCount: Number.isFinite(reviewCount) ? reviewCount : 0,
      isAccessible: item.is_accessible !== undefined ? Boolean(item.is_accessible) : fallback.isAccessible,
      timings: item.timings || 'Open 24 Hours',
      facilities: Array.isArray(item.facilities) ? item.facilities : Array.isArray(item.amenities) ? item.amenities : fallback.amenities,
      amenities: Array.isArray(item.amenities) ? item.amenities : Array.isArray(item.facilities) ? item.facilities : fallback.amenities,
      queueSummary: item.queue_summary || fallback.queueSummary,
      status: item.status ?? fallback.status,
      image: primaryImage,
      images: resolvedImages,
      gateImage,
      slots: {
        men: Number(item.slots?.men ?? item.men_slots ?? fallback.slots.men),
        ladies: Number(item.slots?.ladies ?? item.ladies_slots ?? fallback.slots.ladies),
        child: Number(item.slots?.child ?? item.child_slots ?? fallback.slots.child),
      },
    };
  });
};

export default function Home({
  currentUser,
  theme = 'light',
  onToggleTheme,
  onOpenLogin,
  onOpenProfile,
  onLogout,
  onBack,
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [situationMode, setSituationMode] = useState('all'); // 'all' | 'rush' | 'budget'
  const [hygieneFilter, setHygieneFilter] = useState('all'); // 'all' | 'top'
  const [accessibleOnly, setAccessibleOnly] = useState(
    () => Boolean(currentUser?.disability_needs && currentUser.disability_needs !== 'None')
  );
  const [radiusKm, setRadiusKm] = useState(2); // Strict 2 km GPS radius by default
  const [search, setSearch] = useState('');

  const [selectedWashroom, setSelectedWashroom] = useState(null);
  const [previewWashroom, setPreviewWashroom] = useState(null);
  const [sosOpen, setSosOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [feedbackTarget, setFeedbackTarget] = useState(null);
  const [complaintTarget, setComplaintTarget] = useState(null);
  const [completingVisit, setCompletingVisit] = useState(false);

  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [tickNow, setTickNow] = useState(Date.now());

  const [washroomSource, setWashroomSource] = useState(BASE_WASHROOMS);
  const [userCoords, setUserCoords] = useState(DEFAULT_USER_COORDS);
  const [locationStatus, setLocationStatus] = useState('detecting');
  const [locationMessage, setLocationMessage] = useState('Checking GPS…');
  const [loadingRestrooms, setLoadingRestrooms] = useState(false);

  const [submittingToken, setSubmittingToken] = useState(false);
  const [routeInfo, setRouteInfo] = useState(null);
  const [routeMode, setRouteMode] = useState('walking');
  const [loadingRouteId, setLoadingRouteId] = useState(null);
  const [updatingRouteMode, setUpdatingRouteMode] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState('');

  const [guests, setGuests] = useState({ men: 1, ladies: 0, child: 0 });
  const [serviceId, setServiceId] = useState('washroom');
  const [activeToken, setActiveToken] = useState(() => loadCachedTokenPass());
  const [bookingHistory, setBookingHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Track browser online/offline status for Offline Cached Token Pass
  useEffect(() => {
    const goOnline = () => setIsOffline(false);
    const goOffline = () => {
      setIsOffline(true);
      const cached = loadCachedTokenPass();
      if (cached) {
        setActiveToken((prev) => prev || { ...cached, fromOfflineCache: true });
      }
    };
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  // Persist active token pass offline whenever updated
  useEffect(() => {
    if (activeToken) {
      saveCachedTokenPass(activeToken);
    }
  }, [activeToken]);

  // 1-second local countdown timer tick for 15-min auto-expiry pass
  useEffect(() => {
    if (!activeToken) return undefined;
    const t = setInterval(() => setTickNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [activeToken]);

  const loadUserHistory = useCallback(async () => {
    const userName = currentUser?.name || currentUser?.username;
    if (!userName) {
      setBookingHistory([]);
      return;
    }
    setLoadingHistory(true);
    try {
      const res = await getUserTokenHistory(userName);
      if (mountedRef.current) {
        setBookingHistory(Array.isArray(res?.tokens) ? res.tokens : []);
      }
    } catch (_err) {
      // ignore if offline
    } finally {
      if (mountedRef.current) setLoadingHistory(false);
    }
  }, [currentUser]);

  useEffect(() => {
    loadUserHistory();
  }, [loadUserHistory]);

  const loadNearby = useCallback(
    async (lat, lng, radiusOverrideKm = radiusKm, strict = true) => {
      setLoadingRestrooms(true);
      try {
        const data = await getNearbyRestrooms(lng, lat, Math.round(radiusOverrideKm * 1000), strict);
        const list = Array.isArray(data) ? data : data?.restrooms || data?.items || data?.data || [];
        if (mountedRef.current) {
          setWashroomSource(list.length > 0 ? normalizeWashrooms(list) : []);
        }
      } catch (_err) {
        if (mountedRef.current) {
          setWashroomSource(BASE_WASHROOMS);
        }
      } finally {
        if (mountedRef.current) setLoadingRestrooms(false);
      }
    },
    [radiusKm]
  );

  useEffect(() => {
    const hasSearch = Boolean(search.trim());
    loadNearby(userCoords.lat, userCoords.lng, radiusKm, !hasSearch);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [radiusKm, search]);

  const handleFetchRoute = useCallback(
    async (item, modeOverride = routeMode, coordsOverride = userCoords) => {
      if (!item) return;
      const origin = coordsOverride || userCoords;
      setLoadingRouteId(item.id);
      setUpdatingRouteMode(true);
      setFeedbackMsg('');
      try {
        const res = await getRoute({
          fromLat: origin.lat,
          fromLon: origin.lng,
          restroomId: isMongoObjectId(item.id) ? item.id : undefined,
          toLat: item.lat,
          toLon: item.lng,
          mode: modeOverride,
        });
        const routeObj = res?.data || res;
        const distKm = routeObj?.distance_km ?? routeObj?.distanceKm ?? null;
        const mins = routeObj?.estimated_minutes ?? routeObj?.duration_minutes ?? item.walkMins;
        const steps = Array.isArray(routeObj?.steps) ? routeObj.steps : [];
        const pathLatLon = Array.isArray(routeObj?.path_lat_lon)
          ? routeObj.path_lat_lon
          : [
              [origin.lat, origin.lng],
              [item.lat, item.lng],
            ];

        if (!mountedRef.current) return;
        setRouteMode(modeOverride);
        setRouteInfo({
          restroomId: item.id,
          restroomName: routeObj?.destination || item.name,
          area: routeObj?.destination_address || item.area,
          gateImage: item.gateImage || null,
          hygieneRating: item.hygieneRating || null,
          reviewCount: item.reviewCount || 0,
          mode: routeObj?.mode || modeOverride,
          source: routeObj?.source || 'osrm',
          fromLat: routeObj?.from_lat ?? origin.lat,
          fromLon: routeObj?.from_lon ?? origin.lng,
          toLat: routeObj?.destination_lat ?? item.lat,
          toLon: routeObj?.destination_lon ?? item.lng,
          pathLatLon,
          steps,
          distanceLabel: distKm !== null ? `${Number(distKm).toFixed(2)} km` : `~${item.walkMins} min`,
          etaLabel: `${Math.max(1, Math.round(Number(mins) || item.walkMins))} min`,
        });
      } catch (_err) {
        if (!mountedRef.current) return;
        const fallbackDist = calculateDistanceKm(origin.lat, origin.lng, item.lat, item.lng);
        const estMins = estimateModeMinutes(fallbackDist, modeOverride, item.walkMins);
        setRouteMode(modeOverride);
        setRouteInfo({
          restroomId: item.id,
          restroomName: item.name,
          area: item.area,
          gateImage: item.gateImage || null,
          hygieneRating: item.hygieneRating || null,
          reviewCount: item.reviewCount || 0,
          mode: modeOverride,
          source: 'fallback',
          fromLat: origin.lat,
          fromLon: origin.lng,
          toLat: item.lat,
          toLon: item.lng,
          pathLatLon: [
            [origin.lat, origin.lng],
            [item.lat, item.lng],
          ],
          steps: [
            {
              instruction: `Head toward ${item.name}`,
              distance_meters: fallbackDist !== null ? Math.round(fallbackDist * 1000) : undefined,
            },
          ],
          distanceLabel: fallbackDist !== null ? `${fallbackDist.toFixed(2)} km` : `~${estMins} min`,
          etaLabel: `${estMins} min`,
        });
      } finally {
        if (mountedRef.current) {
          setLoadingRouteId(null);
          setUpdatingRouteMode(false);
        }
      }
    },
    [routeMode, userCoords]
  );

  const detectLiveLocation = useCallback(async () => {
    setLocationStatus('detecting');
    setLocationMessage('Fetching GPS…');
    try {
      const coords = await getUserLiveLocation();
      if (!mountedRef.current) return;
      const nextCoords = { lat: coords.lat, lng: coords.lng };
      setUserCoords(nextCoords);
      setLocationStatus('live');
      setLocationMessage(coords.accuracy ? `±${coords.accuracy}m accuracy` : 'Live GPS');
      await loadNearby(nextCoords.lat, nextCoords.lng);

      if (routeInfo?.restroomId) {
        await handleFetchRoute(
          {
            id: routeInfo.restroomId,
            name: routeInfo.restroomName,
            area: routeInfo.area,
            lat: routeInfo.toLat,
            lng: routeInfo.toLon,
            walkMins: 3,
          },
          routeMode,
          nextCoords
        );
      }
    } catch (err) {
      if (!mountedRef.current) return;
      setUserCoords(DEFAULT_USER_COORDS);
      setLocationStatus('fallback');
      setLocationMessage(err?.message || 'Bhopal fallback');
      await loadNearby(DEFAULT_USER_COORDS.lat, DEFAULT_USER_COORDS.lng);
    }
  }, [loadNearby, routeInfo, routeMode, handleFetchRoute]);

  const handleUseFallback = useCallback(async () => {
    setUserCoords(DEFAULT_USER_COORDS);
    setLocationStatus('fallback');
    setLocationMessage('MP Nagar, Bhopal');
    await loadNearby(DEFAULT_USER_COORDS.lat, DEFAULT_USER_COORDS.lng);
  }, [loadNearby]);

  useEffect(() => {
    detectLiveLocation();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!activeToken?.id || isOffline) return undefined;
    const currentStatus = String(activeToken.status || '').toUpperCase();
    if (currentStatus !== 'PENDING' && currentStatus !== 'APPROVED') return undefined;

    let active = true;
    const syncTokenStatus = async () => {
      try {
        const res = await getTokenStatus(activeToken.id);
        const latest = res?.data || res?.token || res;
        if (!active || !latest?.status) return;

        const nextStatus = String(latest.status).toUpperCase();
        setActiveToken((prev) => {
          if (!prev || prev.id !== activeToken.id) return prev;
          return {
            ...prev,
            status: nextStatus,
            verificationCode: latest.verification_code ?? prev.verificationCode,
            gateImage: latest.gate_image ?? prev.gateImage,
            queuePosition: latest.queue_position ?? prev.queuePosition,
            expiresAt: latest.expires_at ?? prev.expiresAt,
            checkedInAt: latest.checked_in_at ?? prev.checkedInAt,
            hasFeedback: latest.has_feedback ?? prev.hasFeedback,
            remainingSeconds: latest.remaining_seconds ?? prev.remainingSeconds,
            managerNote: latest.manager_note ?? prev.managerNote,
            fromOfflineCache: false,
          };
        });
        if (nextStatus !== 'PENDING') {
          loadUserHistory();
          loadNearby(userCoords.lat, userCoords.lng);
        }
      } catch (_err) {
        // Offline / unreachable: keep showing cached token pass seamlessly
      }
    };

    syncTokenStatus();
    const timer = setInterval(syncTokenStatus, 3000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [activeToken?.id, activeToken?.status, isOffline, loadUserHistory, loadNearby, userCoords.lat, userCoords.lng]);

  const dynamicWashrooms = useMemo(() => {
    return washroomSource.map((item, index) => {
      const computedDist = calculateDistanceKm(userCoords.lat, userCoords.lng, item.lat, item.lng);
      const distanceKm = computedDist !== null ? computedDist : item.distanceKm;
      let walkMins = distanceKm !== null ? estimateWalkMinutes(distanceKm) : item.walkMins;
      let status = item.status;
      let menSlots = item.slots.men;
      let ladiesSlots = item.slots.ladies;

      if (situationMode === 'rush') {
        walkMins = walkMins + 2;
        status = index === 0 || index === 3 ? 'Cleaning / Busy' : item.status;
        menSlots = Math.max(0, item.slots.men - 1);
        ladiesSlots = Math.max(0, item.slots.ladies - 1);
      }

      return {
        ...item,
        distanceKm,
        walkMins,
        status,
        liveSlots: {
          men: menSlots,
          ladies: ladiesSlots,
          child: item.slots.child,
        },
      };
    });
  }, [washroomSource, situationMode, userCoords]);

  const filteredList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return dynamicWashrooms
      .filter((item) => {
        const modeOk = situationMode === 'budget' ? item.baseFee <= 5 : true;
        const hygieneOk = hygieneFilter === 'top' ? Number(item.hygieneRating ?? 4.8) >= 4.8 : true;
        const accessOk = accessibleOnly ? item.isAccessible !== false : true;
        // Strict GPS proximity filter when no search fallback is entered
        const distOk = q
          ? true
          : typeof item.distanceKm === 'number'
          ? item.distanceKm <= radiusKm
          : false;

        const searchOk =
          !q ||
          item.name.toLowerCase().includes(q) ||
          item.area.toLowerCase().includes(q) ||
          item.city.toLowerCase().includes(q) ||
          item.hygiene.toLowerCase().includes(q);
        return modeOk && hygieneOk && accessOk && distOk && searchOk;
      })
      .sort((a, b) => {
        const distA = typeof a.distanceKm === 'number' ? a.distanceKm : 999999;
        const distB = typeof b.distanceKm === 'number' ? b.distanceKm : 999999;
        return distA - distB;
      });
  }, [dynamicWashrooms, situationMode, hygieneFilter, accessibleOnly, radiusKm, search]);

  const totalGuests = guests.men + guests.ladies + guests.child;
  const selectedService = SERVICE_TYPES.find((s) => s.id === serviceId) || SERVICE_TYPES[0];
  const estimatedFee = selectedWashroom
    ? Math.round(selectedWashroom.baseFee * selectedService.multiplier * Math.max(1, totalGuests))
    : 0;

  const updateGuestCount = (key, delta) => {
    setGuests((prev) => {
      const nextVal = Math.max(0, prev[key] + delta);
      const next = { ...prev, [key]: nextVal };
      if (next.men + next.ladies + next.child === 0) return prev;
      return next;
    });
  };

  const handleOpenBooking = (item) => {
    setSelectedWashroom(item);
    setGuests({ men: 1, ladies: 0, child: 0 });
    setServiceId('washroom');
    setFeedbackMsg('');
  };

  const handleConfirmToken = async () => {
    if (!selectedWashroom || submittingToken) return;
    setSubmittingToken(true);
    setFeedbackMsg('');

    const bookedItem = selectedWashroom;
    const fallbackCode = `QL-${Math.floor(100000 + Math.random() * 900000)}`;
    const payload = {
      restroom_id: bookedItem.id,
      user_name: currentUser?.name || currentUser?.username || 'Guest User',
      user_lat: userCoords.lat,
      user_lon: userCoords.lng,
    };

    try {
      const data = await requestToken(payload);
      const tokenDoc = data?.data || data?.token || data || {};
      const tokenCode = tokenDoc?.token_code || tokenDoc?.code || fallbackCode;
      const statusText = String(tokenDoc?.status || 'PENDING').toUpperCase();

      setActiveToken({
        id: tokenDoc?.token_id || tokenDoc?.id || tokenDoc?._id || null,
        code: tokenCode,
        verificationCode: tokenDoc?.verification_code || tokenCode,
        status: statusText,
        restroomId: tokenDoc?.restroom_id || bookedItem.id,
        washroomName: tokenDoc?.restroom_name || bookedItem.name,
        area: tokenDoc?.restroom_address || bookedItem.area,
        gateImage: tokenDoc?.gate_image || bookedItem.gateImage || null,
        lat: bookedItem.lat,
        lng: bookedItem.lng,
        walkMins: bookedItem.walkMins,
        serviceLabel: selectedService.label,
        durationMins: selectedService.mins,
        guests: { ...guests },
        totalFee: estimatedFee,
        queuePosition: tokenDoc?.queue_position || 1,
        expiresAt: tokenDoc?.expires_at || new Date(Date.now() + 15 * 60 * 1000).toISOString(),
        checkedInAt: tokenDoc?.checked_in_at || null,
        hasFeedback: Boolean(tokenDoc?.has_feedback),
        remainingSeconds: tokenDoc?.remaining_seconds ?? 900,
        managerNote: tokenDoc?.manager_note || null,
        fromOfflineCache: false,
      });

      await handleFetchRoute(bookedItem, routeMode, userCoords);
      loadUserHistory();
      loadNearby(userCoords.lat, userCoords.lng);
      setSelectedWashroom(null);
    } catch (err) {
      const detail = err?.response?.data?.detail || err?.message || 'Backend unreachable';
      const fallbackExpiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
      setActiveToken({
        id: null,
        code: fallbackCode,
        verificationCode: fallbackCode,
        status: 'LOCAL',
        restroomId: bookedItem.id,
        washroomName: bookedItem.name,
        area: bookedItem.area,
        gateImage: bookedItem.gateImage || null,
        lat: bookedItem.lat,
        lng: bookedItem.lng,
        walkMins: bookedItem.walkMins,
        serviceLabel: selectedService.label,
        durationMins: selectedService.mins,
        guests: { ...guests },
        totalFee: estimatedFee,
        expiresAt: fallbackExpiresAt,
        remainingSeconds: 900,
        managerNote: null,
        fromOfflineCache: true,
      });
      await handleFetchRoute(bookedItem, routeMode, userCoords);
      setFeedbackMsg(`Offline / fallback pass saved: ${detail}`);
      setSelectedWashroom(null);
    } finally {
      setSubmittingToken(false);
    }
  };

  const handleCompleteVisit = async (tokenObj) => {
    if (!tokenObj?.id || completingVisit) return;
    setCompletingVisit(true);
    setFeedbackMsg('');
    try {
      const res = await completeTokenVisit(tokenObj.id);
      const updated = res?.data || {};
      setActiveToken((prev) =>
        prev && prev.id === tokenObj.id
          ? {
              ...prev,
              status: 'COMPLETED',
              completedAt: updated.completed_at || new Date().toISOString(),
            }
          : prev
      );
      loadUserHistory();
      loadNearby(userCoords.lat, userCoords.lng);
      if (!tokenObj.hasFeedback) {
        setFeedbackTarget({
          restroomId: tokenObj.restroomId,
          restroomName: tokenObj.washroomName,
          tokenId: tokenObj.id,
          tokenCode: tokenObj.code,
        });
      }
    } catch (err) {
      setFeedbackMsg(err?.response?.data?.detail || 'Could not mark visit complete.');
    } finally {
      setCompletingVisit(false);
    }
  };

  const handleFeedbackSubmitted = ({ restroomId, tokenId, hygieneRating, reviewCount }) => {
    if (typeof hygieneRating === 'number') {
      setWashroomSource((prev) =>
        prev.map((w) =>
          w.id === restroomId
            ? { ...w, hygieneRating, reviewCount: reviewCount ?? (w.reviewCount || 0) + 1 }
            : w
        )
      );
      setRouteInfo((prev) =>
        prev && prev.restroomId === restroomId
          ? { ...prev, hygieneRating, reviewCount: reviewCount ?? prev.reviewCount }
          : prev
      );
    }
    if (tokenId && activeToken?.id === tokenId) {
      setActiveToken((prev) => (prev ? { ...prev, hasFeedback: true } : prev));
    }
    loadUserHistory();
  };

  const resetAllFilters = () => {
    setDrawerOpen(false);
    setSituationMode('all');
    setHygieneFilter('all');
    setAccessibleOnly(false);
    setRadiusKm(2);
    setSearch('');
  };

  const scrollToSection = (id) => {
    setDrawerOpen(false);
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const profileInitial = (currentUser?.name || currentUser?.username || 'U').trim().charAt(0).toUpperCase();
  void tickNow;
  const liveRemainingSeconds = activeToken
    ? computeSecondsRemaining(activeToken.expiresAt, activeToken.remainingSeconds)
    : 0;
  const remainingLabel =
    activeToken &&
    (activeToken.status === 'PENDING' || activeToken.status === 'APPROVED' || activeToken.status === 'LOCAL') &&
    !activeToken.checkedInAt
      ? formatCountdownMmSs(liveRemainingSeconds)
      : null;

  return (
    <div style={{ minHeight: '100vh', background: 'var(--ql-canvas)', color: 'var(--ql-ink)', overflowX: 'hidden' }}>
      {/* Clean Utility Header */}
      <header
        className="ql-header"
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 30,
          padding: '12px 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <button
            type="button"
            aria-label="Open menu"
            onClick={() => setDrawerOpen(true)}
            style={{
              width: '38px',
              height: '38px',
              borderRadius: '10px',
              border: '1px solid #cbd5e1',
              background: '#ffffff',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '4px',
            }}
          >
            <span style={{ width: '16px', height: '2px', background: '#0f172a' }} />
            <span style={{ width: '16px', height: '2px', background: '#0f172a' }} />
            <span style={{ width: '16px', height: '2px', background: '#0f172a' }} />
          </button>

          <button
            type="button"
            onClick={resetAllFilters}
            style={{
              background: 'none',
              border: 'none',
              padding: 0,
              fontSize: '20px',
              fontWeight: 800,
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              color: '#0f172a',
            }}
          >
            <span>Quick</span>
            <span
              style={{
                background: '#0f766e',
                color: '#ffffff',
                padding: '2px 10px',
                borderRadius: '8px',
              }}
            >
              Loo
            </span>
          </button>
        </div>

        <nav aria-label="Primary sections" style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => scrollToSection('user-dashboard')}
            className="ql-btn-secondary"
            style={{ padding: '7px 12px', fontSize: '13.5px' }}
          >
            Dashboard
          </button>
          <button
            type="button"
            onClick={() => scrollToSection('washroom-finder')}
            className="ql-btn-secondary"
            style={{ padding: '7px 12px', fontSize: '13.5px' }}
          >
            Washrooms
          </button>
          <button
            type="button"
            onClick={() => scrollToSection('how-quickloo-works')}
            className="ql-btn-secondary"
            style={{ padding: '7px 12px', fontSize: '13.5px' }}
          >
            How It Works
          </button>
        </nav>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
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
            onClick={() => setSosOpen(true)}
            aria-label="Open SOS and Safety"
            style={{
              background: 'var(--ql-danger-bg)',
              color: 'var(--ql-danger-ink)',
              border: '1px solid var(--ql-danger-border)',
              padding: '7px 12px',
              borderRadius: '10px',
              fontSize: '13px',
              fontWeight: 700,
            }}
          >
            SOS &amp; Safety
          </button>

          <span
            style={{
              background: locationStatus === 'live' ? '#ecfdf5' : '#f1f5f9',
              color: locationStatus === 'live' ? '#0f766e' : '#475569',
              border: locationStatus === 'live' ? '1px solid #a7f3d0' : '1px solid #e2e8f0',
              padding: '6px 10px',
              borderRadius: '8px',
              fontSize: '12.5px',
              fontWeight: 700,
            }}
          >
            {loadingRestrooms ? 'Syncing…' : locationStatus === 'live' ? 'GPS Live' : 'Fallback'}
          </span>

          <button
            type="button"
            title={currentUser ? `${currentUser.name || currentUser.username} — Profile` : 'Profile'}
            aria-label={currentUser ? 'Open user profile' : 'Open login'}
            onClick={() => {
              if (onOpenProfile) onOpenProfile();
              else if (onOpenLogin) onOpenLogin();
            }}
            style={{
              width: '36px',
              height: '36px',
              borderRadius: '10px',
              border: '1px solid #cbd5e1',
              background: currentUser ? '#0f766e' : '#ffffff',
              color: currentUser ? '#ffffff' : '#0f172a',
              fontWeight: 700,
              fontSize: '14px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {currentUser ? profileInitial : '👤'}
          </button>

          {currentUser ? (
            <button
              type="button"
              onClick={onLogout}
              className="ql-btn-secondary"
              style={{ padding: '7px 14px', fontSize: '13.5px', color: '#dc2626', borderColor: '#fecaca' }}
            >
              Logout
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenLogin}
              className="ql-btn-primary"
              style={{ padding: '7px 14px', fontSize: '13.5px' }}
            >
              Login
            </button>
          )}
        </div>
      </header>

      {/* Slide-out Drawer */}
      {drawerOpen && (
        <div
          onClick={() => setDrawerOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.45)',
            zIndex: 60,
            display: 'flex',
          }}
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '280px',
              maxWidth: '84vw',
              height: '100%',
              background: 'var(--ql-surface)',
              padding: '20px 16px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              borderRight: '1px solid var(--ql-border)',
            }}
          >
            <div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  paddingBottom: '12px',
                  borderBottom: '1px solid var(--ql-border)',
                  marginBottom: '14px',
                }}
              >
                <span style={{ fontWeight: 800, fontSize: '18px', color: 'var(--ql-ink)' }}>Quick-Loo</span>
                <button
                  type="button"
                  aria-label="Close Menu"
                  onClick={() => setDrawerOpen(false)}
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

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="ql-btn-secondary"
                  style={{ padding: '10px 12px', textAlign: 'left', fontSize: '14px' }}
                >
                  Reset filters
                </button>
                <button
                  type="button"
                  onClick={() => scrollToSection('user-dashboard')}
                  className="ql-btn-secondary"
                  style={{ padding: '10px 12px', textAlign: 'left', fontSize: '14px' }}
                >
                  Overview &amp; Queue
                </button>
                <button
                  type="button"
                  onClick={() => scrollToSection('how-quickloo-works')}
                  className="ql-btn-secondary"
                  style={{ padding: '10px 12px', textAlign: 'left', fontSize: '14px' }}
                >
                  How It Works
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    setSosOpen(true);
                  }}
                  style={{
                    padding: '10px 12px',
                    borderRadius: '10px',
                    border: '1px solid #fecaca',
                    background: '#fef2f2',
                    color: '#dc2626',
                    fontWeight: 700,
                    fontSize: '14px',
                    textAlign: 'left',
                  }}
                >
                  SOS &amp; Safety
                </button>
                {onBack && (
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      onBack();
                    }}
                    className="ql-btn-secondary"
                    style={{ padding: '10px 12px', textAlign: 'left', fontSize: '14px' }}
                  >
                    Back
                  </button>
                )}
              </div>
            </div>

            <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: '14px' }}>
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  if (currentUser && onLogout) onLogout();
                  else if (onOpenLogin) onOpenLogin();
                }}
                className="ql-btn-primary"
                style={{
                  width: '100%',
                  padding: '10px',
                  fontSize: '14px',
                  background: currentUser ? '#dc2626' : undefined,
                  borderColor: currentUser ? '#dc2626' : undefined,
                }}
              >
                {currentUser ? `Logout (${currentUser.name || currentUser.username})` : 'Login / Partner'}
              </button>
            </div>
          </aside>
        </div>
      )}

      <main style={{ maxWidth: '1160px', margin: '0 auto', padding: '22px 18px 96px' }}>
        {/* Search & Filter Toolbar */}
        <section className="ql-card" style={{ padding: '20px', marginBottom: '20px' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '12px',
              marginBottom: '14px',
            }}
          >
            <div>
              <h1 style={{ margin: '0 0 2px', fontSize: '26px', fontWeight: 800, color: 'var(--ql-ink)' }}>
                Verified Hotel Washrooms Near You
              </h1>
              <div style={{ fontSize: '14px', color: 'var(--ql-ink-muted)' }}>
                Live availability · Hygiene ratings · Isolated hotel queues
              </div>
            </div>

            <button
              type="button"
              onClick={() => scrollToSection('how-quickloo-works')}
              className="ql-btn-secondary"
              style={{ padding: '8px 14px', fontSize: '13.5px' }}
            >
              Walkthrough
            </button>
          </div>

          <LocationButton
            userCoords={userCoords}
            locationStatus={locationStatus}
            locationMessage={locationMessage}
            onDetectLocation={detectLiveLocation}
            onUseFallback={handleUseFallback}
          />

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center', marginBottom: '12px' }}>
            <input
              type="text"
              aria-label="Area or hotel search fallback"
              placeholder="Area or hotel name (overrides 2 km radius)…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{
                flex: '1 1 260px',
                padding: '10px 14px',
                borderRadius: '10px',
                border: '1px solid var(--ql-border-strong)',
                fontSize: '15px',
                background: 'var(--ql-surface)',
                color: 'var(--ql-ink)',
              }}
            />

            <div
              className="ql-surface-subtle"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                borderRadius: '10px',
                padding: '7px 12px',
              }}
            >
              <label htmlFor="gps-radius-slider" style={{ fontSize: '13px', fontWeight: 700, color: 'var(--ql-ink)', whiteSpace: 'nowrap' }}>
                Radius: {radiusKm} km
              </label>
              <input
                id="gps-radius-slider"
                type="range"
                min="2"
                max="15"
                step="1"
                value={radiusKm}
                onChange={(e) => setRadiusKm(Number(e.target.value))}
                style={{ width: '110px', accentColor: '#0f766e' }}
              />
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
            <button
              type="button"
              onClick={() => setHygieneFilter((prev) => (prev === 'top' ? 'all' : 'top'))}
              style={{
                padding: '7px 12px',
                borderRadius: '8px',
                border: hygieneFilter === 'top' ? '1px solid #0f766e' : '1px solid var(--ql-border)',
                background: hygieneFilter === 'top' ? 'var(--ql-mint-tint)' : 'var(--ql-surface)',
                color: hygieneFilter === 'top' ? 'var(--ql-teal-ink)' : 'var(--ql-ink-muted)',
                fontSize: '13px',
                fontWeight: 600,
              }}
            >
              Top Hygiene (4.8+★)
            </button>

            <button
              type="button"
              onClick={() => setAccessibleOnly((prev) => !prev)}
              style={{
                padding: '7px 12px',
                borderRadius: '8px',
                border: accessibleOnly ? '1px solid #0f766e' : '1px solid var(--ql-border)',
                background: accessibleOnly ? 'var(--ql-mint-tint)' : 'var(--ql-surface)',
                color: accessibleOnly ? 'var(--ql-teal-ink)' : 'var(--ql-ink-muted)',
                fontSize: '13px',
                fontWeight: 600,
              }}
            >
              Accessible
            </button>

            {[
              { id: 'all', label: 'Standard' },
              { id: 'rush', label: 'Peak Rush' },
              { id: 'budget', label: '₹5 Saver' },
            ].map((pill) => {
              const active = situationMode === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setSituationMode(pill.id)}
                  style={{
                    padding: '7px 12px',
                    borderRadius: '8px',
                    border: active ? '1px solid #0f766e' : '1px solid var(--ql-border)',
                    background: active ? '#0f766e' : 'var(--ql-surface)',
                    color: active ? '#ffffff' : 'var(--ql-ink-muted)',
                    fontSize: '13px',
                    fontWeight: 600,
                  }}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>
        </section>

        {feedbackMsg && (
          <div
            role="alert"
            style={{
              background: '#fffbeb',
              border: '1px solid #fde68a',
              color: '#b45309',
              borderRadius: '12px',
              padding: '10px 14px',
              marginBottom: '18px',
              fontSize: '14px',
              fontWeight: 600,
            }}
          >
            {feedbackMsg}
          </div>
        )}

        {/* User Dashboard Overview */}
        <UserDashboardOverview
          currentUser={currentUser}
          washrooms={dynamicWashrooms}
          filteredCount={filteredList.length}
          activeToken={activeToken}
          bookingHistory={bookingHistory}
          loadingHistory={loadingHistory}
          remainingLabel={remainingLabel}
          isOffline={isOffline}
          completingVisit={completingVisit}
          onShowTokenRoute={(token) =>
            handleFetchRoute({
              id: token.restroomId,
              name: token.washroomName,
              area: token.area,
              gateImage: token.gateImage,
              lat: token.lat,
              lng: token.lng,
              walkMins: token.walkMins || 3,
            })
          }
          onCompleteVisit={handleCompleteVisit}
          onRateBooking={(target) => setFeedbackTarget(target)}
          onDismissActiveToken={() => {
            setActiveToken(null);
            clearCachedTokenPass();
            setChatOpen(false);
          }}
          onSelectHotelForRoute={(hotel) => handleFetchRoute(hotel)}
          onOpenLogin={onOpenLogin}
          onRefreshHistory={loadUserHistory}
        />

        {/* Google Maps-Style Route View */}
        {routeInfo && (
          <RouteMap
            routeInfo={routeInfo}
            loadingMode={updatingRouteMode}
            onChangeMode={(nextMode) =>
              handleFetchRoute(
                {
                  id: routeInfo.restroomId,
                  name: routeInfo.restroomName,
                  area: routeInfo.area,
                  lat: routeInfo.toLat,
                  lng: routeInfo.toLon,
                  walkMins: 3,
                },
                nextMode
              )
            }
            onRefreshRoute={() =>
              handleFetchRoute(
                {
                  id: routeInfo.restroomId,
                  name: routeInfo.restroomName,
                  area: routeInfo.area,
                  lat: routeInfo.toLat,
                  lng: routeInfo.toLon,
                  walkMins: 3,
                },
                routeInfo.mode
              )
            }
            onClose={() => setRouteInfo(null)}
          />
        )}

        {/* Verified Washrooms Grid */}
        <section id="washroom-finder" aria-labelledby="washroom-finder-heading" style={{ marginBottom: '28px' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '10px',
              marginBottom: '14px',
            }}
          >
            <h2 id="washroom-finder-heading" style={{ margin: 0, fontSize: '20px', fontWeight: 700, color: '#0f172a' }}>
              {search.trim()
                ? `Search Results (${filteredList.length})`
                : `Within ${radiusKm} km (${filteredList.length})`}
            </h2>

            {(search || hygieneFilter !== 'all' || accessibleOnly || radiusKm !== 2 || situationMode !== 'all') && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="ql-btn-secondary"
                style={{ padding: '7px 14px', fontSize: '13px' }}
              >
                Reset to 2 km
              </button>
            )}
          </div>

          {filteredList.length === 0 ? (
            <div className="ql-card" style={{ padding: '28px', textAlign: 'center', color: '#475569' }}>
              <div style={{ fontSize: '16px', fontWeight: 700, color: '#0f172a', marginBottom: '6px' }}>
                {search.trim()
                  ? 'No matching washrooms found'
                  : `No washrooms within ${radiusKm} km of your location`}
              </div>
              <div style={{ fontSize: '13.5px', color: '#64748b', marginBottom: '14px' }}>
                Expand the radius slider or search by area name above.
              </div>
              <div style={{ display: 'flex', justifyContent: 'center', gap: '10px', flexWrap: 'wrap' }}>
                {radiusKm < 5 && (
                  <button
                    type="button"
                    onClick={() => setRadiusKm(5)}
                    className="ql-btn-primary"
                    style={{ padding: '9px 16px', fontSize: '14px' }}
                  >
                    Expand to 5 km
                  </button>
                )}
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="ql-btn-secondary"
                  style={{ padding: '9px 16px', fontSize: '14px' }}
                >
                  Reset filters
                </button>
              </div>
            </div>
          ) : (
            <div className="ql-cards-grid">
              {filteredList.map((item) => (
                <PlaceCard
                  key={item.id}
                  restroom={item}
                  loadingRoute={loadingRouteId === item.id}
                  isBookedActive={activeToken?.restroomId === item.id}
                  onBookToken={handleOpenBooking}
                  onShowRoute={(selected) => handleFetchRoute(selected)}
                  onPreviewPhoto={(selected) => setPreviewWashroom(selected)}
                />
              ))}
            </div>
          )}
        </section>

        {/* Interactive Walkthrough */}
        <HowItWorksSection
          onQuickAction={(stepId) => {
            if (stepId === 'navigate' && filteredList[0]) {
              handleFetchRoute(filteredList[0]);
            } else {
              scrollToSection('washroom-finder');
            }
          }}
        />

        {/* Photo Preview Modal */}
        <PhotoPreviewModal
          restroom={previewWashroom}
          onClose={() => setPreviewWashroom(null)}
          onBookToken={handleOpenBooking}
          onShowRoute={(selected) => handleFetchRoute(selected)}
        />

        {/* Visit Feedback & Rating Modal */}
        <FeedbackModal
          target={feedbackTarget}
          currentUser={currentUser}
          onClose={() => setFeedbackTarget(null)}
          onSubmitted={handleFeedbackSubmitted}
        />

        {/* Per-Hotel Complaint / Issue Report Modal */}
        <ComplaintModal
          target={complaintTarget}
          currentUser={currentUser}
          onClose={() => setComplaintTarget(null)}
        />

        {/* SOS Modal */}
        <EmergencySosModal
          isOpen={sosOpen}
          onClose={() => setSosOpen(false)}
          initialCoords={userCoords}
          washrooms={dynamicWashrooms}
          onCoordsUpdate={(next) => {
            setUserCoords(next);
            setLocationStatus('live');
            setLocationMessage('SOS GPS');
          }}
          onSelectSafeRoute={(spot, latestCoords) => handleFetchRoute(spot, routeMode, latestCoords)}
        />

        {/* Floating Quick-Loo AI Chat Button (FAB) */}
        <QuickLooAiFab
          isOpen={chatOpen}
          hasActiveBooking={Boolean(activeToken?.id)}
          onClick={() => setChatOpen(true)}
        />

        {/* Context-Aware Quick-Loo AI & Hotel Booking Chat Drawer */}
        <BookingChatDrawer
          activeToken={activeToken}
          currentUser={currentUser}
          washrooms={filteredList}
          radiusKm={radiusKm}
          isOpen={chatOpen}
          onClose={() => setChatOpen(false)}
          onOpenRoute={(target) => {
            setChatOpen(false);
            handleFetchRoute(target);
            scrollToSection('user-dashboard');
          }}
          onOpenComplaint={(target) => {
            setChatOpen(false);
            setComplaintTarget(target);
          }}
          onViewToken={() => {
            setChatOpen(false);
            scrollToSection('user-dashboard');
          }}
          onOpenSos={() => {
            setChatOpen(false);
            setSosOpen(true);
          }}
        />

        {/* Token Booking Modal */}
        {selectedWashroom && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="book-token-title"
            onClick={() => setSelectedWashroom(null)}
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(15, 23, 42, 0.55)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '16px',
              zIndex: 80,
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="ql-modal"
              style={{
                borderRadius: '18px',
                maxWidth: '440px',
                width: '100%',
                padding: '22px',
                boxShadow: '0 20px 44px rgba(15, 23, 42, 0.28)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px', marginBottom: '14px' }}>
                <div>
                  <h3 id="book-token-title" style={{ margin: '0 0 2px', fontSize: '19px', fontWeight: 700, color: 'var(--ql-ink)' }}>
                    {selectedWashroom.name}
                  </h3>
                  <div style={{ fontSize: '13.5px', color: 'var(--ql-ink-muted)' }}>
                    {selectedWashroom.area}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Close booking dialog"
                  onClick={() => setSelectedWashroom(null)}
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

              <div
                className="ql-surface-subtle"
                style={{
                  borderRadius: '12px',
                  padding: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                  marginBottom: '14px',
                }}
              >
                <div style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--ql-ink-subtle)', textTransform: 'uppercase' }}>
                  Guests
                </div>
                {['men', 'ladies', 'child'].map((k) => (
                  <div
                    key={k}
                    style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '14.5px' }}
                  >
                    <span style={{ textTransform: 'capitalize', fontWeight: 600, color: 'var(--ql-ink)' }}>{k}</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <button
                        type="button"
                        aria-label={`Decrease ${k} guests`}
                        onClick={() => updateGuestCount(k, -1)}
                        style={{
                          width: '30px',
                          height: '30px',
                          borderRadius: '8px',
                          border: '1px solid var(--ql-border-strong)',
                          background: 'var(--ql-surface)',
                          color: 'var(--ql-ink)',
                          fontWeight: 700,
                        }}
                      >
                        -
                      </button>
                      <strong style={{ minWidth: '18px', textAlign: 'center' }}>{guests[k]}</strong>
                      <button
                        type="button"
                        aria-label={`Increase ${k} guests`}
                        onClick={() => updateGuestCount(k, 1)}
                        style={{
                          width: '30px',
                          height: '30px',
                          borderRadius: '8px',
                          border: '1px solid var(--ql-border-strong)',
                          background: 'var(--ql-surface)',
                          color: 'var(--ql-ink)',
                          fontWeight: 700,
                        }}
                      >
                        +
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div style={{ marginBottom: '16px' }}>
                <div style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--ql-ink-subtle)', textTransform: 'uppercase', marginBottom: '8px' }}>
                  Service
                </div>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {SERVICE_TYPES.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setServiceId(s.id)}
                      style={{
                        padding: '7px 12px',
                        borderRadius: '8px',
                        border: serviceId === s.id ? '1px solid #0f766e' : '1px solid var(--ql-border-strong)',
                        background: serviceId === s.id ? '#0f766e' : 'var(--ql-surface)',
                        color: serviceId === s.id ? '#ffffff' : 'var(--ql-ink)',
                        fontSize: '13px',
                        fontWeight: 600,
                      }}
                    >
                      {s.label} · {s.mins}m
                    </button>
                  ))}
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  paddingTop: '12px',
                  borderTop: '1px solid var(--ql-border)',
                }}
              >
                <div>
                  <div style={{ fontSize: '11.5px', color: 'var(--ql-ink-subtle)', fontWeight: 700 }}>TOTAL</div>
                  <strong style={{ fontSize: '20px', color: 'var(--ql-ink)' }}>₹{estimatedFee}</strong>
                </div>

                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setSelectedWashroom(null)}
                    className="ql-btn-secondary"
                    style={{ padding: '9px 14px', fontSize: '14px' }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={submittingToken}
                    onClick={handleConfirmToken}
                    className="ql-btn-primary"
                    style={{ padding: '9px 18px', fontSize: '14px' }}
                  >
                    {submittingToken ? 'Booking…' : 'Confirm token'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
