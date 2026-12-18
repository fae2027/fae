import { useCallback, useEffect, useRef, useState } from 'react';
import NetInfo from '@react-native-community/netinfo';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { call, store } from './api';

const codeFromQr = (raw) => {
  const parts = String(raw || '').trim().split('.');
  return parts.length === 3 && parts[0] === 'AEU1' ? parts[1] : null;
};

async function deviceId() {
  let id = await AsyncStorage.getItem('aeu.device');
  if (!id) {
    id = `m-${Math.random().toString(36).slice(2, 10)}`;
    await AsyncStorage.setItem('aeu.device', id);
  }
  return id;
}

/**
 * Check-in logic with an offline fallback:
 * - Online: every scan is verified by the server (signature, duplicates across all devices).
 * - Offline: the scan is queued with its time and synced later. A cached roster shows the name,
 *   and scans already made on this phone are flagged as duplicates.
 */
export function useCheckin({ server, token, gate, onUnauthorized }) {
  const [online, setOnline] = useState(true);
  const [queue, setQueue] = useState([]);
  const [roster, setRoster] = useState({});
  const [stats, setStats] = useState(null);
  const devRef = useRef(null);
  const syncing = useRef(false);
  const queueRef = useRef([]);
  const localRef = useRef({});

  const api = useCallback((method, path, body, timeout) => call(server, token, method, path, body, timeout), [server, token]);

  const saveQueue = async (q) => { queueRef.current = q; setQueue(q); await store.setJSON('queue', q); };

  const refreshRoster = useCallback(async () => {
    try {
      const r = await api('GET', '/checkin/roster', undefined, 20000);
      const map = Object.fromEntries(r.rows.map((a) => [a.code, a]));
      setRoster(map);
      await store.setJSON('roster', map);
    } catch (e) {
      if (e.status === 401) onUnauthorized();
    }
  }, [api, onUnauthorized]);

  const refreshStats = useCallback(async () => {
    try { setStats(await api('GET', '/stats')); setOnline(true); } catch (e) { if (e.status === 401) onUnauthorized(); }
  }, [api, onUnauthorized]);

  const sync = useCallback(async () => {
    if (syncing.current || queueRef.current.length === 0) return;
    syncing.current = true;
    try {
      let q = [...queueRef.current];
      while (q.length) {
        try {
          await api('POST', '/checkin', q[0]);
          q = q.slice(1);
          await saveQueue(q);
        } catch (e) {
          if (e.status === 401) onUnauthorized();
          if (e.status === 0 || e.status === 401 || e.status >= 500) break;
          q = q.slice(1); // a rejected item (4xx) will never succeed; drop it
          await saveQueue(q);
        }
      }
    } finally {
      syncing.current = false;
    }
  }, [api, onUnauthorized]);

  useEffect(() => {
    (async () => {
      devRef.current = await deviceId();
      const [q, r, l] = await Promise.all([store.getJSON('queue', []), store.getJSON('roster', {}), store.getJSON('local', {})]);
      queueRef.current = q; setQueue(q); setRoster(r); localRef.current = l;
      refreshRoster();
      refreshStats();
    })();
    const unsub = NetInfo.addEventListener((s) => {
      const up = Boolean(s.isConnected) && s.isInternetReachable !== false;
      setOnline(up);
      if (up) sync();
    });
    const timer = setInterval(() => { sync(); refreshStats(); }, 15000);
    const rosterTimer = setInterval(refreshRoster, 5 * 60000);
    return () => { unsub(); clearInterval(timer); clearInterval(rosterTimer); };
  }, [refreshRoster, refreshStats, sync]);

  const remember = async (code) => {
    if (!code) return;
    localRef.current = { ...localRef.current, [code]: new Date().toISOString() };
    await store.setJSON('local', localRef.current);
  };

  const scan = useCallback(async (raw) => {
    const code = codeFromQr(raw);
    const body = { qr: raw, gate: gate || null, device_id: devRef.current };
    try {
      const r = await api('POST', '/checkin', body);
      setOnline(true);
      if (r.status === 'ok') remember(code);
      refreshStats();
      return r;
    } catch (e) {
      if (e.status === 401) { onUnauthorized(); throw e; }
      if (e.status !== 0) throw e;
      setOnline(false);
      if (!code) return { status: 'invalid' };
      const cached = roster[code];
      const prev = localRef.current[code];
      if (!prev) {
        await saveQueue([...queueRef.current, { ...body, scanned_at: new Date().toISOString() }]);
        await remember(code);
      }
      return {
        status: prev || cached?.checked_in ? 'duplicate' : cached ? 'offline' : 'offline_unknown',
        offline: true,
        attendee: cached || { code },
        previous: prev ? { at: prev } : null,
      };
    }
  }, [api, gate, roster, onUnauthorized, refreshStats]);

  const search = useCallback(async (q) => (await api('GET', `/attendees?q=${encodeURIComponent(q)}&limit=20`)).rows, [api]);
  const manual = useCallback(async (id) => {
    const r = await api('POST', '/checkin/manual', { attendee_id: id, gate: gate || null, device_id: devRef.current });
    refreshStats();
    return r;
  }, [api, gate, refreshStats]);

  return { online, queue, stats, scan, search, manual, sync };
}
