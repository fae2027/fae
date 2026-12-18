import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, FlatList, Image, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import Constants from 'expo-constants';
import { call, normalizeServer, store } from './src/api';
import { makeT } from './src/i18n';
import { useCheckin } from './src/useCheckin';

const C = { navy: '#0b3a63', gold: '#c8a24a', ok: '#15803d', warn: '#d97706', err: '#b91c1c', grey: '#6b7280', bg: '#f4f6f9' };

export default function App() {
  const [boot, setBoot] = useState(null);
  useEffect(() => { store.load().then(setBoot); }, []);
  if (!boot) return <View style={[s.fill, s.center, { backgroundColor: C.navy }]}><ActivityIndicator color="#fff" /></View>;
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <Root boot={boot} />
    </SafeAreaProvider>
  );
}

function Root({ boot }) {
  const [session, setSession] = useState(boot.token ? { server: boot.server, token: boot.token, user: boot.user } : null);
  const [lang, setLang] = useState(boot.lang);
  const t = makeT(lang);
  const toggleLang = () => { const l = lang === 'ar' ? 'en' : 'ar'; setLang(l); store.setLang(l); };
  const logout = useCallback(async () => { await store.clearSession(); setSession(null); }, []);

  if (!session) return <Login t={t} lang={lang} toggleLang={toggleLang} defaultServer={boot.server} onLogin={setSession} />;
  return <Scanner t={t} lang={lang} toggleLang={toggleLang} session={session} initialGate={boot.gate} onLogout={logout} />;
}

// Loads the organisation logo from the server so it shows without rebuilding the app.
function useLogo(server) {
  const [logo, setLogo] = useState(null);
  useEffect(() => {
    const url = normalizeServer(server);
    if (!url || url.length < 12) { setLogo(null); return undefined; }
    const id = setTimeout(() => call(url, null, 'GET', '/branding', undefined, 6000).then((b) => setLogo(b.logo || null)).catch(() => setLogo(null)), 500);
    return () => clearTimeout(id);
  }, [server]);
  return logo;
}

