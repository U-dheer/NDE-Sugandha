// Geolocation helpers for shop visit check-in / check-out.

// Default geofence radius (metres) used when a shop has none configured.
export const DEFAULT_GEOFENCE_RADIUS = 50;

// Resolve the device's current position once. Rejects if unsupported or denied.
export function getCurrentPosition(options = {}) {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Geolocation is not supported on this device.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        }),
      (err) => reject(new Error(err.message || 'Unable to retrieve location.')),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0, ...options }
    );
  });
}

// Continuously watch the device position. Returns an unsubscribe function.
export function watchPosition(onUpdate, onError, options = {}) {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    onError?.(new Error('Geolocation is not supported on this device.'));
    return () => {};
  }
  const id = navigator.geolocation.watchPosition(
    (pos) =>
      onUpdate({
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
      }),
    (err) => onError?.(new Error(err.message || 'Unable to retrieve location.')),
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 0, ...options }
  );
  return () => navigator.geolocation.clearWatch(id);
}

// Great-circle distance (metres) between two {lat,lng} points.
export function haversineMeters(a, b) {
  if (!a || !b || a.lat == null || a.lng == null || b.lat == null || b.lng == null) return null;
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.sin(dLng / 2) ** 2 * Math.cos(lat1) * Math.cos(lat2);
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

// Is the user's position inside the shop geofence?
export function isWithinGeofence(shopLoc, userLoc, radius = DEFAULT_GEOFENCE_RADIUS) {
  const d = haversineMeters(shopLoc, userLoc);
  if (d == null) return false;
  return d <= radius;
}

// OpenStreetMap (not Google) — opens the point in a zoomable map.
export function mapsLink(lat, lng, zoom = 16) {
  if (lat == null || lng == null) return null;
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=${zoom}/${lat}/${lng}`;
}
