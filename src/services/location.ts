import * as Location from 'expo-location';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { socketService } from './WebSocketService';

const CACHE_KEY_LAST_LOCATION = 'smartaid_last_known_location';
const TRACKING_TIME_INTERVAL = 8000; // Track every 8 seconds (conforms to the 5-15 second requirement)
const TRACKING_DISTANCE_INTERVAL = 3; // Track when moved more than 3 meters

export type Coordinate = {
  latitude: number;
  longitude: number;
};

export type LocationUpdateCallback = (coords: Coordinate) => void;

class LocationService {
  private positionSubscription: Location.LocationSubscription | null = null;
  private listeners: Set<LocationUpdateCallback> = new Set();
  private trackingActive = false;

  /**
   * Retrieves the cached last known location from AsyncStorage.
   */
  public async getCachedLocation(): Promise<Coordinate | null> {
    try {
      const stored = await AsyncStorage.getItem(CACHE_KEY_LAST_LOCATION);
      if (stored) {
        return JSON.parse(stored) as Coordinate;
      }
      return null;
    } catch (err) {
      console.error('[LocationService] Failed to load cached location:', err);
      return null;
    }
  }

  /**
   * Saves the coordinates to AsyncStorage for fast local recovery.
   */
  private async cacheLocation(coords: Coordinate) {
    try {
      await AsyncStorage.setItem(CACHE_KEY_LAST_LOCATION, JSON.stringify(coords));
    } catch (err) {
      console.error('[LocationService] Failed to cache location:', err);
    }
  }

  /**
   * Starts live foreground GPS tracking.
   * Periodically obtains coordinates, caches them, sends them to WebSocket, and alerts subscribers.
   */
  public async startTracking(): Promise<boolean> {
    if (this.trackingActive) {
      console.log('[LocationService] Location tracking is already active.');
      return true;
    }

    try {
      const { status } = await Location.getForegroundPermissionsAsync();
      if (status !== 'granted') {
        console.warn('[LocationService] Cannot start tracking: Foreground permission denied');
        return false;
      }

      this.trackingActive = true;
      console.log('[LocationService] Initializing live foreground location watcher...');

      this.positionSubscription = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.Balanced,
          timeInterval: TRACKING_TIME_INTERVAL,
          distanceInterval: TRACKING_DISTANCE_INTERVAL,
        },
        async (locationObject) => {
          const { latitude, longitude } = locationObject.coords;
          const currentCoords: Coordinate = { latitude, longitude };

          console.log(`[LocationService] Live coordinates: Lat ${latitude.toFixed(5)}, Lng ${longitude.toFixed(5)}`);

          // 1. Save to local storage cache
          await this.cacheLocation(currentCoords);

          // 2. Broadcast via socketService (WebSocket or fallbacks)
          socketService.sendLocation(latitude, longitude);

          // 3. Notify all local screen listeners
          this.notifyListeners(currentCoords);
        }
      );

      return true;
    } catch (error) {
      console.error('[LocationService] Error starting location watcher:', error);
      this.trackingActive = false;
      return false;
    }
  }

  /**
   * Stops live foreground GPS tracking.
   */
  public stopTracking() {
    if (this.positionSubscription) {
      try {
        this.positionSubscription.remove();
      } catch (err) {
        console.warn('[LocationService] Error removing watcher:', err);
      }
      this.positionSubscription = null;
    }
    this.trackingActive = false;
    console.log('[LocationService] Live foreground location watcher stopped.');
  }

  /**
   * Returns whether tracking is currently active.
   */
  public isTracking(): boolean {
    return this.trackingActive;
  }

  // --- Pub/Sub Listeners ---

  /**
   * Subscribe to location updates. Returns an unsubscribe function.
   */
  public subscribe(callback: LocationUpdateCallback) {
    this.listeners.add(callback);
    return () => {
      this.listeners.delete(callback);
    };
  }

  private notifyListeners(coords: Coordinate) {
    this.listeners.forEach((callback) => {
      try {
        callback(coords);
      } catch (err) {
        console.error('[LocationService] Error in location listener callback:', err);
      }
    });
  }
}

export const locationService = new LocationService();
