import Voice, { SpeechResultsEvent, SpeechErrorEvent } from '@react-native-voice/voice';
import { Audio } from 'expo-av';

export type VoiceState = 'idle' | 'listening' | 'recognizing' | 'error';

type ResultsCallback = (text: string) => void;
type ErrorCallback = (error: string) => void;
type StateCallback = (state: VoiceState) => void;

class VoiceService {
  private isListening = false;
  private currentLanguage = 'en-US';

  // Active callbacks
  private onResultsCallback: ResultsCallback | null = null;
  private onErrorCallback: ErrorCallback | null = null;
  private onStateCallback: StateCallback | null = null;

  constructor() {
    this.setupListeners();
  }

  /**
   * Request and verify microphone permissions using expo-av.
   */
  public async requestMicrophonePermission(): Promise<boolean> {
    try {
      console.log('[VoiceService] Checking microphone permissions...');
      const permissionResponse = await Audio.getPermissionsAsync();
      
      if (permissionResponse.granted) {
        console.log('[VoiceService] Microphone permission already granted.');
        return true;
      }

      console.log('[VoiceService] Requesting microphone permissions...');
      const requestResponse = await Audio.requestPermissionsAsync();
      
      if (requestResponse.granted) {
        console.log('[VoiceService] Microphone permission granted.');
        return true;
      }

      console.warn('[VoiceService] Microphone permission denied.');
      return false;
    } catch (error) {
      console.error('[VoiceService] Error while checking or requesting mic permissions:', error);
      return false;
    }
  }

  /**
   * Binds the native SpeechRecognition events.
   */
  private setupListeners() {
    // Clear any previous bindings first to ensure zero duplicates
    this.cleanupListeners();

    Voice.onSpeechStart = () => {
      console.log('[VoiceService] Speech started recording.');
      this.updateState('listening');
    };

    Voice.onSpeechRecognized = () => {
      console.log('[VoiceService] Speech recognized successfully.');
      this.updateState('recognizing');
    };

    Voice.onSpeechResults = (event: SpeechResultsEvent) => {
      console.log('[VoiceService] Speech results received:', event.value);
      const transcript = event.value?.[0] || '';
      if (this.onResultsCallback && transcript.trim()) {
        this.onResultsCallback(transcript.trim());
      }
    };

    Voice.onSpeechError = (event: SpeechErrorEvent) => {
      console.error('[VoiceService] Speech recognition error event:', event.error);
      const errorMessage = event.error?.message || 'Speech recognition failed.';
      this.updateState('error');
      
      if (this.onErrorCallback) {
        this.onErrorCallback(errorMessage);
      }
      this.isListening = false;
    };

    Voice.onSpeechEnd = () => {
      console.log('[VoiceService] Speech ended.');
      this.isListening = false;
      this.updateState('idle');
    };
  }

  private cleanupListeners() {
    try {
      Voice.onSpeechStart = () => undefined;
      Voice.onSpeechRecognized = () => undefined;
      Voice.onSpeechResults = () => undefined;
      Voice.onSpeechError = () => undefined;
      Voice.onSpeechEnd = () => undefined;
    } catch (error) {
      console.error('[VoiceService] Error cleaning up event hooks:', error);
    }
  }

  private updateState(state: VoiceState) {
    if (this.onStateCallback) {
      this.onStateCallback(state);
    }
  }

  /**
   * Starts speech recognition with dynamic locale support.
   */
  public async startListening(
    onResults: ResultsCallback,
    onError: ErrorCallback,
    onStateChange: StateCallback,
    languageCode = 'en-US'
  ) {
    if (this.isListening) {
      console.warn('[VoiceService] Listening is already active. Ignoring start.');
      return;
    }

    // Check microphone permissions first
    const hasPermission = await this.requestMicrophonePermission();
    if (!hasPermission) {
      onError('Microphone permission denied. Cannot capture audio.');
      return;
    }

    this.onResultsCallback = onResults;
    this.onErrorCallback = onError;
    this.onStateCallback = onStateChange;
    this.currentLanguage = languageCode;

    try {
      console.log(`[VoiceService] Starting Speech engine with language: ${this.currentLanguage}`);
      this.isListening = true;
      this.setupListeners(); // Refresh bindings
      await Voice.start(this.currentLanguage);
    } catch (error) {
      this.isListening = false;
      console.error('[VoiceService] Exception during start listening:', error);
      const msg = error instanceof Error ? error.message : 'Could not activate Voice engine.';
      this.updateState('error');
      onError(msg);
    }
  }

  /**
   * Stops listening. Note that the speech engine may process remaining audio buffer.
   */
  public async stopListening() {
    if (!this.isListening) {
      return;
    }

    try {
      console.log('[VoiceService] Stopping Voice capture...');
      await Voice.stop();
    } catch (error) {
      console.error('[VoiceService] Exception while stopping voice capture:', error);
    } finally {
      this.isListening = false;
    }
  }

  /**
   * Force cancels the speech recognition and resets the engine.
   */
  public async cancelListening() {
    try {
      console.log('[VoiceService] Cancelling speech session...');
      await Voice.cancel();
    } catch (error) {
      console.error('[VoiceService] Exception while cancelling speech session:', error);
    } finally {
      this.isListening = false;
      this.updateState('idle');
    }
  }

  /**
   * Fully cleans up state and listeners to prevent any memory leakages.
   */
  public async destroy() {
    console.log('[VoiceService] Destroying voice service listeners and state...');
    this.onResultsCallback = null;
    this.onErrorCallback = null;
    this.onStateCallback = null;
    this.isListening = false;

    try {
      await Voice.destroy();
    } catch (error) {
      console.error('[VoiceService] Exception during voice destroy:', error);
    } finally {
      this.cleanupListeners();
      Voice.removeAllListeners();
    }
  }

  /**
   * Check if listening is active.
   */
  public getIsListening(): boolean {
    return this.isListening;
  }
}

export const voiceService = new VoiceService();
