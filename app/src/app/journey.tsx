import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { WS_URL, getState } from '@/lib/api';
import { useJourneyTracker } from '@/hooks/use-journey-tracker';
import { distanceBetween, type RoutePoint } from '@/lib/route-storage';
import type { SimulationState, TouristProfile } from '@/types';

const C = { navy: '#101B2D', ink: '#1D2939', muted: '#667085', canvas: '#F4F7FB', white: '#FFFFFF', green: '#15803D', blue: '#2575D9', line: '#BBD5F7', amber: '#C45700' };
// Fixed demo start for Aarav Sharma (T-101). Device GPS must never replace this.
const VASOTA_RIVERSIDE_RESORT: RoutePoint = { lat: 17.7270, lon: 73.7460, timestamp: 0, source: 'simulation' };

function MapPreview({ points, height }: { points: RoutePoint[]; height: number }) {
  const pointData = JSON.stringify(points.map(({ lat, lon }) => [lat, lon])).replace(/</g, '\\u003c');
  const html = `<!doctype html>
<html><head><meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
<style>html,body,#map{height:100%;margin:0;background:#e8f0e5} .leaflet-control-attribution{font-size:9px} .leaflet-control-zoom a{color:#1d2939}</style></head>
<body><div id="map"></div><script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script><script>
const points = ${pointData};
const map = L.map('map', { zoomControl: true, attributionControl: true });
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map);
const bounds = L.latLngBounds(points);
L.polyline(points, { color: '#2575D9', weight: 5, opacity: 0.92, lineCap: 'round', lineJoin: 'round' }).addTo(map);
const pin = (color, label) => L.divIcon({ className: '', html: '<div style="width:16px;height:16px;border-radius:50%;background:' + color + ';border:3px solid white;box-shadow:0 1px 5px #334155"></div><span style="position:absolute;left:23px;top:-2px;white-space:nowrap;padding:3px 5px;border-radius:4px;background:white;color:#1d2939;font:800 10px sans-serif;box-shadow:0 1px 4px #94a3b8">' + label + '</span>', iconSize: [20, 20], iconAnchor: [10, 10] });
L.marker(points[0], { icon: pin('#15803D', 'START') }).addTo(map);
L.marker(points[points.length - 1], { icon: pin('#2575D9', 'YOU ARE HERE') }).addTo(map);
points.slice(1, -1).forEach((point) => L.circleMarker(point, { radius: 3, color: '#fff', weight: 1, fillColor: '#76A9E8', fillOpacity: 1 }).addTo(map));
map.fitBounds(bounds, { padding: [34, 42], maxZoom: 17 });
</script></body></html>`;
  return <View style={[styles.mapCanvas, { height }]}><WebView originWhitelist={['*']} source={{ html }} javaScriptEnabled domStorageEnabled scrollEnabled={false} style={styles.webMap} /></View>;
}

