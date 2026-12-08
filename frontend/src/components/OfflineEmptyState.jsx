import { OFFLINE_MSG } from '../offline/offlineErrors';

export default function OfflineEmptyState({ message = OFFLINE_MSG }) {
  return (
    <div style={{ textAlign: 'center', padding: '40px 20px', color: 'var(--text-3)' }}>
      <div style={{ fontSize: 32, marginBottom: 10 }}>📡</div>
      <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--text-2)', marginBottom: 6 }}>
        Offline
      </div>
      <div style={{ fontSize: 12, lineHeight: 1.5, maxWidth: 280, margin: '0 auto' }}>
        {message}
      </div>
    </div>
  );
}
