export interface Coordinates { lat: number; lon: number }
export interface TouristProfile {
  tourist_id: string; name: string; nationality: string; emergency_contact: string;
  digital_id_hash: string; current_location?: Coordinates; risk_level: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  last_assessment_reason: string; current_geofences?: string[];
}
export interface Incident { incident_id: string; tourist_id: string; type: string; status: string }
export interface Geofence { id: string; name: string; category: 'safe' | 'caution' | 'danger' | 'restricted' | 'crowd'; description: string }
export interface SimulationState {
  sim_time: number; is_paused: boolean; speed_multiplier: number; tourists: TouristProfile[];
  incidents: Incident[]; response_units: unknown[]; geofences: Geofence[]; stats: Record<string, number>;
}
