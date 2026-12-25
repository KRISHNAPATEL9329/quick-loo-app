import axios from 'axios';

const DEFAULT_API_URL =
  typeof window !== 'undefined' && window.location.hostname.endsWith('onrender.com')
    ? 'https://quick-loo-app.onrender.com'
    : 'http://127.0.0.1:8000';

const sanitizeBaseUrl = (value) => {
  if (!value || typeof value !== 'string') return '';
  const mdMatch = value.match(/\]\((https?:\/\/[^)\s]+)\)/i);
  const raw = (mdMatch ? mdMatch[1] : value)
    .trim()
    .replace(/^\[+|\]+$/g, '')
    .replace(/^["']+|["']+$/g, '');
  return /^https?:\/\//i.test(raw) ? raw.replace(/\/+$/, '') : '';
};

const RAW_BASE_URL =
  sanitizeBaseUrl(process.env.REACT_APP_API_URL) || DEFAULT_API_URL;
export const ROOT_URL = RAW_BASE_URL.replace(/\/api$/i, '');
const API_BASE_URL = `${ROOT_URL}/api`;

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 10000,
});

const rootApi = axios.create({
  baseURL: ROOT_URL,
  timeout: 10000,
});

export const resolveMediaUrl = (url) => {
  if (!url || typeof url !== 'string') return null;
  if (/^(https?:|data:|blob:)/i.test(url)) return url;
  if (url.startsWith('/static/')) return `${ROOT_URL}${url}`;
  return url;
};

// Aas-paas ke restrooms fetch karne ke liye function
export const getNearbyRestrooms = async (lng, lat, radiusMeters = 2000, strictRadius = true) => {
  try {
    const response = await rootApi.get('/restrooms/nearby', {
      params: { lon: lng, lat, max_distance_m: radiusMeters, strict_radius: strictRadius },
    });
    return response.data;
  } catch (error) {
    console.error('Error fetching nearby restrooms:', error);
    throw error;
  }
};

// Single restroom details fetch karne ke liye
export const getRestroomById = async (restroomId) => {
  try {
    const response = await rootApi.get(`/restrooms/${encodeURIComponent(restroomId)}`);
    return response.data;
  } catch (error) {
    console.error('Error fetching restroom details:', error);
    throw error;
  }
};

// Naya restroom add karne ke liye function
export const addRestroom = async (restroomData) => {
  try {
    const response = await rootApi.post('/loos/', restroomData);
    return response.data;
  } catch (error) {
    console.error('Error adding restroom:', error);
    throw error;
  }
};

// Access token request karne ke liye function
export const requestToken = async (payload) => {
  try {
    const response = await rootApi.post('/tokens/request', payload);
    return response.data;
  } catch (error) {
    console.error('Error requesting token:', error);
    throw error;
  }
};

// Manager dwara token approve/reject karne ke liye function
export const decideToken = async (tokenId, decisionPayload) => {
  try {
    const response = await rootApi.post(
      `/tokens/${encodeURIComponent(tokenId)}/decision`,
      decisionPayload
    );
    return response.data;
  } catch (error) {
    console.error('Error updating token decision:', error);
    throw error;
  }
};

export const completeTokenVisit = async (tokenId) => {
  const response = await rootApi.post(`/tokens/${encodeURIComponent(tokenId)}/complete`);
  return response.data;
};

// Route aur steps fetch karne ke liye function
export const getRoute = async ({ fromLat, fromLon, restroomId, toLat, toLon, mode = 'walking' }) => {
  try {
    const params = {
      from_lat: fromLat,
      from_lon: fromLon,
      mode,
    };
    if (restroomId) params.restroom_id = restroomId;
    if (toLat !== undefined && toLat !== null) params.to_lat = toLat;
    if (toLon !== undefined && toLon !== null) params.to_lon = toLon;

    const response = await rootApi.get('/route/', { params });
    return response.data;
  } catch (error) {
    console.error('Error fetching route:', error);
    throw error;
  }
};

export default api;

// User Registration
export const registerUser = async (userData) => {
  const response = await rootApi.post('/auth/register', userData);
  return response.data;
};

