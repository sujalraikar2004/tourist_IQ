import AsyncStorage from '@react-native-async-storage/async-storage';

export interface RoutePoint {
  lat: number;
  lon: number;
  timestamp: number;
  accuracy?: number;
  source: 'gps' | 'simulation';
}

export interface JourneyRoute {
  id: string;
  startedAt: number;
  endedAt?: number;
  start: RoutePoint;
  points: RoutePoint[];
}

const STORAGE_KEY = 'touristiq.active-journey.v2.vasota-resort-start';

export async function loadJourney(): Promise<JourneyRoute | null> {
  const value = await AsyncStorage.getItem(STORAGE_KEY);
  return value ? JSON.parse(value) as JourneyRoute : null;
}

export async function saveJourney(journey: JourneyRoute): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(journey));
}

export async function clearJourney(): Promise<void> {
  await AsyncStorage.removeItem(STORAGE_KEY);
}

export function distanceBetween(a: RoutePoint, b: RoutePoint): number {
  const earthRadius = 6371000;
  const lat1 = a.lat * Math.PI / 180;
  const lat2 = b.lat * Math.PI / 180;
  const dLat = (b.lat - a.lat) * Math.PI / 180;
  const dLon = (b.lon - a.lon) * Math.PI / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return earthRadius * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function routeDistance(points: RoutePoint[]): number {
  return points.slice(1).reduce((total, point, index) => total + distanceBetween(points[index], point), 0);
}
