import type { SimulationState, TouristProfile } from '@/types';

// Set EXPO_PUBLIC_API_URL to the machine running FastAPI when using a device.
const configuredBaseUrl = process.env.EXPO_PUBLIC_API_URL;
export const API_BASE_URL = (configuredBaseUrl || 'http://localhost:8000').replace(/\/$/, '');
export const WS_URL = API_BASE_URL.replace(/^http/, 'ws') + '/ws';

export async function getState(): Promise<SimulationState> {
  const response = await fetch(`${API_BASE_URL}/api/state`);
  if (!response.ok) throw new Error(`State request failed (${response.status})`);
  return response.json();
}

export async function postSafetyCheck(touristId: string, isSafe: boolean, message: string) {
  const response = await fetch(`${API_BASE_URL}/api/tourists/${encodeURIComponent(touristId)}/safety-check`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ is_safe: isSafe, message }),
  });
  if (!response.ok) throw new Error(`Safety check failed (${response.status})`);
  return response.json();
}

export async function triggerSos(touristId: string) {
  const response = await fetch(`${API_BASE_URL}/api/simulation/scenarios/run`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scenario_name: 'sos_immediate', tourist_id: touristId }),
  });
  if (!response.ok) throw new Error(`SOS request failed (${response.status})`);
  return response.json();
}
