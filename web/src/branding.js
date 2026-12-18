import { useEffect, useState } from 'react';
import { api } from './api.js';

/** Logo and event names from the server, refreshed when an admin uploads a new logo. */
export function useBranding() {
  const [b, setB] = useState(null);
  useEffect(() => {
    const load = () => api.get('/branding').then(setB).catch(() => {});
    load();
    window.addEventListener('fae:branding', load);
    return () => window.removeEventListener('fae:branding', load);
  }, []);
  return b;
}