// User Login
export const loginUser = async (credentials) => {
  const response = await rootApi.post('/auth/login', credentials);
  return response.data;
};

// Seed 4 isolated hotel manager accounts
export const seedHotelManagers = async () => {
  const response = await rootApi.post('/auth/seed-managers');
  return response.data;
};

// User Token History (Profile ke liye)
export const getUserTokenHistory = async (userName) => {
  const response = await rootApi.get(`/auth/history/${encodeURIComponent(userName)}`);
  return response.data;
};

export const resetUserPassword = async (payload) => {
  const response = await rootApi.post('/auth/forgot-password', payload);
  return response.data;
};

export const getAuthConfig = async () => {
  const response = await rootApi.get('/auth/config');
  return response.data;
};

export const getAuthCaptcha = async () => {
  const response = await rootApi.get('/auth/captcha');
  return response.data;
};

export const sendOtp = async (payload) => {
  const response = await rootApi.post('/auth/send-otp', payload);
  return response.data;
};

export const verifyOtp = async (payload) => {
  const response = await rootApi.post('/auth/verify-otp', payload);
  return response.data;
};

export const googleLogin = async (payload) => {
  const response = await rootApi.post('/auth/google', payload);
  return response.data;
};

export const getAllTokens = async (status = 'ALL', limit = 30, restroomId = null) => {
  try {
    const params = { status, limit };
    if (restroomId) {
      params.restroom_id = restroomId;
    }
    const response = await rootApi.get('/tokens', { params });
    return response.data;
  } catch (error) {
    console.error('Error fetching tokens:', error);
    throw error;
  }
};

export const getTokenStatus = async (tokenId) => {
  try {
    const response = await rootApi.get(`/tokens/${encodeURIComponent(tokenId)}`);
    return response.data;
  } catch (error) {
    console.error('Error fetching token status:', error);
    throw error;
  }
};

export const getRestroomQueueSummary = async (restroomId) => {
  try {
    const response = await rootApi.get(`/tokens/queue/${encodeURIComponent(restroomId)}`);
    return response.data;
  } catch (error) {
    console.error('Error fetching restroom queue summary:', error);
    throw error;
  }
};

export const updateRestroomStatus = async (restroomId, status) => {
  try {
    const response = await rootApi.patch(
      `/restrooms/${encodeURIComponent(restroomId)}/status`,
      { status }
    );
    return response.data;
  } catch (error) {
    console.error('Error updating restroom status:', error);
    throw error;
  }
};

export const updateRestroomListing = async (restroomId, listingData) => {
  try {
    const response = await rootApi.patch(
      `/restrooms/${encodeURIComponent(restroomId)}`,
      listingData
    );
    return response.data;
  } catch (error) {
    console.error('Error updating restroom listing:', error);
    throw error;
  }
};

export const uploadRestroomPhoto = async (restroomId, file) => {
  try {
    const formData = new FormData();
    formData.append('file', file);
    const response = await rootApi.post(
      `/restrooms/${encodeURIComponent(restroomId)}/upload-photo`,
      formData,
      {
        headers: { 'Content-Type': 'multipart/form-data' },
      }
    );
    return response.data;
  } catch (error) {
    console.error('Error uploading restroom photo:', error);
    throw error;
  }
};

export const uploadRestroomPhotos = async (restroomId, files) => {
  const formData = new FormData();
  Array.from(files || []).forEach((f) => formData.append('files', f));
  const response = await rootApi.post(
    `/restrooms/${encodeURIComponent(restroomId)}/upload-photos`,
    formData,
    {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 20000,
    }
  );
  return response.data;
};

export const deleteRestroomPhoto = async (restroomId, imageUrl) => {
  const response = await rootApi.delete(
    `/restrooms/${encodeURIComponent(restroomId)}/photos`,
    { data: { image_url: imageUrl } }
  );
  return response.data;
};

export const uploadRestroomGatePhoto = async (restroomId, file) => {
  const formData = new FormData();
  formData.append('file', file);
  const response = await rootApi.post(
    `/restrooms/${encodeURIComponent(restroomId)}/upload-gate-photo`,
    formData,
    {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 20000,
    }
  );
  return response.data;
};

