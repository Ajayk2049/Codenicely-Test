import * as Location from 'expo-location';

import { MOCKED_GPS } from './config';
import type { GpsFix } from './types';

function mocked(note: string): GpsFix {
  return { latitude: MOCKED_GPS.latitude, longitude: MOCKED_GPS.longitude, source: 'mocked', note };
}

/**
 * Capture GPS with an instant Bengaluru fallback (12.9716, 77.5946).
 * Fallback triggers when permission is denied/unavailable, services are off,
 * or no fix arrives within the timeout — so field capture never blocks.
 */
export async function captureGps(timeoutMs = 6000): Promise<GpsFix> {
  try {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (!permission.granted) {
      return mocked('Location permission denied — using mocked Bengaluru coordinates');
    }

    const servicesOn = await Location.hasServicesEnabledAsync().catch(() => true);
    if (!servicesOn) return mocked('Location services off — using mocked Bengaluru coordinates');

    // Fast path: last known fix if fresh enough.
    const last = await Location.getLastKnownPositionAsync().catch(() => null);
    if (last) {
      return { latitude: last.coords.latitude, longitude: last.coords.longitude, source: 'device' };
    }

    const fix = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('GPS fix timed out')), timeoutMs),
      ),
    ]);
    return { latitude: fix.coords.latitude, longitude: fix.coords.longitude, source: 'device' };
  } catch {
    return mocked('Could not get a GPS fix — using mocked Bengaluru coordinates');
  }
}
