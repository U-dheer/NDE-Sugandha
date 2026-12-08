import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

// Interactive OpenStreetMap view of a shop visit:
//  - shop marker + geofence circle (radius in metres)
//  - the rep's live position (updated via the `repPos` prop)
export default function ShopGeofenceMap({ shopLat, shopLng, radius = 50, repPos, arrived, height = 240 }) {
  const elRef = useRef(null);
  const mapRef = useRef(null);
  const repMarkerRef = useRef(null);
  const hasShop = shopLat != null && shopLng != null;

  // Create the map once.
  useEffect(() => {
    if (!elRef.current || mapRef.current) return undefined;
    const center = hasShop
      ? [shopLat, shopLng]
      : repPos
        ? [repPos.lat, repPos.lng]
        : [7.8731, 80.7718]; // centre of Sri Lanka fallback
    const map = L.map(elRef.current, { zoomControl: true, attributionControl: true }).setView(center, hasShop ? 16 : 12);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);

    if (hasShop) {
      L.marker([shopLat, shopLng]).addTo(map).bindPopup('Shop location');
      L.circle([shopLat, shopLng], {
        radius,
        color: '#1e4d8c',
        weight: 2,
        fillColor: '#1e4d8c',
        fillOpacity: 0.12,
      }).addTo(map).bindPopup(`Geofence · ${radius} m`);
    }

    mapRef.current = map;
    const t = setTimeout(() => map.invalidateSize(), 250);
    return () => {
      clearTimeout(t);
      map.remove();
      mapRef.current = null;
      repMarkerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the rep marker in sync with live position.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !repPos) return;
    const ll = [repPos.lat, repPos.lng];
    const color = arrived ? '#16a34a' : '#dc2626';
    if (!repMarkerRef.current) {
      repMarkerRef.current = L.circleMarker(ll, {
        radius: 8,
        color,
        weight: 2,
        fillColor: color,
        fillOpacity: 1,
      }).addTo(map).bindPopup('Your live location');
    } else {
      repMarkerRef.current.setLatLng(ll);
      repMarkerRef.current.setStyle({ color, fillColor: color });
    }
  }, [repPos, arrived]);

  return (
    <div
      ref={elRef}
      style={{ height, width: '100%', borderRadius: 12, overflow: 'hidden', border: '1px solid #e2e8f0' }}
    />
  );
}
