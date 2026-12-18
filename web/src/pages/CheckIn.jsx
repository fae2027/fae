import { useCallback, useEffect, useRef, useState } from 'react';
import QrScanner from 'qr-scanner';
import { api, qs } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { StatusBadge, useToast } from '../components/ui.jsx';
import { ScanRow } from './Dashboard.jsx';

// Browser-based scanner: a backup for the mobile app that works on any phone or laptop with a camera.
export default function CheckIn() {
  const { t, lang } = useI18n();
  const toast = useToast();
  const videoRef = useRef(null);
  const scannerRef = useRef(null);
  const lastRef = useRef({ text: '', at: 0 });
  const handleRef = useRef(() => {});
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState(null);
  const [gate, setGate] = useState(() => localStorage.getItem('fae_gate') || '');
  const [mode, setMode] = useState(() => (localStorage.getItem('fae_mode') === 'out' ? 'out' : 'in'));
  const [q, setQ] = useState('');
  const [matches, setMatches] = useState([]);
  const [recent, setRecent] = useState([]);

  useEffect(() => localStorage.setItem('fae_gate', gate), [gate]);
  useEffect(() => { localStorage.setItem('fae_mode', mode); lastRef.current = { text: '', at: 0 }; setResult(null); }, [mode]);
  const loadRecent = useCallback(() => api.get('/checkin/recent?limit=10&mine=1').then((r) => setRecent(r.rows)).catch(() => {}), []);
  useEffect(() => { loadRecent(); }, [loadRecent]);

  const beep = (ok) => {
    try {
      const ctx = new AudioContext();
      const o = ctx.createOscillator();
      o.frequency.value = ok ? 880 : 220;
      o.connect(ctx.destination);
      o.start();
      o.stop(ctx.currentTime + (ok ? 0.12 : 0.35));
    } catch { /* audio not available */ }
    if (navigator.vibrate) navigator.vibrate(ok ? 80 : [100, 60, 100]);
  };

  const handle = useCallback(async (text) => {
    const now = Date.now();
    if (text === lastRef.current.text && now - lastRef.current.at < 10000) return; // ignore the same pass held in front of the camera
    lastRef.current = { text, at: now };
    try {
      const r = await api.post('/checkin', { qr: text, gate: gate || null, device_id: 'web', direction: mode });
      setResult(r);
      beep(r.status === 'ok');
      loadRecent();
    } catch (e) {
      toast(e.message, 'err');
    }
  }, [gate, mode, loadRecent, toast]);

  const start = async () => {
    try {
      if (!scannerRef.current) {
        scannerRef.current = new QrScanner(videoRef.current, (r) => handleRef.current(r.data), {
          highlightCodeOutline: true,
          preferredCamera: 'environment',
          maxScansPerSecond: 8,
          // Scan the whole frame (not only the centre) so passes held close to the camera are still read.
          calculateScanRegion: (v) => {
            const scale = Math.min(1, 800 / Math.max(v.videoWidth, v.videoHeight));
            return { x: 0, y: 0, width: v.videoWidth, height: v.videoHeight, downScaledWidth: Math.round(v.videoWidth * scale), downScaledHeight: Math.round(v.videoHeight * scale) };
          },
        });
      }
      await scannerRef.current.start();
      setRunning(true);
    } catch (e) {
      toast(`Camera: ${e?.message || e}`, 'err');
    }
  };
  const stop = () => { scannerRef.current?.stop(); setRunning(false); };
  useEffect(() => () => { scannerRef.current?.destroy(); scannerRef.current = null; }, []);
  useEffect(() => { handleRef.current = handle; }, [handle]);

  useEffect(() => {
    if (q.trim().length < 2) { setMatches([]); return undefined; }
    const id = setTimeout(() => api.get(`/attendees${qs({ q, limit: 8 })}`).then((r) => setMatches(r.rows)).catch(() => {}), 250);
    return () => clearTimeout(id);
  }, [q]);

  const manual = async (a) => {
    try {
      const r = await api.post('/checkin/manual', { attendee_id: a.id, gate: gate || null, device_id: 'web', direction: mode });
      setMatches((ms) => ms.map((m) => (m.id === a.id && r.attendee ? { ...m, ...r.attendee } : m)));
      setResult(r);
      beep(r.status === 'ok');
      setQ('');
      loadRecent();
    } catch (e) { toast(e.message, 'err'); }
  };

  const name = (a) => (lang === 'ar' && a.full_name_ar ? a.full_name_ar : a.full_name);
  const out = result?.direction === 'out';
  const titles = {
    ok: out ? t('Goodbye') : result?.reentry ? t('Welcome back') : t('Welcome'),
    duplicate: out ? t('Already checked out') : t('Already checked in'),
    invalid: t('Invalid QR code'),
    not_found: t('Invalid QR code'),
    not_checked_in: t('Not checked in yet'),
  };
  const inside = (a) => a.checked_in_at && !(a.checked_out_at && new Date(a.checked_out_at) >= new Date(a.last_in_at || a.checked_in_at));

  return (
    <div>
      <div className="page-head"><h1>{mode === 'out' ? t('Check-out') : t('Check-in')}</h1>
        <div className="row" role="group" aria-label={t('Mode')}>
          <button className={mode === 'in' ? 'primary' : ''} onClick={() => setMode('in')}>{t('Check-in')}</button>
          <button className={mode === 'out' ? 'primary' : ''} onClick={() => setMode('out')}>{t('Check-out')}</button>
        </div>
        <div className="spacer" />
        <input placeholder={t('Gate / desk name')} value={gate} onChange={(e) => setGate(e.target.value)} style={{ width: 200 }} />
      </div>
      <div className="grid grid-2">
        <div className="card">
          <h2>{t('Scan QR codes')}</h2>
          <div className="scanner-box" style={{ marginBottom: 12, display: running ? 'block' : 'none' }}><video ref={videoRef} muted playsInline /></div>
          <div className="row">
            {!running ? <button className="primary" onClick={start}>{t('Start camera')}</button> : <button onClick={stop}>{t('Stop camera')}</button>}
          </div>
        </div>
        <div className="grid" style={{ alignContent: 'start' }}>
          {result && (
            <div className={`scan-result ${result.status}${out ? ' out' : ''}`}>
              <div className="big">{titles[result.status]}</div>
              {result.attendee && <div style={{ fontSize: 20, marginTop: 6 }}>{name(result.attendee)}</div>}
              {result.attendee && <div>{lang === 'ar' ? result.attendee.country_ar : result.attendee.country} · {result.attendee.category} · <span className="mono">{result.attendee.code}</span></div>}
              {result.attendee?.organization && <div className="small">{result.attendee.organization}</div>}
              {result.previous && <div className="small" style={{ marginTop: 6 }}>{new Date(result.previous.at).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-GB')} {result.previous.by ? `· ${result.previous.by}` : ''} {result.previous.gate ? `· ${result.previous.gate}` : ''}</div>}
              {result.message && <div className="small" style={{ marginTop: 6 }}>{result.message}</div>}
            </div>
          )}
          <div className="card">
            <h2>{mode === 'out' ? t('Manual check-out') : t('Manual check-in')}</h2>
            <input style={{ width: '100%' }} placeholder={t('Search name, email, code, phone…')} value={q} onChange={(e) => setQ(e.target.value)} />
            {matches.length > 0 && (
              <div className="table-wrap" style={{ marginTop: 8 }}><table><tbody>
                {matches.map((a) => (
                  <tr key={a.id}>
                    <td>{name(a)}<div className="muted small">{a.country} · {a.organization} · <span className="mono">{a.code}</span></div></td>
                    <td style={{ textAlign: 'end' }}>
                      {mode === 'out'
                        ? (inside(a) ? <button className="primary sm" onClick={() => manual(a)}>{t('Check out now')}</button> : <StatusBadge a={a} />)
                        : (inside(a) ? <span className="badge ok">{t('Checked in')}</span> : <button className="primary sm" onClick={() => manual(a)}>{t('Check in now')}</button>)}
                    </td>
                  </tr>
                ))}
              </tbody></table></div>
            )}
          </div>
          <div className="card">
            <h2>{t('Recent scans')}</h2>
            <div className="table-wrap"><table><tbody>{recent.map((r) => <ScanRow key={r.id} r={r} />)}</tbody></table></div>
          </div>
        </div>
      </div>
    </div>
  );
}
