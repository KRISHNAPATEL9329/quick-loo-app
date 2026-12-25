export const DEFAULT_FALLBACK_COORDS = {
  lat: 23.2332,
  lng: 77.4343,
  label: 'MP Nagar, Bhopal (Fallback)',
};

// Haversine formula: calculates distance (km) between two (lat, lng) points
export function calculateDistanceKm(lat1, lon1, lat2, lon2) {
  if (
    typeof lat1 !== 'number' ||
    typeof lon1 !== 'number' ||
    typeof lat2 !== 'number' ||
    typeof lon2 !== 'number' ||
    Number.isNaN(lat1) ||
    Number.isNaN(lon1) ||
    Number.isNaN(lat2) ||
    Number.isNaN(lon2)
  ) {
    return null;
  }

  const toRad = (deg) => (deg * Math.PI) / 180;
  const earthRadiusKm = 6371;

  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((earthRadiusKm * c).toFixed(2));
}

// Formats distance (km) into human-readable string (e.g., "450 m" or "1.8 km")
export function formatDistance(distanceKm) {
  if (typeof distanceKm !== 'number' || Number.isNaN(distanceKm)) {
    return null;
  }

  if (distanceKm < 1) {
    return `${Math.max(50, Math.round(distanceKm * 1000))} m`;
  }

  return `${distanceKm.toFixed(1)} km`;
}

// Estimates integer walk minutes based on ~4.5 km/h walking speed
export function estimateWalkMinutes(distanceKm) {
  if (typeof distanceKm !== 'number' || Number.isNaN(distanceKm)) {
    return 3;
  }
  return Math.max(1, Math.round((distanceKm / 4.5) * 60));
}

export function formatWalkTime(distanceKm) {
  if (typeof distanceKm !== 'number' || Number.isNaN(distanceKm)) {
    return 'Nearby';
  }

  const minutes = estimateWalkMinutes(distanceKm);
  if (minutes === 1) return '1 min away';
  return `${minutes} mins away`;
}

// Safely fetches live browser GPS coordinates with clear error messages
export function getUserLiveLocation() {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Geolocation is not supported by this browser.'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          lat: Number(position.coords.latitude),
          lng: Number(position.coords.longitude),
          accuracy: position.coords.accuracy ? Math.round(position.coords.accuracy) : null,
        });
      },
      (err) => {
        let message = err?.message || 'Unable to fetch live GPS location.';
        if (err?.code === 1) {
          message = 'Location permission denied. Using Bhopal fallback coordinates.';
        } else if (err?.code === 2) {
          message = 'GPS signal unavailable. Using Bhopal fallback coordinates.';
        } else if (err?.code === 3) {
          message = 'GPS lookup timed out. Using Bhopal fallback coordinates.';
        }
        reject(new Error(message));
      },
      {
        enableHighAccuracy: true,
        timeout: 8000,
        maximumAge: 30000,
      }
    );
  });
}
