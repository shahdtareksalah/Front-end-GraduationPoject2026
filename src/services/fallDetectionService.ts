import { Accelerometer } from 'expo-sensors';

const ACCELEROMETER_INTERVAL = 100; // ms between readings

// Fall impact detection: magnitude > 3.5g (g ≈ 9.81 m/s²)
const IMPACT_THRESHOLD = 3.5 * 9.81;

// Inactivity period after impact: 2 seconds of low movement
const INACTIVITY_THRESHOLD = 1.2 * 9.81;
const INACTIVITY_DURATION_MS = 2000;

let subscription: { remove: () => void } | null = null;
let fallCallback: (() => void) | null = null;

// State machine
let state: 'monitoring' | 'impact_detected' | 'inactivity' = 'monitoring';
let impactTime = 0;
let inactivityCheckTimer: ReturnType<typeof setTimeout> | null = null;

function magnitude(x: number, y: number, z: number): number {
  return Math.sqrt(x * x + y * y + z * z);
}

function resetState() {
  state = 'monitoring';
  impactTime = 0;
  if (inactivityCheckTimer) {
    clearTimeout(inactivityCheckTimer);
    inactivityCheckTimer = null;
  }
}

function handleAccelerometerData({ x, y, z }: { x: number; y: number; z: number }) {
  const mag = magnitude(x, y, z);

  switch (state) {
    case 'monitoring':
      if (mag > IMPACT_THRESHOLD) {
        state = 'impact_detected';
        impactTime = Date.now();
      }
      break;

    case 'impact_detected':
      if (mag > IMPACT_THRESHOLD) {
        impactTime = Date.now();
      } else if (mag < INACTIVITY_THRESHOLD) {
        state = 'inactivity';
        inactivityCheckTimer = setTimeout(() => {
          if (state === 'inactivity' && fallCallback) {
            fallCallback();
          }
          resetState();
        }, INACTIVITY_DURATION_MS);
      } else {
        resetState();
      }
      break;

    case 'inactivity':
      if (mag >= INACTIVITY_THRESHOLD) {
        resetState();
      }
      break;
  }
}

export function startFallDetection(callback: () => void) {
  if (subscription) {
    return;
  }

  fallCallback = callback;
  state = 'monitoring';

  Accelerometer.setUpdateInterval(ACCELEROMETER_INTERVAL);
  subscription = Accelerometer.addListener(handleAccelerometerData);
}

export function stopFallDetection() {
  if (subscription) {
    subscription.remove();
    subscription = null;
  }
  fallCallback = null;
  resetState();
}