function Login({ t, lang, toggleLang, defaultServer, onLogin }) {
  const [server, setServer] = useState(defaultServer || Constants.expoConfig?.extra?.defaultServerUrl || '');
  const logo = useLogo(server);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    setBusy(true);
    setError('');
    const url = normalizeServer(server);
    try {
      const r = await call(url, null, 'POST', '/auth/login', { email: email.trim(), password }, 15000);
      await store.saveSession(url, r.token, r.user);
      onLogin({ server: url, token: r.token, user: r.user });
    } catch (e) {
      setError(e.status === 0 ? t('Cannot reach the server') : e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={[s.fill, { backgroundColor: C.navy }]}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[s.fill, s.center, { padding: 20 }]}>
        <View style={s.loginCard}>
          {logo && <Image source={{ uri: logo }} style={s.loginLogo} resizeMode="contain" />}
          <View style={s.rowBetween}>
            <View>
              <Text style={s.h1}>{t('Arab Engineers Union')}</Text>
              <Text style={{ color: C.grey }}>{t('Conference check-in')}</Text>
            </View>
            <Pressable onPress={toggleLang} style={s.chip}><Text>{lang === 'ar' ? 'EN' : 'ع'}</Text></Pressable>
          </View>
          {!!error && <Text style={s.error}>{error}</Text>}
          <Text style={s.label}>{t('Server address')}</Text>
          <TextInput style={s.input} value={server} onChangeText={setServer} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="https://checkin.example.org" />
          <Text style={s.label}>{t('Email')}</Text>
          <TextInput style={s.input} value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" textContentType="username" />
          <Text style={s.label}>{t('Password')}</Text>
          <TextInput style={s.input} value={password} onChangeText={setPassword} secureTextEntry textContentType="password" onSubmitEditing={submit} />
          <Pressable style={[s.btn, { backgroundColor: C.navy, marginTop: 16 }, busy && { opacity: 0.6 }]} onPress={submit} disabled={busy || !server || !email || !password}>
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.btnText}>{t('Sign in')}</Text>}
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Scanner({ t, lang, toggleLang, session, initialGate, onLogout }) {
  const [permission, requestPermission] = useCameraPermissions();
  const [gate, setGate] = useState(initialGate);
  const [result, setResult] = useState(null);
  const [torch, setTorch] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const logo = useLogo(session.server);
  const busy = useRef(false);
  const last = useRef({ data: '', at: 0 });
  const hideTimer = useRef(null);
  const { online, queue, stats, scan, search, manual } = useCheckin({ server: session.server, token: session.token, gate, onUnauthorized: onLogout });

  useEffect(() => { store.setGate(gate); }, [gate]);

  const show = (r) => {
    setResult(r);
    const good = r.status === 'ok' || r.status === 'offline';
    Haptics.notificationAsync(good ? Haptics.NotificationFeedbackType.Success : r.status === 'duplicate' ? Haptics.NotificationFeedbackType.Warning : Haptics.NotificationFeedbackType.Error).catch(() => {});
    clearTimeout(hideTimer.current);
    // Successful scans clear quickly so the queue keeps moving; problems stay until tapped.
    if (good) hideTimer.current = setTimeout(() => setResult(null), 2500);
  };

  const onScanned = async ({ data }) => {
    const now = Date.now();
    if (busy.current || result) return;
    if (data === last.current.data && now - last.current.at < 5000) return;
    busy.current = true;
    last.current = { data, at: now };
    try {
      show(await scan(data));
    } catch (e) {
      show({ status: 'error', message: e.message });
    } finally {
      busy.current = false;
    }
  };

  const name = (a) => (lang === 'ar' && a?.full_name_ar ? a.full_name_ar : a?.full_name);
  const countryLabel = (a) => (lang === 'ar' ? a?.country_ar || a?.country : a?.country);

  if (!permission) return <View style={[s.fill, s.center]}><ActivityIndicator /></View>;

  return (
    <View style={[s.fill, { backgroundColor: '#000' }]}>
      {permission.granted ? (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          enableTorch={torch}
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={result ? undefined : onScanned}
        />
      ) : (
        <View style={[s.fill, s.center, { padding: 24 }]}>
          <Text style={{ color: '#fff', textAlign: 'center', marginBottom: 16, fontSize: 16 }}>{t('Camera permission is needed to scan QR codes')}</Text>
          <Pressable style={[s.btn, { backgroundColor: C.gold }]} onPress={requestPermission}><Text style={[s.btnText, { color: C.navy }]}>{t('Allow camera')}</Text></Pressable>
        </View>
      )}

      <SafeAreaView edges={['top']} style={s.topBar}>
        <View style={s.rowBetween}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {logo && <Image source={{ uri: logo }} style={s.topLogo} resizeMode="contain" />}
            <View style={[s.dot, { backgroundColor: online ? '#22c55e' : C.err }]} />
            <Text style={s.topText}>{online ? t('Online') : t('Offline')}</Text>
            {queue.length > 0 && <Text style={[s.topText, { color: C.gold }]}> · {queue.length} {t('waiting to sync')}</Text>}
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable onPress={toggleLang} style={s.topBtn}><Text style={s.topText}>{lang === 'ar' ? 'EN' : 'ع'}</Text></Pressable>
            <Pressable onPress={onLogout} style={s.topBtn}><Text style={s.topText}>{t('Sign out')}</Text></Pressable>
          </View>
        </View>
        {stats && <Text style={[s.topText, { marginTop: 4, fontSize: 18, fontWeight: '700' }]}>{t('Checked in today')}: {stats.checked_in} / {stats.total}</Text>}
        <TextInput style={s.gateInput} value={gate} onChangeText={setGate} placeholder={t('Gate / desk')} placeholderTextColor="#cbd5e1" />
      </SafeAreaView>

      {permission.granted && !result && <View pointerEvents="none" style={s.frameWrap}><View style={s.frame} /></View>}

      <SafeAreaView edges={['bottom']} style={s.bottomBar}>
        <Pressable style={[s.btn, { backgroundColor: C.gold, flex: 1 }]} onPress={() => setSearchOpen(true)}><Text style={[s.btnText, { color: C.navy }]}>{t('Search by name')}</Text></Pressable>
        <Pressable style={[s.btn, { backgroundColor: torch ? '#fff' : 'rgba(255,255,255,.2)', paddingHorizontal: 18 }]} onPress={() => setTorch(!torch)}><Text style={{ color: torch ? C.navy : '#fff', fontWeight: '600' }}>{t('Torch')}</Text></Pressable>
      </SafeAreaView>

      {result && (
        <Pressable style={[s.result, { backgroundColor: resultColor(result.status) }]} onPress={() => setResult(null)}>
          <Text style={s.resultTitle}>{resultTitle(result.status, t)}</Text>
          {result.attendee?.full_name && <Text style={s.resultName}>{name(result.attendee)}</Text>}
          {result.attendee && (
            <Text style={s.resultSub}>
              {[countryLabel(result.attendee), result.attendee.category, result.attendee.code].filter(Boolean).join(' · ')}
            </Text>
          )}
          {!!result.attendee?.organization && <Text style={s.resultSub}>{result.attendee.organization}</Text>}
          {result.previous?.at && (
            <Text style={s.resultSub}>{t('Previously')}: {new Date(result.previous.at).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-GB')}{result.previous.by ? ` · ${result.previous.by}` : ''}{result.previous.gate ? ` · ${result.previous.gate}` : ''}</Text>
          )}
          {result.offline && result.status !== 'duplicate' && <Text style={s.resultSub}>{t('Will sync when the connection returns')}</Text>}
          {!!result.message && <Text style={s.resultSub}>{result.message}</Text>}
          <Text style={[s.resultSub, { marginTop: 18, opacity: 0.8 }]}>{t('Tap to scan next')}</Text>
        </Pressable>
      )}

      <SearchModal
        visible={searchOpen}
        onClose={() => setSearchOpen(false)}
        t={t}
        name={name}
        search={search}
        onCheckIn={async (a) => {
          try {
            const r = await manual(a.id);
            setSearchOpen(false);
            show(r);
          } catch (e) {
            show({ status: 'error', message: e.status === 0 ? t('Cannot reach the server') : e.message });
            setSearchOpen(false);
          }
        }}
      />
    </View>
  );
}

function SearchModal({ visible, onClose, t, name, search, onCheckIn }) {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!visible) { setQ(''); setRows([]); setError(''); }
  }, [visible]);

  useEffect(() => {
    if (q.trim().length < 2) { setRows([]); return undefined; }
    const id = setTimeout(async () => {
      setLoading(true);
      try { setRows(await search(q.trim())); setError(''); } catch (e) { setError(e.status === 0 ? t('Cannot reach the server') : e.message); } finally { setLoading(false); }
    }, 300);
    return () => clearTimeout(id);
  }, [q, search, t]);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaProvider>
        <SafeAreaView style={[s.fill, { backgroundColor: C.bg }]}>
          <View style={[s.rowBetween, { padding: 16 }]}>
            <Text style={s.h1}>{t('Search by name')}</Text>
            <Pressable onPress={onClose} style={s.chip}><Text>{t('Close')}</Text></Pressable>
          </View>
          <TextInput style={[s.input, { marginHorizontal: 16 }]} value={q} onChangeText={setQ} placeholder={t('Search name, code, phone…')} autoFocus autoCorrect={false} />
          {loading && <ActivityIndicator style={{ marginTop: 12 }} />}
          {!!error && <Text style={[s.error, { margin: 16 }]}>{error}</Text>}
          <FlatList
            data={rows}
            keyExtractor={(a) => a.id}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: 16, gap: 8 }}
            renderItem={({ item: a }) => (
              <View style={s.listItem}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 16, fontWeight: '600' }}>{name(a)}</Text>
                  <Text style={{ color: C.grey }}>{[a.country, a.organization, a.code].filter(Boolean).join(' · ')}</Text>
                </View>
                {a.checked_in_at
                  ? <Text style={{ color: C.ok, fontWeight: '700' }}>✓ {t('Checked in')}</Text>
                  : <Pressable style={[s.btn, { backgroundColor: C.navy, paddingVertical: 10 }]} onPress={() => onCheckIn(a)}><Text style={s.btnText}>{t('Check in')}</Text></Pressable>}
              </View>
            )}
          />
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}

