import { useCallback, useEffect, useRef, useState } from 'react';
import * as Location from 'expo-location';
import type { Coordinates } from '@/types';
import { clearJourney, distanceBetween, loadJourney, routeDistance, saveJourney, type JourneyRoute, type RoutePoint } from '@/lib/route-storage';

const MIN_POINT_DISTANCE_METERS = 8;

export function useJourneyTracker(fallbackLocation?: Coordinates, options: { useGpsForStart?: boolean; startLocation?: Coordinates } = {}) {
  const [journey, setJourney] = useState<JourneyRoute | null>(null);
  const [isLocating, setIsLocating] = useState(false);
  const journeyRef = useRef<JourneyRoute | null>(null);
  const fallbackRef = useRef(fallbackLocation);
  const subscriptionRef = useRef<Location.LocationSubscription | null>(null);

  useEffect(() => { fallbackRef.current = fallbackLocation; }, [fallbackLocation]);
  useEffect(() => {
    loadJourney().then((saved) => { journeyRef.current = saved; setJourney(saved); }).catch(() => undefined);
    return () => { subscriptionRef.current?.remove(); };
  }, []);

  const appendPoint = useCallback(async (point: RoutePoint) => {
    const current = journeyRef.current;
    if (!current) return;
    const last = current.points[current.points.length - 1];
    if (last && distanceBetween(last, point) < MIN_POINT_DISTANCE_METERS && point.timestamp - last.timestamp < 8000) return;
    const updated = { ...current, points: [...current.points, point] };
    journeyRef.current = updated;
    setJourney(updated);
    await saveJourney(updated);
  }, []);

  const startJourney = useCallback(async () => {
    setIsLocating(true);
    let startLocation = options.startLocation || fallbackRef.current;
    let source: RoutePoint['source'] = 'simulation';
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (options.useGpsForStart !== false && permission.status === 'granted') {
        const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        startLocation = { lat: position.coords.latitude, lon: position.coords.longitude };
        source = 'gps';
      }
    } catch { /* The simulation coordinate remains a useful demo fallback. */ }
    if (!startLocation) { setIsLocating(false); throw new Error('No location is available yet.'); }
    const point: RoutePoint = { ...startLocation, timestamp: Date.now(), source };
    const next: JourneyRoute = { id: `journey-${Date.now()}`, startedAt: point.timestamp, start: point, points: [point] };
    journeyRef.current = next;
    setJourney(next);
    await saveJourney(next);
    setIsLocating(false);
    if (source === 'gps') {
      try {
        subscriptionRef.current = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.Balanced, distanceInterval: MIN_POINT_DISTANCE_METERS, timeInterval: 5000 },
          (position) => { appendPoint({ lat: position.coords.latitude, lon: position.coords.longitude, accuracy: position.coords.accuracy ?? undefined, timestamp: Date.now(), source: 'gps' }); },
        );
      } catch { /* GPS tracking can still be supplemented by simulation points. */ }
    }
    return next;
  }, [appendPoint, options.useGpsForStart]);

  useEffect(() => {
    if (!journey || !fallbackLocation) return;
    const last = journey.points[journey.points.length - 1];
    const point: RoutePoint = { ...fallbackLocation, timestamp: Date.now(), source: 'simulation' };
    if (!last || distanceBetween(last, point) >= MIN_POINT_DISTANCE_METERS) appendPoint(point);
  }, [fallbackLocation, journey, appendPoint]);

  const stopJourney = useCallback(async () => {
    subscriptionRef.current?.remove(); subscriptionRef.current = null;
    const current = journeyRef.current;
    if (!current) return;
    const ended = { ...current, endedAt: Date.now() };
    journeyRef.current = ended; setJourney(ended); await saveJourney(ended);
  }, []);

  const resumeJourney = useCallback(async () => {
    const current = journeyRef.current;
    if (!current) return;
    const resumed = { ...current, endedAt: undefined };
    journeyRef.current = resumed;
    setJourney(resumed);
    await saveJourney(resumed);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status === 'granted') {
        subscriptionRef.current = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.Balanced, distanceInterval: MIN_POINT_DISTANCE_METERS, timeInterval: 5000 },
          (position) => { appendPoint({ lat: position.coords.latitude, lon: position.coords.longitude, accuracy: position.coords.accuracy ?? undefined, timestamp: Date.now(), source: 'gps' }); },
        );
      }
    } catch { /* Simulation points can continue to extend the saved route. */ }
  }, [appendPoint]);

  const resetJourney = useCallback(async () => { subscriptionRef.current?.remove(); subscriptionRef.current = null; journeyRef.current = null; setJourney(null); await clearJourney(); }, []);
  return { journey, isRecording: !!journey && !journey.endedAt, isLocating, distanceMeters: journey ? routeDistance(journey.points) : 0, startJourney, resumeJourney, stopJourney, resetJourney, appendPoint };
}
