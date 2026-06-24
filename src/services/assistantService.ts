const ASSISTANT_WS_URL = 'wss://refq-rafeeq-ai.hf.space/ws/assistant/';

export type AssistantStatus = 'transcribing' | 'thinking';

export type AssistantAnswer = {
  question: string;
  text: string;
};

export type VerifyRequest = {
  suggested_text: string;
  message: string;
  language_code: string;
};

export type AnswerCallback = (answer: AssistantAnswer) => void;
export type AssistantStatusCallback = (state: AssistantStatus) => void;
export type AssistantErrorCallback = (message: string) => void;
export type VerifyCallback = (req: VerifyRequest) => void;

export class AssistantWebSocketClient {
  private ws: WebSocket | null = null;
  private readonly url: string;

  private onAnswerCb: AnswerCallback | null = null;
  private onStatusCb: AssistantStatusCallback | null = null;
  private onErrorCb: AssistantErrorCallback | null = null;
  private onVerifyCb: VerifyCallback | null = null;

  constructor(url?: string) {
    this.url = url ?? ASSISTANT_WS_URL;
  }

  connect(): void {
    if (this.ws?.readyState === WebSocket.OPEN) return;

    this.ws = new WebSocket(this.url);

    this.ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data as string);
        if (msg.type === 'status') {
          this.onStatusCb?.(msg.state as AssistantStatus);
        } else if (msg.type === 'answer') {
          this.onAnswerCb?.({ question: msg.question ?? '', text: msg.text ?? '' });
        } else if (msg.type === 'verify_request') {
          this.onVerifyCb?.({
            suggested_text: msg.suggested_text ?? '',
            message: msg.message ?? '',
            language_code: msg.language_code ?? 'en',
          });
        } else if (msg.type === 'error') {
          this.onErrorCb?.(msg.message ?? 'Unknown error');
        }
      } catch {
        console.warn('[AssistantWS] Non-JSON message:', event.data);
      }
    };

    this.ws.onerror = () => {
      this.onErrorCb?.('WebSocket connection error');
    };

    this.ws.onclose = () => {
      this.ws = null;
    };
  }

  /**
   * Send a base64-encoded audio clip to the server.
   * The server will transcribe it, query Gemini, and reply via onAnswer.
   */
  sendAudio(base64Audio: string, format = 'm4a'): void {
    if (this.ws?.readyState !== WebSocket.OPEN) {
      this.onErrorCb?.('Assistant not connected');
      return;
    }
    this.ws.send(JSON.stringify({ type: 'audio', data: base64Audio, format }));
  }

  sendBypassVision(text: string): void {
    if (this.ws?.readyState !== WebSocket.OPEN) {
      this.onErrorCb?.('Assistant not connected');
      return;
    }
    this.ws.send(JSON.stringify({ type: 'bypass_whisper_execute_vision', text }));
  }

  disconnect(): void {
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
  }

  onAnswer(cb: AnswerCallback): this { this.onAnswerCb = cb; return this; }
  onStatus(cb: AssistantStatusCallback): this { this.onStatusCb = cb; return this; }
  onError(cb: AssistantErrorCallback): this { this.onErrorCb = cb; return this; }
  onVerifyRequest(cb: VerifyCallback): this { this.onVerifyCb = cb; return this; }
}