const resultColor = (st) => ({ ok: C.ok, offline: C.ok, duplicate: C.warn, offline_unknown: C.warn }[st] || C.err);
const resultTitle = (st, t) => ({
  ok: `✓ ${t('Welcome')}`,
  offline: `✓ ${t('Saved offline')}`,
  offline_unknown: t('Saved offline'),
  duplicate: `⚠ ${t('Already checked in')}`,
  invalid: `✗ ${t('Invalid QR code')}`,
  not_found: `✗ ${t('Not on the attendee list')}`,
}[st] || '✗');

const s = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  h1: { fontSize: 20, fontWeight: '700', color: C.navy },
  loginLogo: { height: 90, width: '100%', marginBottom: 12 },
  topLogo: { height: 34, width: 34, backgroundColor: '#fff', borderRadius: 6 },
  loginCard: { backgroundColor: '#fff', borderRadius: 16, padding: 20, width: '100%', maxWidth: 420 },
  label: { marginTop: 12, marginBottom: 4, color: '#374151', fontWeight: '500' },
  input: { borderWidth: 1, borderColor: '#cdd5df', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, backgroundColor: '#fff' },
  error: { color: C.err, backgroundColor: '#fee2e2', padding: 10, borderRadius: 8, marginTop: 12 },
  btn: { borderRadius: 10, paddingVertical: 14, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  chip: { borderWidth: 1, borderColor: '#cdd5df', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: '#fff' },
  topBar: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: 'rgba(11,58,99,.88)', paddingHorizontal: 16, paddingBottom: 12 },
  topText: { color: '#fff' },
  topBtn: { borderWidth: 1, borderColor: 'rgba(255,255,255,.35)', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5 },
  gateInput: { marginTop: 8, borderRadius: 8, backgroundColor: 'rgba(255,255,255,.12)', color: '#fff', paddingHorizontal: 10, paddingVertical: 6 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  frameWrap: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  frame: { width: 250, height: 250, borderWidth: 4, borderColor: C.gold, borderRadius: 20 },
  bottomBar: { position: 'absolute', bottom: 0, left: 0, right: 0, flexDirection: 'row', gap: 10, padding: 16, backgroundColor: 'rgba(0,0,0,.45)' },
  result: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', padding: 28 },
  resultTitle: { color: '#fff', fontSize: 30, fontWeight: '800', textAlign: 'center' },
  resultName: { color: '#fff', fontSize: 26, fontWeight: '700', marginTop: 16, textAlign: 'center' },
  resultSub: { color: '#fff', fontSize: 16, marginTop: 8, textAlign: 'center' },
  listItem: { backgroundColor: '#fff', borderRadius: 12, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
});