export default function JourneyScreen() {
  const insets = useSafeAreaInsets();
  const [state, setState] = useState<SimulationState | null>(null);
  const [loading, setLoading] = useState(true);
  const { width: windowWidth } = useWindowDimensions();
  const socketRef = useRef<WebSocket | null>(null);
  const tourist: TouristProfile | null = state?.tourists?.[0] || null;
  const tracker = useJourneyTracker(tourist?.current_location, { useGpsForStart: false, startLocation: VASOTA_RIVERSIDE_RESORT });
  const mapHeight = Math.min(480, Math.max(300, windowWidth * 0.88));
  const points = tracker.journey?.points || [];
  const start = points[0]; const current = points[points.length - 1];
  const backDistance = start && current ? distanceBetween(current, start) : 0;

  useEffect(() => {
    getState().then(setState).catch(() => undefined).finally(() => setLoading(false));
    let disposed = false; let reconnect: ReturnType<typeof setTimeout> | undefined;
    const connect = () => { if (disposed) return; try { const socket = new WebSocket(WS_URL); socketRef.current = socket; socket.onmessage = (event) => { try { const payload = JSON.parse(event.data); if (payload.tourists) setState(payload); } catch { /* ignore malformed stream messages */ } }; socket.onclose = () => { if (!disposed) reconnect = setTimeout(connect, 2500); }; socket.onerror = () => socket.close(); } catch { reconnect = setTimeout(connect, 3000); } };
    connect(); return () => { disposed = true; if (reconnect) clearTimeout(reconnect); socketRef.current?.close(); };
  }, []);

  const startJourney = async () => { try { await tracker.startJourney(); } catch { /* screen displays the empty state when no coordinate exists */ } };
  if (loading && !state) return <View style={styles.loading}><ActivityIndicator color="#34D399" size="large" /><Text style={styles.loadingText}>Loading your trail map…</Text></View>;
  return <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
    <View style={styles.header}><Pressable onPress={() => router.back()} style={styles.backButton}><Text style={styles.backText}>‹</Text></Pressable><View><Text style={styles.headerEyebrow}>TOURISTIQ NAVIGATION</Text><Text style={styles.headerTitle}>Journey & Return Map</Text></View><View style={styles.offlinePill}><View style={styles.offlineDot} /><Text style={styles.offlineText}>LOCAL</Text></View></View>
    <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 28 }]} showsVerticalScrollIndicator={false}>
      <View style={styles.hero}><Text style={styles.heroEyebrow}>YOUR BREADCRUMB TRAIL</Text><Text style={styles.heroTitle}>{tracker.isRecording ? 'Stay on the marked route' : tracker.journey ? 'Your way back is saved' : 'Never lose the trail'}</Text><Text style={styles.heroCopy}>{tracker.isRecording ? 'The blue line grows as you move. It is saved on your device without needing internet.' : 'Start your journey to build a private offline map of the route you take.'}</Text></View>
      {points.length > 0 ? <><View style={styles.mapCard}><MapPreview points={points} height={mapHeight} /></View><View style={styles.legend}><View style={styles.legendItem}><View style={[styles.legendDot, { backgroundColor: C.green }]} /><Text style={styles.legendText}>Vasota Riverside Resort start</Text></View><View style={styles.legendItem}><View style={[styles.legendLine, { backgroundColor: C.blue }]} /><Text style={styles.legendText}>Your walked route</Text></View><View style={styles.legendItem}><View style={[styles.legendDot, { backgroundColor: C.blue }]} /><Text style={styles.legendText}>Current position</Text></View></View><View style={styles.returnCard}><View style={styles.returnIcon}><Text style={styles.returnIconText}>↩</Text></View><View style={styles.returnMain}><Text style={styles.returnTitle}>Return route ready</Text><Text style={styles.returnCopy}>{tracker.isRecording ? 'If you get disoriented, follow the blue breadcrumb line in reverse toward START.' : `Your starting point is ${backDistance < 1000 ? `${Math.round(backDistance)} m` : `${(backDistance / 1000).toFixed(2)} km`} away from your last recorded position.`}</Text></View></View><View style={styles.statsCard}><View><Text style={styles.statValue}>{points.length}</Text><Text style={styles.statLabel}>WAYPOINTS</Text></View><View><Text style={styles.statValue}>{tracker.distanceMeters < 1000 ? `${Math.round(tracker.distanceMeters)}m` : `${(tracker.distanceMeters / 1000).toFixed(2)}km`}</Text><Text style={styles.statLabel}>TRAIL LENGTH</Text></View><View><Text style={styles.statValue}>{tracker.journey?.endedAt ? 'PAUSED' : 'LIVE'}</Text><Text style={styles.statLabel}>STATUS</Text></View></View></> : <View style={styles.emptyCard}><Text style={styles.emptyIcon}>⌁</Text><Text style={styles.emptyTitle}>No route recorded yet</Text><Text style={styles.emptyCopy}>Aarav Sharma’s journey will start at Vasota Riverside Resort. Tap start before entering the trail.</Text><Pressable style={styles.startButton} onPress={startJourney} disabled={tracker.isLocating}><Text style={styles.startButtonText}>{tracker.isLocating ? 'Preparing start…' : '▶  Start Journey'}</Text></Pressable></View>}
      {points.length > 0 && <View style={styles.actionRow}>{tracker.isRecording ? <Pressable style={styles.pauseButton} onPress={tracker.stopJourney}><Text style={styles.startButtonText}>Ⅱ  Pause recording</Text></Pressable> : <Pressable style={styles.startButton} onPress={tracker.resumeJourney}><Text style={styles.startButtonText}>▶  Resume journey</Text></Pressable>}<Pressable style={styles.clearButton} onPress={tracker.resetJourney}><Text style={styles.clearButtonText}>Clear</Text></Pressable></View>}
      <Text style={styles.privacy}>Private by design · route data is stored locally on this device</Text>
    </ScrollView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.canvas }, header: { backgroundColor: C.navy, paddingHorizontal: 16, paddingVertical: 15, flexDirection: 'row', alignItems: 'center', gap: 12 }, backButton: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#1D304B', alignItems: 'center', justifyContent: 'center' }, backText: { color: C.white, fontSize: 31, lineHeight: 31, fontWeight: '300' }, headerEyebrow: { color: '#7DD3FC', fontSize: 9, fontWeight: '900', letterSpacing: 1 }, headerTitle: { color: C.white, fontSize: 17, fontWeight: '800', marginTop: 3 }, offlinePill: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#18324E', borderRadius: 12, paddingHorizontal: 9, paddingVertical: 5 }, offlineDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#34D399' }, offlineText: { color: '#A7BED2', fontSize: 8, fontWeight: '900' }, content: { padding: 18, gap: 14 }, hero: { backgroundColor: '#12243D', padding: 18, borderRadius: 17, borderWidth: 1, borderColor: '#294A6B' }, heroEyebrow: { color: '#7DD3FC', fontSize: 9, fontWeight: '900', letterSpacing: 1.2 }, heroTitle: { color: C.white, fontSize: 23, fontWeight: '900', marginTop: 6 }, heroCopy: { color: '#B6C7D9', fontSize: 13, lineHeight: 20, marginTop: 8 }, mapCard: { backgroundColor: '#EAF3E8', borderRadius: 18, borderWidth: 1, borderColor: '#C7DEC5', overflow: 'hidden' }, mapCanvas: { width: '100%', height: 280, alignSelf: 'center', backgroundColor: '#EAF3E8' }, webMap: { flex: 1, backgroundColor: '#E8F0E5' }, legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 13, paddingHorizontal: 4 }, legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 }, legendDot: { width: 9, height: 9, borderRadius: 5 }, legendLine: { width: 16, height: 3, borderRadius: 2 }, legendText: { color: C.muted, fontSize: 10 }, returnCard: { backgroundColor: '#EFF6FF', borderWidth: 1, borderColor: '#BFDBFE', borderRadius: 14, padding: 13, flexDirection: 'row', gap: 10, alignItems: 'center' }, returnIcon: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#DBEAFE', justifyContent: 'center', alignItems: 'center' }, returnIconText: { color: C.blue, fontSize: 22 }, returnMain: { flex: 1 }, returnTitle: { color: C.ink, fontSize: 13, fontWeight: '900' }, returnCopy: { color: C.muted, fontSize: 11, lineHeight: 17, marginTop: 3 }, statsCard: { backgroundColor: C.white, borderWidth: 1, borderColor: '#DCE3EC', borderRadius: 14, padding: 15, flexDirection: 'row', justifyContent: 'space-between' }, statValue: { color: C.ink, fontSize: 17, fontWeight: '900' }, statLabel: { color: C.muted, fontSize: 8, fontWeight: '800', letterSpacing: 0.6, marginTop: 3 }, emptyCard: { backgroundColor: C.white, borderRadius: 18, padding: 26, alignItems: 'center', borderWidth: 1, borderColor: '#DCE3EC' }, emptyIcon: { color: C.blue, fontSize: 44 }, emptyTitle: { color: C.ink, fontSize: 20, fontWeight: '900', marginTop: 6 }, emptyCopy: { color: C.muted, fontSize: 13, lineHeight: 20, textAlign: 'center', marginTop: 8, marginBottom: 20 }, actionRow: { flexDirection: 'row', gap: 9 }, startButton: { flex: 1, backgroundColor: C.green, borderRadius: 10, minHeight: 45, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 }, startButtonText: { color: C.white, fontSize: 12, fontWeight: '900' }, pauseButton: { flex: 1, backgroundColor: C.amber, borderRadius: 10, minHeight: 45, alignItems: 'center', justifyContent: 'center' }, clearButton: { borderColor: '#E5A4A8', borderWidth: 1, borderRadius: 10, minHeight: 45, paddingHorizontal: 17, justifyContent: 'center' }, clearButtonText: { color: '#B23A43', fontSize: 12, fontWeight: '900' }, privacy: { color: C.muted, fontSize: 10, textAlign: 'center', marginTop: 4 }, loading: { flex: 1, backgroundColor: C.navy, justifyContent: 'center', alignItems: 'center', gap: 12 }, loadingText: { color: '#CBD5E1', fontSize: 14 },
});