export const deleteRestroomGatePhoto = async (restroomId) => {
  const response = await rootApi.delete(
    `/restrooms/${encodeURIComponent(restroomId)}/gate-photo`
  );
  return response.data;
};

export const submitRestroomFeedback = async (restroomId, payload) => {
  const response = await rootApi.post(
    `/restrooms/${encodeURIComponent(restroomId)}/feedback`,
    payload
  );
  return response.data;
};

export const getRestroomFeedback = async (restroomId) => {
  const response = await rootApi.get(
    `/restrooms/${encodeURIComponent(restroomId)}/feedback`
  );
  return response.data;
};

export const updateRestroomOffer = async (restroomId, payload) => {
  const response = await rootApi.patch(
    `/restrooms/${encodeURIComponent(restroomId)}/offer`,
    payload
  );
  return response.data;
};

export const getRestroomCoupons = async (restroomId) => {
  const response = await rootApi.get(
    `/restrooms/${encodeURIComponent(restroomId)}/coupons`
  );
  return response.data;
};

export const verifyRestroomCoupon = async (restroomId, code) => {
  const response = await rootApi.post(
    `/restrooms/${encodeURIComponent(restroomId)}/coupons/verify`,
    { code }
  );
  return response.data;
};

export const redeemRestroomCoupon = async (restroomId, code) => {
  const response = await rootApi.post(
    `/restrooms/${encodeURIComponent(restroomId)}/coupons/redeem`,
    { code }
  );
  return response.data;
};

export const submitComplaint = async (payload) => {
  const response = await rootApi.post('/api/complaints', payload);
  return response.data;
};

export const getHotelComplaints = async (hotelId, statusFilter = '') => {
  const params = statusFilter ? { status: statusFilter } : {};
  const response = await rootApi.get(
    `/api/complaints/hotel/${encodeURIComponent(hotelId)}`,
    { params }
  );
  return response.data;
};

export const updateComplaintStatus = async (complaintId, payload) => {
  const response = await rootApi.patch(
    `/api/complaints/${encodeURIComponent(complaintId)}/status`,
    payload
  );
  return response.data;
};

export const bookSmartToken = async (payload) => {
  const response = await rootApi.post('/api/tokens/book', payload);
  return response.data;
};

export const arriveToken = async (tokenId) => {
  const response = await rootApi.post(`/api/tokens/${encodeURIComponent(tokenId)}/arrive`);
  return response.data;
};

export const checkInToken = async (tokenId) => {
  const response = await rootApi.post(`/api/tokens/${encodeURIComponent(tokenId)}/check-in`);
  return response.data;
};

export const checkOutToken = async (tokenId) => {
  const response = await rootApi.post(`/api/tokens/${encodeURIComponent(tokenId)}/check-out`);
  return response.data;
};

export const extendTokenSession = async (tokenId) => {
  const response = await rootApi.post(`/api/tokens/${encodeURIComponent(tokenId)}/extend`);
  return response.data;
};

export const getHotelGroupedTokens = async (hotelId) => {
  const response = await rootApi.get(`/api/hotel/${encodeURIComponent(hotelId)}/tokens`);
  return response.data;
};

export const getBookingChat = async (tokenId, restroomId = null) => {
  const params = {};
  if (restroomId) params.restroom_id = restroomId;
  const response = await api.get(`/chat/booking/${encodeURIComponent(tokenId)}`, { params });
  return response.data;
};

export const sendBookingMessage = async (tokenId, payload) => {
  const response = await api.post(`/chat/booking/${encodeURIComponent(tokenId)}/message`, payload);
  return response.data;
};

export const requestBookingAiReply = async (payload) => {
  const response = await api.post('/chat/ai-reply', payload, { timeout: 18000 });
  return response.data;
};

export const getHotelChatThreads = async (restroomId) => {
  const response = await api.get(`/chat/hotel/${encodeURIComponent(restroomId)}/threads`);
  return response.data;
};

export const getHelpConfig = async () => {
  const response = await rootApi.get('/help/config');
  return response.data;
};

export const sendHelpChat = async ({ message, history = [], context = undefined }) => {
  const response = await rootApi.post(
    '/help/chat',
    { message, history, context },
    { timeout: 18000 }
  );
  return response.data;
};