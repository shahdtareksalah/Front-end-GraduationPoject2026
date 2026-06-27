import { mediaDevices, RTCPeerConnection, RTCSessionDescription, MediaStream } from 'react-native-webrtc';

// const FASTAPI_URL = 'http://192.168.1.107:8001';
 const FASTAPI_URL = 'http://192.168.1.66:8001';

const ICE_SERVERS = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

export interface WebRTCSession {
  pc: RTCPeerConnection;
  stream: MediaStream;
  sessionId: string;
}

export async function startWebRTCSession(): Promise<WebRTCSession> {
  const stream = await mediaDevices.getUserMedia({
    audio: false,
    video: {
      facingMode: 'environment',
      width: { ideal: 640 },
      height: { ideal: 480 },
      frameRate: { ideal: 30 },
    },
  });

  const pc = new RTCPeerConnection(ICE_SERVERS);
  stream.getVideoTracks().forEach((track) => {
    pc.addTrack(track, stream);
  });

  const offer = await pc.createOffer({ offerToReceiveVideo: false });
  await pc.setLocalDescription(offer);

  const res = await fetch(`${FASTAPI_URL}/offer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sdp: pc.localDescription!.sdp,
      type: pc.localDescription!.type,
    }),
  });

  if (!res.ok) {
    throw new Error(`WebRTC offer failed: ${res.status}`);
  }

  const answer: { sdp: string; type: string; session_id: string } = await res.json();
  await pc.setRemoteDescription(new RTCSessionDescription(answer));

  return { pc, stream, sessionId: answer.session_id };
}

export function stopWebRTCSession(session: WebRTCSession) {
  session.stream.getTracks().forEach((t) => t.stop());
  session.pc.close();
}