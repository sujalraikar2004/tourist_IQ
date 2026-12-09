import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, Vibration } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { API_BASE_URL, WS_URL, getState, postSafetyCheck, triggerSos } from '@/lib/api';
import type { SimulationState, TouristProfile } from '@/types';

const C = { navy: '#101B2D', ink: '#1D2939', muted: '#667085', border: '#DCE3EC', canvas: '#F4F7FB', white: '#FFFFFF', green: '#15803D', amber: '#C45700', red: '#C95052' };
const QUICK_NOTES = ['Trail markers unclear near ridge junction', 'Need checkpoint timing & sunset advisory', 'Resting near Met Indavali path; all okay'];

function normalizeState(payload: SimulationState): SimulationState { return { ...payload, tourists: payload.tourists || [], incidents: payload.incidents || [], geofences: payload.geofences || [] }; }

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const [state, setState] = useState<SimulationState | null>(null);
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [note, setNote] = useState('Unsure of route markers near Vasota Fort. Requesting trail guidance.');
  const [message, setMessage] = useState<string | null>(null);
  const [dangerZone, setDangerZone] = useState<string | null>(null);
  const [emergencySeconds, setEmergencySeconds] = useState<number | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const lastDangerRef = useRef<string | null>(null);
  const alarmActiveRef = useRef(false);
  const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const automaticRescueRef = useRef(false);

  const loadState = useCallback(async () => {
    try { setState(normalizeState(await getState())); }
    catch { setMessage('Unable to reach the safety engine. Check the API host and try again.'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => {
    loadState(); let reconnect: ReturnType<typeof setTimeout> | undefined; let disposed = false;
    const connect = () => {
      if (disposed) return;
      try {
        const socket = new WebSocket(WS_URL); socketRef.current = socket;
        socket.onopen = () => setConnected(true);
        socket.onmessage = (event) => { try { const payload = JSON.parse(event.data); if (payload.tourists) setState(normalizeState(payload)); } catch { /* ignore malformed stream messages */ } };
        socket.onclose = () => { setConnected(false); if (!disposed) reconnect = setTimeout(connect, 2500); };
        socket.onerror = () => socket.close();
      } catch { setConnected(false); reconnect = setTimeout(connect, 3000); }
    };
    connect(); return () => { disposed = true; if (reconnect) clearTimeout(reconnect); socketRef.current?.close(); };
  }, [loadState]);

  const tourist: TouristProfile | null = useMemo(() => state?.tourists?.[0] || null, [state]);
  const touristId = tourist?.tourist_id;
  const activeGuidance = !!tourist && state?.incidents?.some((i) => i.tourist_id === tourist.tourist_id && i.type === 'ASSISTANCE_REQUEST' && !['RESOLVED', 'FALSE_ALARM'].includes(i.status));
  const dangerName = useMemo(() => {
    if (!tourist) return null;
    const active = tourist.current_geofences || [];
    return state?.geofences?.find((zone) => zone.category === 'danger' && active.includes(zone.name))?.name || null;
  }, [state, tourist]);

  const runAction = async (action: () => Promise<unknown>, success: string) => { setActionLoading(true); setMessage(null); try { await action(); setMessage(success); await loadState(); } catch { setMessage(`Could not complete the request. Ensure the backend is running at ${API_BASE_URL}.`); } finally { setActionLoading(false); } };
  const stopEmergencyAlarm = useCallback(async () => {
    alarmActiveRef.current = false;
    Vibration.cancel();
    if (countdownRef.current) clearInterval(countdownRef.current);
    countdownRef.current = null;
    setEmergencySeconds(null);
  }, []);
  const automaticRescue = useCallback(async () => {
    if (!touristId || automaticRescueRef.current) return;
    automaticRescueRef.current = true;
    setDangerZone(null);
    await stopEmergencyAlarm();
    await runAction(() => triggerSos(touristId), 'No response received. Rescue operation started and control room alerted.');
  }, [stopEmergencyAlarm, touristId]);

  useEffect(() => {
    if (dangerName && dangerName !== lastDangerRef.current) setDangerZone(dangerName);
    if (!dangerName) lastDangerRef.current = null;
  }, [dangerName]);

  useEffect(() => {
    if (!dangerZone || !tourist) return;
    automaticRescueRef.current = false;
    alarmActiveRef.current = true;
    setEmergencySeconds(10);
    Vibration.vibrate([0, 900, 300, 900], true);
    countdownRef.current = setInterval(() => {
      setEmergencySeconds((seconds) => {
        if (seconds === null) return seconds;
        if (seconds <= 1) { void automaticRescue(); return 0; }
        return seconds - 1;
      });
    }, 1000);
    return () => { if (countdownRef.current) clearInterval(countdownRef.current); countdownRef.current = null; };
  }, [dangerZone, automaticRescue, touristId]);

  useEffect(() => () => { void stopEmergencyAlarm(); }, [stopEmergencyAlarm]);

  const safe = () => { lastDangerRef.current = dangerName; setDangerZone(null); void stopEmergencyAlarm(); return tourist && runAction(() => postSafetyCheck(tourist.tourist_id, true, 'I am safe and on the marked trail.'), 'Confirmed safe. Control room advisory closed.'); };
  const guidance = () => { lastDangerRef.current = dangerName; setDangerZone(null); void stopEmergencyAlarm(); return tourist && runAction(() => postSafetyCheck(tourist.tourist_id, false, note.trim() || 'Need route guidance near Vasota Fort trail'), 'Guidance ticket dispatched to Satara Police & Forest Patrol.'); };
  const sos = () => tourist && Alert.alert('Emergency SOS', 'Transmit your location to the rescue control room?', [{ text: 'Cancel', style: 'cancel' }, { text: 'Transmit SOS', style: 'destructive', onPress: () => runAction(() => triggerSos(tourist.tourist_id), 'CRITICAL SOS transmitted. Rescue squads alerted.') }]);

  if (loading && !tourist) return <View style={styles.loading}><ActivityIndicator color="#34D399" size="large" /><Text style={styles.loadingText}>Connecting to safety engine…</Text></View>;
  return <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
    <View style={styles.phoneTop}><View style={styles.speaker} /></View>
    <View style={styles.header}><View style={styles.brandRow}><Text style={styles.shield}>♢</Text><View><Text style={styles.title}>Sahyadri & Vasota Trek Guide</Text><Text style={styles.subtitle}>Digital Tourist ID Companion</Text></View></View><View style={styles.connection}><View style={[styles.dot, { backgroundColor: connected ? '#34D399' : '#F59E0B' }]} /><Text style={styles.connectionText}>{connected ? 'LIVE' : 'SYNCING'}</Text></View></View>
    <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 22 }]} showsVerticalScrollIndicator={false}>
      {tourist ? <>
        <View style={styles.card}><View style={styles.profileTop}><Text style={styles.name}>{tourist.name}</Text><Text style={styles.id}>ID: {tourist.tourist_id}</Text></View><Text style={styles.detail}>Nationality: <Text style={styles.strong}>{tourist.nationality}</Text></Text><Text style={styles.detail}>Emergency Contact: <Text style={styles.strong}>{tourist.emergency_contact}</Text></Text><Text style={styles.hash}>Hash: {tourist.digital_id_hash}</Text></View>
        <Pressable style={styles.journeyLink} onPress={() => router.push('/journey')}><View><Text style={styles.journeyEyebrow}>OFFLINE TRAIL MEMORY</Text><Text style={styles.journeyLinkTitle}>Journey & Return Map</Text><Text style={styles.journeyLinkCopy}>Record your route and find your way back, even without internet.</Text></View><Text style={styles.chevron}>›</Text></Pressable>
        {message && <Text style={styles.message}>{message}</Text>}
        {activeGuidance ? <View style={[styles.card, styles.guidanceCard]}><Text style={styles.sectionTitle}>◉  Trail Guidance Active</Text><Text style={styles.priority}>PRIORITY: MEDIUM ADVISORY  ·  DISPATCHED</Text><Text style={styles.guidanceCopy}>Your position is tracked along the Vasota Fort trail. Stand by on the path while forest rangers monitor your sector.</Text>{tourist.current_location && <Text style={styles.location}>⌖ {tourist.current_location.lat.toFixed(4)}°, {tourist.current_location.lon.toFixed(4)}°   ·   Forest Patrol Bravo</Text>}<Pressable style={styles.safeButton} onPress={safe} disabled={actionLoading}><Text style={styles.buttonText}>✓  I Am Safe</Text></Pressable></View> : <View style={styles.card}><Text style={styles.sectionTitle}>ⓘ  Proactive Safety Check-In</Text><Text style={styles.prompt}>Extended resting or slight deviation detected on Vasota trail. Select your condition:</Text><View style={styles.chips}>{QUICK_NOTES.map((item) => <Pressable key={item} onPress={() => setNote(item)} style={[styles.chip, note === item && styles.chipSelected]}><Text style={styles.chipText}>{item}</Text></Pressable>)}</View><TextInput value={note} onChangeText={setNote} multiline style={styles.input} placeholder="Tell the control room what you need" placeholderTextColor={C.muted} /><View style={styles.buttonRow}><Pressable style={styles.safeButton} onPress={safe} disabled={actionLoading}><Text style={styles.buttonText}>✓  I Am Safe</Text></Pressable><Pressable style={styles.guideButton} onPress={guidance} disabled={actionLoading}><Text style={styles.buttonText}>⊙  Need Guidance</Text></Pressable></View></View>}
        <Pressable style={styles.sosButton} onPress={sos} disabled={actionLoading}><Text style={styles.sosText}>⚠  EMERGENCY SOS DISTRESS CALL</Text></Pressable><Text style={styles.sosCaption}>Instantly transmits coordinates to Police Control Room & Mountain Rescue.</Text>
      </> : <Text style={styles.empty}>No tourist profile is available yet.</Text>}
    </ScrollView>
    <Modal visible={!!dangerZone} transparent animationType="fade" onRequestClose={() => undefined} accessibilityViewIsModal><View style={styles.modalBackdrop}><View style={styles.alertCard}><View style={styles.alertIcon}><Text style={styles.alertIconText}>!</Text></View><Text style={styles.alertEyebrow}>DANGER ZONE · ALARM ACTIVE</Text><Text style={styles.alertTitle}>Are you safe?</Text><View style={styles.countdownRing}><Text style={styles.countdownNumber}>{emergencySeconds ?? 10}</Text><Text style={styles.countdownLabel}>SEC</Text></View><Text style={styles.alertCopy}>Your live position entered:</Text><Text style={styles.zoneName}>{dangerZone}</Text><Text style={styles.alertCopy}>Respond before the countdown ends. If there is no response, rescue operation will start automatically.</Text><View style={styles.alertButtons}><Pressable style={styles.safeButton} onPress={safe}><Text style={styles.buttonText}>✓  I Am Safe</Text></Pressable><Pressable style={styles.guideButton} onPress={guidance}><Text style={styles.buttonText}>⊙  Need Guidance</Text></Pressable></View></View></View></Modal>
  </SafeAreaView></KeyboardAvoidingView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.navy }, safe: { flex: 1, backgroundColor: C.canvas, maxWidth: 520, width: '100%', alignSelf: 'center' }, phoneTop: { height: 24, backgroundColor: C.navy, alignItems: 'center', justifyContent: 'center' }, speaker: { width: 70, height: 5, borderRadius: 4, backgroundColor: '#34435C' }, header: { backgroundColor: C.navy, paddingHorizontal: 18, paddingVertical: 14, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 }, shield: { color: '#34D399', fontSize: 27 }, title: { color: C.white, fontSize: 14, fontWeight: '700' }, subtitle: { color: '#94A3B8', fontSize: 10, marginTop: 4, letterSpacing: 0.5 }, connection: { flexDirection: 'row', alignItems: 'center', gap: 5 }, dot: { width: 7, height: 7, borderRadius: 4 }, connectionText: { color: '#CBD5E1', fontSize: 9, fontWeight: '700' }, content: { padding: 18, gap: 14 }, card: { backgroundColor: C.white, borderRadius: 14, borderWidth: 1, borderColor: C.border, padding: 14, shadowColor: C.ink, shadowOpacity: 0.08, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 2 }, profileTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }, name: { color: C.ink, fontWeight: '800', fontSize: 16 }, id: { color: C.green, backgroundColor: '#ECFDF3', borderColor: '#A7F3D0', borderWidth: 1, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 4, fontSize: 10, fontWeight: '700', fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }) }, detail: { color: C.muted, fontSize: 13, marginBottom: 5 }, strong: { color: C.ink, fontWeight: '700' }, hash: { borderTopWidth: 1, borderTopColor: C.border, paddingTop: 7, marginTop: 2, color: C.muted, fontSize: 10, fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }) }, journeyLink: { backgroundColor: '#12243D', borderRadius: 16, padding: 16, borderWidth: 1, borderColor: '#294A6B', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, journeyEyebrow: { color: '#7DD3FC', fontSize: 9, fontWeight: '900', letterSpacing: 1.2 }, journeyLinkTitle: { color: C.white, fontSize: 17, fontWeight: '800', marginTop: 4 }, journeyLinkCopy: { color: '#B6C7D9', fontSize: 12, lineHeight: 18, marginTop: 7, maxWidth: 280 }, chevron: { color: '#7DD3FC', fontSize: 34, fontWeight: '300' }, sectionTitle: { color: C.ink, fontSize: 14, fontWeight: '800', marginBottom: 12 }, prompt: { color: C.muted, fontSize: 13, lineHeight: 20, marginBottom: 10 }, chips: { gap: 7, marginBottom: 10 }, chip: { alignSelf: 'flex-start', borderWidth: 1, borderColor: '#D7DFEA', backgroundColor: '#F8FAFC', borderRadius: 6, paddingHorizontal: 9, paddingVertical: 6 }, chipSelected: { borderColor: '#93C5FD', backgroundColor: '#EFF6FF' }, chipText: { color: C.muted, fontSize: 11 }, input: { minHeight: 58, borderWidth: 1, borderColor: '#D7DFEA', borderRadius: 8, paddingHorizontal: 11, paddingVertical: 9, color: C.ink, fontSize: 13, textAlignVertical: 'top', marginBottom: 14 }, buttonRow: { flexDirection: 'row', gap: 8 }, safeButton: { flex: 1, backgroundColor: '#138A45', borderRadius: 9, minHeight: 42, justifyContent: 'center', alignItems: 'center' }, guideButton: { flex: 1, backgroundColor: C.amber, borderRadius: 9, minHeight: 42, justifyContent: 'center', alignItems: 'center' }, buttonText: { color: C.white, fontSize: 13, fontWeight: '800' }, sosButton: { backgroundColor: C.red, minHeight: 44, borderRadius: 12, justifyContent: 'center', alignItems: 'center', shadowColor: C.ink, shadowOpacity: 0.12, shadowRadius: 5, elevation: 3 }, sosText: { color: C.white, fontSize: 12, letterSpacing: 0.7, fontWeight: '900' }, sosCaption: { color: C.muted, fontSize: 11, textAlign: 'center', lineHeight: 16, paddingHorizontal: 15 }, message: { backgroundColor: '#EFF6FF', borderColor: '#BFDBFE', borderWidth: 1, borderRadius: 8, color: '#2563EB', padding: 10, textAlign: 'center', fontSize: 11, fontWeight: '700' }, guidanceCard: { borderColor: '#F4C98C' }, priority: { color: C.amber, fontSize: 10, fontWeight: '800', marginBottom: 12 }, guidanceCopy: { backgroundColor: '#FFF7ED', color: C.muted, borderRadius: 8, padding: 11, fontSize: 12, lineHeight: 18 }, location: { color: C.muted, fontSize: 10, fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }), marginVertical: 12 }, modalBackdrop: { flex: 1, backgroundColor: 'rgba(5, 13, 26, 0.72)', justifyContent: 'center', alignItems: 'center', padding: 22 }, alertCard: { backgroundColor: C.white, borderRadius: 22, padding: 22, width: '100%', maxWidth: 390, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 20, elevation: 12 }, alertIcon: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#FFF1F2', borderWidth: 1, borderColor: '#FECDD3', alignItems: 'center', justifyContent: 'center', alignSelf: 'center', marginBottom: 12 }, alertIconText: { color: C.red, fontSize: 25, fontWeight: '900' }, alertEyebrow: { color: C.red, fontSize: 10, fontWeight: '900', letterSpacing: 1.3, textAlign: 'center' }, alertTitle: { color: C.ink, fontSize: 25, fontWeight: '900', textAlign: 'center', marginTop: 4 }, countdownRing: { width: 72, height: 72, borderRadius: 36, backgroundColor: '#FFF1F2', borderWidth: 5, borderColor: C.red, alignItems: 'center', justifyContent: 'center', alignSelf: 'center', marginTop: 13 }, countdownNumber: { color: C.red, fontSize: 27, fontWeight: '900', lineHeight: 29 }, countdownLabel: { color: C.red, fontSize: 8, fontWeight: '900', letterSpacing: 1 }, alertCopy: { color: C.muted, fontSize: 13, lineHeight: 19, textAlign: 'center', marginTop: 10 }, zoneName: { color: C.ink, fontSize: 14, fontWeight: '800', textAlign: 'center', marginTop: 5 }, alertButtons: { flexDirection: 'row', gap: 8, marginTop: 20 }, loading: { flex: 1, backgroundColor: C.navy, justifyContent: 'center', alignItems: 'center', gap: 12 }, loadingText: { color: '#CBD5E1', fontSize: 14 }, empty: { color: C.muted, textAlign: 'center', marginTop: 80 },
});
