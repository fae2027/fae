import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';

const K = { server: 'aeu.server', token: 'aeu.token', user: 'aeu.user', queue: 'aeu.queue', roster: 'aeu.roster', gate: 'aeu.gate', lang: 'aeu.lang', local: 'aeu.localScans' };

export const store = {
  async load() {
    const [server, token, user, gate, lang] = await Promise.all([
      AsyncStorage.getItem(K.server), SecureStore.getItemAsync(K.token), AsyncStorage.getItem(K.user), AsyncStorage.getItem(K.gate), AsyncStorage.getItem(K.lang),
    ]);
    return { server, token, user: user ? JSON.parse(user) : null, gate: gate || '', lang: lang || 'ar' };
  },
  async saveSession(server, token, user) {
    await AsyncStorage.setItem(K.server, server);
    await SecureStore.setItemAsync(K.token, token);
    await AsyncStorage.setItem(K.user, JSON.stringify(user));
  },
  async clearSession() {
    await SecureStore.deleteItemAsync(K.token);
    await AsyncStorage.removeItem(K.user);
  },
  setGate: (g) => AsyncStorage.setItem(K.gate, g),
  setLang: (l) => AsyncStorage.setItem(K.lang, l),
  async getJSON(key, fallback) { try { const v = await AsyncStorage.getItem(K[key]); return v ? JSON.parse(v) : fallback; } catch { return fallback; } },
  setJSON: (key, v) => AsyncStorage.setItem(K[key], JSON.stringify(v)),
};

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function normalizeServer(url) {
  let u = String(url || '').trim().replace(/\/+$/, '');
  if (u && !/^https?:\/\//i.test(u)) u = `https://${u}`;
  return u;
}

export async function call(server, token, method, path, body, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(`${server}/api${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch {
    throw new ApiError(0, 'offline');
  } finally {
    clearTimeout(timer);
  }
  let data = {};
  try { data = await res.json(); } catch { /* empty */ }
  if (!res.ok) throw new ApiError(res.status, data.error || `HTTP ${res.status}`);
  return data;
}
