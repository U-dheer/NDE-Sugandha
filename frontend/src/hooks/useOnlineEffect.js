import { useEffect } from 'react';
import { useOffline } from '../context/OfflineContext';

/** Run an effect only while the app considers itself online (avoids mount-time API races). */
export function useOnlineEffect(callback, deps = []) {
  const { isOnline } = useOffline();

  useEffect(() => {
    if (!isOnline) return undefined;
    return callback();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOnline, ...deps]);
}
