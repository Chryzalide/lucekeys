import { useAppStore } from '../store/useAppStore.js';

/**
 * Région aria-live centralisée pour annoncer les changements importants aux lecteurs d'écran.
 */
export function LiveAnnouncer() {
  const announcement = useAppStore((s) => s.announcement);
  return (
    <div aria-live="polite" aria-atomic="true" className="visually-hidden">
      {announcement}
    </div>
  );
}
