import React, { useEffect, useState, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Vibration,
  Alert,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Audio } from 'expo-av';
import { Card } from '../components/Card';
import { Button } from '../components/Button';
import { colors } from '../theme/colors';
import { useSafety } from '../context/SafetyContext';
import { socketService, getLocationWebSocketUrl, type ConnectionStatus } from '../services/WebSocketService';
import { locationService, type Coordinate } from '../services/location';
import { requestLocationPermissions } from '../utils/permissions';
import { OsmLeafletMap } from '../components/OsmLeafletMap';
import { startFallDetection, stopFallDetection } from '../services/fallDetectionService';
import { apiPost } from '../api/client';

export function ChildLocationScreen({ navigation }: any) {
  const { sendEmergency, safeZone, updateChildLocation } = useSafety();

  // State Management
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('disconnected');
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [currentLocation, setCurrentLocation] = useState<Coordinate | null>(null);
  const [isInsideSafeZone, setIsInsideSafeZone] = useState<boolean>(true);
  const [lastUpdate, setLastUpdate] = useState<Date | null>(null);
  const [trackingActive, setTrackingActive] = useState<boolean>(false);
  const [alertMessage, setAlertMessage] = useState<string>('');

  // Refs for tracking state transitions
  const prevInsideSafeZone = useRef<boolean | null>(null);

  // Play audio warning beep sound
  const playWarningSound = async () => {
    try {
      const { sound } = await Audio.Sound.createAsync(
        { uri: 'https://assets.mixkit.co/active_storage/sfx/2869/2869-600.wav' },
        { shouldPlay: true }
      );
      sound.setOnPlaybackStatusUpdate((status) => {
        if (status.isLoaded && status.didJustFinish) {
          sound.unloadAsync().catch(() => {});
        }
      });
    } catch (err) {
      console.warn('[ChildLocationScreen] Failed to play alert sound:', err);
    }
  };

  // Trigger device vibration alert
  const triggerAlertVibration = () => {
    if (Platform.OS !== 'web') {
      Vibration.vibrate([0, 500, 200, 500]);
    }
  };

  const handleRetryConnection = () => {
    setConnectionError(null);
    socketService.connect();
  };

  // Hook up WebSocket connection, subscriptions, and fall detection
  useEffect(() => {
    console.log('[ChildLocationScreen] Initializing WebSocket...');
    setConnectionError(null);
    socketService.connect();

    // Subscribe to connection status changes
    const unsubStatus = socketService.subscribeToStatus((status) => {
      setConnectionStatus(status);
      if (status === 'disconnected') {
        setConnectionError(`Unable to reach server at ${getLocationWebSocketUrl()}. Make sure the backend is running.`);
      } else {
        setConnectionError(null);
      }
    });

    // Subscribe to incoming messages
    const unsubMessage = socketService.subscribeToMessages((msg) => {
      console.log('[ChildLocationScreen] Message received:', msg);

      // Only process LocationMessage (has lat/lng)
      if (typeof msg.latitude !== 'number' || typeof msg.longitude !== 'number') {
        return;
      }

      setCurrentLocation({ latitude: msg.latitude, longitude: msg.longitude });
      setIsInsideSafeZone(msg.inside_safezone);
      setLastUpdate(new Date(msg.timestamp));
      setAlertMessage(msg.message || 'Child left safe zone!');

      // Check transition: inside -> outside safe zone
      if (msg.inside_safezone === false && prevInsideSafeZone.current !== false) {
        triggerAlertVibration();
        void playWarningSound();
        // Notify parent via backend
        apiPost('/emergency/safe-zone-exit/', {
          latitude: msg.latitude,
          longitude: msg.longitude,
          message: msg.message || 'Child left safe zone!',
        }).catch(() => {});
      }
      prevInsideSafeZone.current = msg.inside_safezone;
    });

    // Subscribe to local location updates (if this device is the sender)
    const unsubLocation = locationService.subscribe((coords) => {
      if (locationService.isTracking()) {
        setCurrentLocation(coords);
        setLastUpdate(new Date());
      }
    });

    // Sync active tracking state from service
    setTrackingActive(locationService.isTracking());

    // Load cached coordinates if available
    void (async () => {
      const cached = await locationService.getCachedLocation();
      if (cached && !currentLocation) {
        setCurrentLocation(cached);
      }
    })();

    // Start fall detection
    console.log('[ChildLocationScreen] Starting fall detection...');
    startFallDetection(() => {
      console.log('[ChildLocationScreen] FALL DETECTED! Triggering emergency alert.');
      triggerAlertVibration();
      void playWarningSound();
      void sendEmergency('manual');
    });

    // Cleanup on unmount
    return () => {
      console.log('[ChildLocationScreen] Cleaning up sockets...');
      stopFallDetection();
      unsubStatus();
      unsubMessage();
      unsubLocation();
    };
  }, []);

  // Toggle sending GPS location of this device (Sender Mode)
  const handleToggleTracking = async () => {
    if (trackingActive) {
      locationService.stopTracking();
      setTrackingActive(false);
      Alert.alert('Tracker Stopped', 'This device stopped sending GPS updates.');
    } else {
      const hasPerms = await requestLocationPermissions();
      if (!hasPerms) {
        Alert.alert(
          'Location Permissions Required',
          'This app requires both foreground and background location permissions to report location.'
        );
        return;
      }
      const success = await locationService.startTracking();
      if (success) {
        setTrackingActive(true);
        Alert.alert('Tracker Activated', 'This device is now continuously sending GPS updates.');
      } else {
        Alert.alert('Error', 'Failed to start GPS tracking on this device.');
      }
    }
  };

  // Connection badge properties
  const getConnectionBadge = () => {
    switch (connectionStatus) {
      case 'connected':
        return { text: isInsideSafeZone ? 'Safe' : 'Outside Zone', bg: isInsideSafeZone ? colors.safeZone : colors.error };
      case 'connecting':
        return { text: 'Connecting...', bg: colors.warning };
      case 'disconnected':
      default:
        return { text: 'Disconnected', bg: colors.error };
    }
  };

  const badge = getConnectionBadge();
  const safeZoneRadius = safeZone?.radiusMeters ?? 450;

  // Leaflet map safe zones rendering format
  const mapSafeZones = safeZone
    ? [
        {
          id: 'primary-zone',
          latitude: safeZone.latitude,
          longitude: safeZone.longitude,
          radius: safeZoneRadius,
          name: safeZone.name || 'Designated Safe Zone',
        },
      ]
    : [];

  const defaultCenter = safeZone
    ? { latitude: safeZone.latitude, longitude: safeZone.longitude }
    : { latitude: 30.0444, longitude: 31.2357 }; // Cairo fallback

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {/* Header Bar */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.headerButton}
          onPress={() => navigation.goBack()}
        >
          <Ionicons name="chevron-back" size={24} color={colors.white} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Child Location</Text>
        <TouchableOpacity style={styles.headerButton}>
          <Ionicons name="shield-outline" size={24} color={colors.white} />
        </TouchableOpacity>
      </View>

      {/* Connection & Status Bar (Merged Styles) */}
      <View style={styles.statusBar}>
        <View style={styles.safeRow}>
          <View style={[styles.safeDot, { backgroundColor: badge.bg }]} />
          <Text style={styles.safeText}>{badge.text}</Text>
        </View>
        <View style={styles.updatedRow}>
          <Ionicons name="location-outline" size={16} color={colors.white} />
          <Text style={styles.updatedText}>
            {lastUpdate ? `Updated ${lastUpdate.toLocaleTimeString()}` : 'No updates yet'}
          </Text>
        </View>
      </View>

      {/* Network Connection Error Banner */}
      {connectionError && (
        <View style={styles.networkErrorBanner}>
          <View style={styles.networkErrorContent}>
            <Ionicons name="cloud-offline-outline" size={22} color={colors.white} />
            <Text style={styles.networkErrorText}>{connectionError}</Text>
          </View>
          <TouchableOpacity style={styles.retryBtn} onPress={handleRetryConnection}>
            <Ionicons name="refresh-outline" size={18} color={colors.white} />
            <Text style={styles.retryBtnText}>Retry</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Safe/Danger Zone Alert Banners */}
      {currentLocation === null ? (
        <View style={styles.pendingBanner}>
          <Ionicons name="location-outline" size={24} color={colors.textLight} />
          <Text style={styles.pendingBannerText}>Waiting for child's GPS location updates...</Text>
        </View>
      ) : !safeZone ? (
        <View style={styles.pendingBanner}>
          <Ionicons name="map-outline" size={24} color={colors.textLight} />
          <Text style={styles.pendingBannerText}>No active safe zone configured for this child</Text>
        </View>
      ) : !isInsideSafeZone ? (
        <View style={styles.dangerBanner}>
          <Ionicons name="warning" size={24} color={colors.white} />
          <View style={styles.bannerTextContainer}>
            <Text style={styles.dangerTextBold}>🚨 CHILD OUTSIDE SAFE ZONE!</Text>
            <Text style={styles.dangerTextSub}>{alertMessage || 'Left safe zone area immediately.'}</Text>
          </View>
        </View>
      ) : null}

      {/* Main Content Area */}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Dynamic Leaflet Map Container */}
        <View style={styles.mapPlaceholder}>
          <OsmLeafletMap
            center={currentLocation || defaultCenter}
            zoom={15}
            marker={currentLocation}
            safeZones={mapSafeZones}
            focusCenter={currentLocation}
          />
        </View>

        {/* Location Details Card */}
        <Card style={styles.locationDetailCard}>
          <View style={styles.locationDetailRow}>
            <Ionicons 
              name="location" 
              size={24} 
              color={isInsideSafeZone ? colors.primary : colors.error} 
            />
            <View style={styles.locationDetailText}>
              <Text style={styles.locationName}>
                {currentLocation
                  ? `Lat: ${currentLocation.latitude.toFixed(5)}, Lng: ${currentLocation.longitude.toFixed(5)}`
                  : 'Al-Mansour School'}
              </Text>
              <Text style={styles.locationSub}>
                {safeZone
                  ? `${isInsideSafeZone ? 'Inside' : 'Outside'} safe zone (${safeZoneRadius}m radius)`
                  : `Inside safe zone (${safeZoneRadius}m radius)`}
              </Text>
            </View>
            <Ionicons name="shield-outline" size={24} color={colors.textLight} />
          </View>
        </Card>

        {/* Unified Actions List */}
        <View style={styles.actions}>
          <Button
            title="Update My Location"
            onPress={() => void updateChildLocation()}
            icon={<Ionicons name="navigate-outline" size={22} color={colors.white} />}
            style={styles.actionBtn}
          />
          <Button
            title={trackingActive ? 'Stop GPS Sender' : 'Activate GPS Sender'}
            onPress={handleToggleTracking}
            variant={trackingActive ? 'danger' : 'primary'}
            icon={<Ionicons name={trackingActive ? "close-outline" : "radio-outline"} size={22} color={colors.white} />}
            style={styles.actionBtn}
          />
          <Button
            title="Send Alert / SOS"
            variant="danger"
            onPress={() => void sendEmergency('manual')}
            icon={<Ionicons name="notifications-outline" size={22} color={colors.white} />}
            style={styles.actionBtn}
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.primaryDark },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.primaryDark,
  },
  headerButton: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: colors.cardDark,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.white,
  },
  statusBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 12,
    backgroundColor: colors.cardDark,
    borderBottomLeftRadius: 16,
    borderBottomRightRadius: 16,
  },
  safeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  safeDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  safeText: { fontSize: 14, color: colors.white, fontWeight: '600' },
  updatedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  updatedText: { fontSize: 12, color: colors.textLight },
  scroll: { flex: 1 },
  scrollContent: { paddingBottom: 24 },
  mapPlaceholder: {
    height: 280,
    marginHorizontal: 20,
    marginTop: 16,
    borderRadius: 16,
    overflow: 'hidden',
  },
  networkErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.error,
    marginHorizontal: 20,
    marginTop: 12,
    padding: 12,
    borderRadius: 12,
    gap: 8,
  },
  networkErrorContent: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 8,
  },
  networkErrorText: {
    fontSize: 13,
    color: colors.white,
    fontWeight: '500',
    flex: 1,
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    gap: 4,
  },
  retryBtnText: {
    fontSize: 13,
    color: colors.white,
    fontWeight: '700',
  },
  dangerBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.error,
    marginHorizontal: 20,
    marginTop: 16,
    padding: 14,
    borderRadius: 12,
    gap: 12,
  },
  bannerTextContainer: { flex: 1 },
  dangerTextBold: { fontSize: 15, fontWeight: '800', color: colors.white },
  dangerTextSub: { fontSize: 12, color: colors.white, opacity: 0.9, marginTop: 1 },
  pendingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.cardDark,
    borderColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    marginHorizontal: 20,
    marginTop: 16,
    padding: 14,
    borderRadius: 12,
    gap: 10,
  },
  pendingBannerText: { fontSize: 14, fontWeight: '600', color: colors.textLight, flex: 1 },
  locationDetailCard: {
    marginTop: 16,
  },
  locationDetailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  locationDetailText: { flex: 1 },
  locationName: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  locationSub: {
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 2,
  },
  actions: {
    paddingHorizontal: 20,
    marginTop: 20,
    gap: 12,
  },
  actionBtn: {
    width: '100%',
  },
});