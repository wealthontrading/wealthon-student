import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CameraOff,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  MonitorOff,
  MonitorUp,
  PhoneOff,
  RefreshCw,
  ShieldCheck,
  SwitchCamera,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { VideoCallRoomAccess } from '../shared/types';
import {
  fetchVideoCallRoomConfig,
  formatSlotDateReadable,
  formatTime12Hour,
  leaveVideoCallRoom,
  pollVideoCallEvents,
  sendVideoCallSignal,
} from '../lib/videoConferenceApi';

interface VideoConferenceRoomProps {
  roomCode: string;
  role: 'student' | 'mentor' | 'admin';
  onClose: () => void;
  onNotify?: (type: 'success' | 'error' | 'info', message: string) => void;
}

interface PeerMediaMeta {
  displayName: string;
  role: string;
  micOn: boolean;
  camOn: boolean;
  isSharingScreen: boolean;
  cameraStreamId: string | null;
  cameraVideoTrackId: string | null;
  cameraAudioTrackId: string | null;
  screenStreamId: string | null;
  screenVideoTrackId: string | null;
  screenAudioTrackId: string | null;
  hasScreenAudio: boolean;
}

interface SignalEnvelope {
  fromPeerId: string;
  fromRole: string;
  fromName: string;
  type: string;
  payload: unknown;
  _seq?: number;
}

function makePeerId(role: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${role}_${rand}`;
}

function isEmbeddedFrame(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function isIOSBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

function hasDisplayMediaApi(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices) &&
    typeof navigator.mediaDevices.getDisplayMedia === 'function'
  );
}

function isDisplayCapturePolicyError(err: unknown): boolean {
  const name = (err as { name?: string })?.name || '';
  const msg = (err as { message?: string })?.message || '';
  return (
    /display-capture|permissions policy|disallowed by permissions/i.test(msg) ||
    (name === 'NotAllowedError' && isEmbeddedFrame())
  );
}

function describeMediaError(err: unknown, kind: 'camera' | 'mic' | 'screen'): string {
  const name = (err as { name?: string })?.name || '';
  const msg = (err as { message?: string })?.message || '';
  const inIframe = isEmbeddedFrame();

  if (kind === 'screen') {
    if (isDisplayCapturePolicyError(err)) {
      return 'Screen sharing is blocked inside this preview frame. Tap "Open Full Tab" to open in Chrome, Edge, or Safari and share your screen with audio.';
    }
    if (name === 'NotAllowedError' || name === 'AbortError') {
      return 'Screen share permission was cancelled or denied. Click Share again to choose a window or tab.';
    }
    if (name === 'NotSupportedError' || name === 'TypeError') {
      return isIOSBrowser()
        ? 'Apple iPhone/iPad Safari does not support web screen sharing. Use the Flip Camera button to show charts, or join from laptop/Android to share screen.'
        : 'Your browser does not support screen sharing on this page. Try latest Chrome, Edge, or macOS Safari.';
    }
    return `Could not start screen sharing${msg ? `: ${msg}` : '.'}`;
  }

  const label = kind === 'mic' ? 'Microphone' : 'Camera';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    if (inIframe) {
      return `${label} permission was blocked by this preview window. Tap "Open Full Tab" to allow Camera & Microphone directly in your browser.`;
    }
    return isIOSBrowser()
      ? `${label} permission denied. On iPhone/iPad tap AA in Safari address bar → Website Settings → allow Camera & Microphone, then tap Retry.`
      : `${label} permission denied. Click the lock/camera icon in your browser address bar to allow access, then tap Retry.`;
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return `No ${label.toLowerCase()} device was found on this device.`;
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return `${label} is currently in use by another app. Close other video apps and tap Retry.`;
  }
  return `Unable to access ${label.toLowerCase()}${msg ? `: ${msg}` : '.'}`;
}

function VideoSurface({
  stream,
  muted = true,
  mirrored = false,
  fit = 'cover',
  className = '',
  onAutoplayBlocked,
}: {
  stream: MediaStream | null;
  muted?: boolean;
  mirrored?: boolean;
  fit?: 'cover' | 'contain';
  className?: string;
  onAutoplayBlocked?: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.setAttribute('webkit-playsinline', 'true');
    el.setAttribute('playsinline', 'true');
    el.muted = muted;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    if (stream) {
      const p = el.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          if (!muted) onAutoplayBlocked?.();
        });
      }
    }
  }, [stream, muted, onAutoplayBlocked]);

  return (
    <video
      ref={videoRef}
      autoPlay
      playsInline
      muted={muted}
      className={`w-full h-full ${fit === 'contain' ? 'object-contain bg-black' : 'object-cover'} ${
        mirrored ? 'scale-x-[-1]' : ''
      } ${className}`}
    />
  );
}

export function VideoConferenceRoom({
  roomCode,
  role,
  onClose,
  onNotify,
}: VideoConferenceRoomProps) {
  const [roomAccess, setRoomAccess] = useState<VideoCallRoomAccess | null>(null);
  const [loadingRoom, setLoadingRoom] = useState(true);
  const [roomError, setRoomError] = useState<string | null>(null);

  const [phase, setPhase] = useState<'lobby' | 'incall'>('lobby');
  const [permissionState, setPermissionState] = useState<'requesting' | 'granted' | 'partial' | 'denied'>('requesting');
  const [permissionMessage, setPermissionMessage] = useState<string | null>(null);
  const [inlineNotice, setInlineNotice] = useState<string | null>(null);
  const [showOpenTabHint, setShowOpenTabHint] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Local media state
  const [localCamPreviewStream, setLocalCamPreviewStream] = useState<MediaStream | null>(null);
  const [localScreenStream, setLocalScreenStream] = useState<MediaStream | null>(null);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [hasLiveMic, setHasLiveMic] = useState(false);
  const [hasLiveCam, setHasLiveCam] = useState(false);
  const [micLevel, setMicLevel] = useState(0); // 0..1 live microphone meter
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [isSharingScreen, setIsSharingScreen] = useState(false);
  const [screenHasAudio, setScreenHasAudio] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [focusedTile, setFocusedTile] = useState<
    'remote-screen' | 'local-screen' | 'remote-cam' | 'local-cam' | null
  >(null);

  // Remote media state
  const [connectionStatus, setConnectionStatus] = useState<'waiting' | 'connecting' | 'connected' | 'reconnecting'>('waiting');
  const [showSlowConnectHelp, setShowSlowConnectHelp] = useState(false);
  const [remotePeerName, setRemotePeerName] = useState<string | null>(null);
  const [remotePeerRole, setRemotePeerRole] = useState<string | null>(null);
  const [remoteCamVideoStream, setRemoteCamVideoStream] = useState<MediaStream | null>(null);
  const [remoteMicAudioStream, setRemoteMicAudioStream] = useState<MediaStream | null>(null);
  const [remoteScreenVideoStream, setRemoteScreenVideoStream] = useState<MediaStream | null>(null);
  const [remoteScreenAudioStream, setRemoteScreenAudioStream] = useState<MediaStream | null>(null);
  const [remoteMeta, setRemoteMeta] = useState<PeerMediaMeta | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  // Refs for WebRTC & dual-transport signaling (no stale closures!)
  const containerRef = useRef<HTMLDivElement | null>(null);
  const remoteMicAudioRef = useRef<HTMLAudioElement | null>(null);
  const remoteScreenAudioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const micMeterRafRef = useRef<number | null>(null);
  const micMeterCtxRef = useRef<AudioContext | null>(null);

  const myPeerIdRef = useRef<string>(makePeerId(role));
  const remotePeerIdRef = useRef<string | null>(null);
  const remotePeerNameRef = useRef<string | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const esRef = useRef<EventSource | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const sseWatchdogRef = useRef<number | null>(null);
  const sseConnectedRef = useRef(false);
  const lastSeqRef = useRef(0);
  const seenSeqsRef = useRef<Set<number>>(new Set());

  const localCamRef = useRef<MediaStream | null>(null);
  const localScreenRef = useRef<MediaStream | null>(null);
  const camVideoTransceiverRef = useRef<RTCRtpTransceiver | null>(null);
  const camAudioTransceiverRef = useRef<RTCRtpTransceiver | null>(null);
  const screenSendersRef = useRef<RTCRtpSender[]>([]);

  // Track-level remote registry with stable stream track IDs (prevents audio dropouts & flicker!)
  const remoteTracksByIdRef = useRef<Map<string, MediaStreamTrack>>(new Map());
  const remoteStreamByTrackIdRef = useRef<Map<string, string>>(new Map());
  const remoteMetaRef = useRef<PeerMediaMeta | null>(null);
  const activeRemoteTrackIdsRef = useRef({
    camVideo: '' as string,
    camAudio: '' as string,
    scrVideo: '' as string,
    scrAudio: '' as string,
  });

  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const makingOfferRef = useRef(false);
  const ignoreOfferRef = useRef(false);
  const isPoliteRef = useRef<boolean>(role === 'student');
  const renegotiateTimerRef = useRef<number | null>(null);
  const renegotiationPendingRef = useRef(false);
  const renegotiateRetriesRef = useRef(0);

  const roomAccessRef = useRef<VideoCallRoomAccess | null>(null);
  const signalingTokenRef = useRef<string | undefined>(undefined);
  const micOnRef = useRef(true);
  const camOnRef = useRef(true);
  const isSharingRef = useRef(false);
  const screenAudioRef = useRef(false);
  const callStartedRef = useRef(false);
  const facingModeRef = useRef<'user' | 'environment'>('user');

  const canDisplayMedia = hasDisplayMediaApi();
  const inIframe = isEmbeddedFrame();
  const isIOS = isIOSBrowser();
  const isMobile =
    typeof navigator !== 'undefined' && /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || '');

  useEffect(() => {
    roomAccessRef.current = roomAccess;
    signalingTokenRef.current = roomAccess?.signalingToken;
  }, [roomAccess]);

  useEffect(() => {
    facingModeRef.current = facingMode;
  }, [facingMode]);

  useEffect(() => {
    if (connectionStatus === 'connecting' || connectionStatus === 'reconnecting') {
      const t = window.setTimeout(() => setShowSlowConnectHelp(true), 8000);
      return () => window.clearTimeout(t);
    }
    setShowSlowConnectHelp(false);
  }, [connectionStatus]);

  const showError = useCallback(
    (msg: string, suggestFullTab = false) => {
      setInlineNotice(msg);
      if (suggestFullTab) setShowOpenTabHint(true);
      onNotify?.('error', msg);
    },
    [onNotify]
  );

  // Start lightweight local microphone level meter so user can see voice is live
  const startMicLevelMeter = useCallback((stream: MediaStream | null) => {
    if (micMeterRafRef.current !== null) {
      cancelAnimationFrame(micMeterRafRef.current);
      micMeterRafRef.current = null;
    }
    if (micMeterCtxRef.current) {
      try {
        void micMeterCtxRef.current.close();
      } catch {
        // ignore
      }
      micMeterCtxRef.current = null;
    }

    const audioTrack = stream?.getAudioTracks().find((t) => t.readyState === 'live');
    if (!audioTrack) {
      setMicLevel(0);
      return;
    }

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      micMeterCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(new MediaStream([audioTrack]));
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        if (micMeterCtxRef.current !== ctx) return;
        if (!micOnRef.current) {
          setMicLevel(0);
        } else {
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i += 1) sum += data[i];
          const avg = sum / data.length;
          setMicLevel(Math.min(1, avg / 55));
        }
        micMeterRafRef.current = requestAnimationFrame(tick);
      };
      micMeterRafRef.current = requestAnimationFrame(tick);
    } catch {
      // ignore unsupported AudioContext
    }
  }, []);

  // Sync local preview stream with live video track (stable track check)
  const refreshLocalPreview = useCallback(() => {
    const cam = localCamRef.current;
    const liveAudio = cam?.getAudioTracks().find((t) => t.readyState === 'live') || null;
    const liveVideo = cam?.getVideoTracks().find((t) => t.readyState === 'live') || null;
    setHasLiveMic(Boolean(liveAudio));
    setHasLiveCam(Boolean(liveVideo));
    setLocalCamPreviewStream((prev) => {
      const prevId = prev?.getVideoTracks()[0]?.id || '';
      const nextId = liveVideo?.id || '';
      if (prevId === nextId) return prev;
      return liveVideo ? new MediaStream([liveVideo]) : null;
    });
    startMicLevelMeter(cam);
  }, [startMicLevelMeter]);

  // Recompute remote cam/mic/screen streams reliably WITHOUT tearing down unchanged tracks!
  const syncRemoteStreams = useCallback(() => {
    const tracksMap = remoteTracksByIdRef.current;
    const streamOfTrack = remoteStreamByTrackIdRef.current;
    const meta = remoteMetaRef.current;

    for (const [id, t] of tracksMap.entries()) {
      if (t.readyState === 'ended') {
        tracksMap.delete(id);
        streamOfTrack.delete(id);
      }
    }

    const liveTracks = Array.from(tracksMap.values());
    let camVideo: MediaStreamTrack | null = null;
    let camAudio: MediaStreamTrack | null = null;
    let scrVideo: MediaStreamTrack | null = null;
    let scrAudio: MediaStreamTrack | null = null;

    if (liveTracks.length > 0) {
      if (meta) {
        if (meta.cameraVideoTrackId && tracksMap.has(meta.cameraVideoTrackId)) {
          camVideo = tracksMap.get(meta.cameraVideoTrackId) || null;
        }
        if (meta.cameraAudioTrackId && tracksMap.has(meta.cameraAudioTrackId)) {
          camAudio = tracksMap.get(meta.cameraAudioTrackId) || null;
        }
        if (meta.isSharingScreen) {
          if (meta.screenVideoTrackId && tracksMap.has(meta.screenVideoTrackId)) {
            scrVideo = tracksMap.get(meta.screenVideoTrackId) || null;
          }
          if (meta.screenAudioTrackId && tracksMap.has(meta.screenAudioTrackId)) {
            scrAudio = tracksMap.get(meta.screenAudioTrackId) || null;
          }
        }

        // Secondary match by stream ID
        if (!camVideo && meta.cameraStreamId) {
          camVideo =
            liveTracks.find(
              (t) => t.kind === 'video' && streamOfTrack.get(t.id) === meta.cameraStreamId
            ) || null;
        }
        if (!camAudio && meta.cameraStreamId) {
          camAudio =
            liveTracks.find(
              (t) => t.kind === 'audio' && streamOfTrack.get(t.id) === meta.cameraStreamId
            ) || null;
        }
        if (!scrVideo && meta.isSharingScreen && meta.screenStreamId) {
          scrVideo =
            liveTracks.find(
              (t) => t.kind === 'video' && streamOfTrack.get(t.id) === meta.screenStreamId
            ) || null;
        }
        if (!scrAudio && meta.isSharingScreen && meta.screenStreamId) {
          scrAudio =
            liveTracks.find(
              (t) => t.kind === 'audio' && streamOfTrack.get(t.id) === meta.screenStreamId
            ) || null;
        }
      }

      const videoTracks = liveTracks.filter((t) => t.kind === 'video');
      const audioTracks = liveTracks.filter((t) => t.kind === 'audio');

      // Fallback for video tracks (even when peer has camera OFF or media-state hasn't arrived yet!)
      if (!camVideo && videoTracks.length > 0) {
        const candidate = videoTracks.find((t) => t.id !== scrVideo?.id);
        if (
          candidate &&
          (!meta ||
            meta.cameraVideoTrackId === candidate.id ||
            (meta.cameraVideoTrackId === null && !meta.isSharingScreen))
        ) {
          camVideo = candidate;
        }
      }

      // Detect screen video even when camera is OFF (videoTracks.length === 1) or metadata is slightly delayed!
      if (!scrVideo) {
        const remainingVideos = videoTracks.filter((t) => t.id !== camVideo?.id);
        if (remainingVideos.length > 0 && (!meta || meta.isSharingScreen)) {
          scrVideo = remainingVideos[remainingVideos.length - 1];
        } else if (meta?.isSharingScreen && !camVideo && videoTracks.length > 0) {
          scrVideo = videoTracks[videoTracks.length - 1];
        }
      }

      // Fallback for mic audio: ALWAYS prioritize grabbing a live audio track so voice is NEVER dropped!
      if (!camAudio && audioTracks.length > 0) {
        camAudio = audioTracks.find((t) => t.id !== scrAudio?.id) || audioTracks[0];
      }

      // Fallback for screen audio when sharing screen
      if (!scrAudio && meta?.isSharingScreen && audioTracks.length >= 2) {
        scrAudio = audioTracks.find((t) => t.id !== camAudio?.id) || null;
      }
    }

    const nextIds = {
      camVideo: camVideo?.id || '',
      camAudio: camAudio?.id || '',
      scrVideo: scrVideo?.id || '',
      scrAudio: scrAudio?.id || '',
    };
    const prevIds = activeRemoteTrackIdsRef.current;

    if (prevIds.camVideo !== nextIds.camVideo) {
      prevIds.camVideo = nextIds.camVideo;
      setRemoteCamVideoStream(camVideo ? new MediaStream([camVideo]) : null);
    }
    if (prevIds.camAudio !== nextIds.camAudio) {
      prevIds.camAudio = nextIds.camAudio;
      setRemoteMicAudioStream(camAudio ? new MediaStream([camAudio]) : null);
    }
    if (prevIds.scrVideo !== nextIds.scrVideo) {
      prevIds.scrVideo = nextIds.scrVideo;
      setRemoteScreenVideoStream(scrVideo ? new MediaStream([scrVideo]) : null);
    }
    if (prevIds.scrAudio !== nextIds.scrAudio) {
      prevIds.scrAudio = nextIds.scrAudio;
      setRemoteScreenAudioStream(scrAudio ? new MediaStream([scrAudio]) : null);
    }
  }, []);

  // Attach persistent remote audio tracks — NEVER clear srcObject on mute (fixes Safari audio loss!)
  useEffect(() => {
    const el = remoteMicAudioRef.current;
    if (!el) return;
    if (el.srcObject !== remoteMicAudioStream) {
      el.srcObject = remoteMicAudioStream;
    }
    el.muted = speakerMuted;
    el.volume = speakerMuted ? 0 : 1;
    if (remoteMicAudioStream && !speakerMuted) {
      const p = el.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => setAutoplayBlocked(true));
      }
    }
  }, [remoteMicAudioStream, speakerMuted]);

  useEffect(() => {
    const el = remoteScreenAudioRef.current;
    if (!el) return;
    if (el.srcObject !== remoteScreenAudioStream) {
      el.srcObject = remoteScreenAudioStream;
    }
    el.muted = speakerMuted;
    el.volume = speakerMuted ? 0 : 1;
    if (remoteScreenAudioStream && !speakerMuted) {
      const p = el.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => setAutoplayBlocked(true));
      }
    }
  }, [remoteScreenAudioStream, speakerMuted]);

  // Safari / iOS audio unlock inside direct user click
  const unlockSafariAudio = useCallback(
    (forceUnmute = false) => {
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          if (!audioCtxRef.current) audioCtxRef.current = new AudioCtx();
          if (audioCtxRef.current.state === 'suspended') {
            void audioCtxRef.current.resume();
          }
        }
      } catch {
        // ignore
      }
      const allowPlay = forceUnmute || !speakerMuted;
      const audioEls = [remoteMicAudioRef.current, remoteScreenAudioRef.current];
      for (const el of audioEls) {
        if (!el) continue;
        el.muted = !allowPlay;
        el.volume = allowPlay ? 1 : 0;
        if (el.srcObject && allowPlay) {
          const p = el.play();
          if (p && typeof p.catch === 'function') {
            p.catch(() => setAutoplayBlocked(true));
          }
        }
      }
      if (allowPlay) setAutoplayBlocked(false);
    },
    [speakerMuted]
  );

  const sendSignalSafe = useCallback(
    async (
      type: 'offer' | 'answer' | 'ice-candidate' | 'media-state' | 'ready' | 'ping',
      payload?: unknown,
      targetPeerId?: string
    ) => {
      try {
        await sendVideoCallSignal(
          roomCode,
          role,
          {
            fromPeerId: myPeerIdRef.current,
            targetPeerId: targetPeerId ?? (remotePeerIdRef.current || undefined),
            type,
            payload,
          },
          signalingTokenRef.current
        );
      } catch {
        // ignore transient network failure; polling & ICE restart will recover
      }
    },
    [role, roomCode]
  );

  const broadcastMediaState = useCallback(async () => {
    if (!callStartedRef.current) return;
    const access = roomAccessRef.current;
    if (!access) return;

    const cam = localCamRef.current;
    const scr = localScreenRef.current;
    const camVideoTrack = cam?.getVideoTracks().find((t) => t.readyState === 'live') || null;
    const camAudioTrack = cam?.getAudioTracks().find((t) => t.readyState === 'live') || null;
    const scrVideoTrack =
      isSharingRef.current ? scr?.getVideoTracks().find((t) => t.readyState === 'live') || null : null;
    const scrAudioTrack =
      isSharingRef.current ? scr?.getAudioTracks().find((t) => t.readyState === 'live') || null : null;

    const payload: PeerMediaMeta = {
      displayName: access.displayName,
      role: access.role,
      micOn: Boolean(camAudioTrack && micOnRef.current),
      camOn: Boolean(camVideoTrack && camOnRef.current),
      isSharingScreen: Boolean(isSharingRef.current && scrVideoTrack),
      cameraStreamId: cam?.id || null,
      cameraVideoTrackId: camVideoTrack?.id || null,
      cameraAudioTrackId: camAudioTrack?.id || null,
      screenStreamId: isSharingRef.current && scr ? scr.id : null,
      screenVideoTrackId: scrVideoTrack?.id || null,
      screenAudioTrackId: scrAudioTrack?.id || null,
      hasScreenAudio: Boolean(scrAudioTrack && screenAudioRef.current),
    };

    await sendSignalSafe('media-state', payload);
  }, [sendSignalSafe]);

  const sendOfferNow = useCallback(
    async (iceRestart = false) => {
      const pc = pcRef.current;
      const targetPeerId = remotePeerIdRef.current;
      if (!pc || !targetPeerId || pc.signalingState === 'closed') {
        renegotiationPendingRef.current = false;
        renegotiateRetriesRef.current = 0;
        return;
      }
      if (makingOfferRef.current || pc.signalingState !== 'stable') {
        renegotiationPendingRef.current = true;
        if (renegotiateRetriesRef.current < 12) {
          renegotiateRetriesRef.current += 1;
          if (renegotiateTimerRef.current !== null) {
            window.clearTimeout(renegotiateTimerRef.current);
          }
          renegotiateTimerRef.current = window.setTimeout(() => {
            renegotiateTimerRef.current = null;
            void sendOfferNow(iceRestart);
          }, 220);
        }
        return;
      }
      try {
        makingOfferRef.current = true;
        renegotiationPendingRef.current = false;
        // Explicit createOffer + setLocalDescription works on 100% of browsers (incl. older Safari/iOS WebView!)
        const offer = await pc.createOffer(iceRestart ? { iceRestart: true } : undefined);
        await pc.setLocalDescription(offer);
        if (pc.localDescription) {
          await sendSignalSafe('offer', pc.localDescription, targetPeerId);
        }
        renegotiateRetriesRef.current = 0;
      } catch {
        if (renegotiateRetriesRef.current < 6) {
          renegotiationPendingRef.current = true;
          renegotiateRetriesRef.current += 1;
          if (renegotiateTimerRef.current !== null) {
            window.clearTimeout(renegotiateTimerRef.current);
          }
          renegotiateTimerRef.current = window.setTimeout(() => {
            renegotiateTimerRef.current = null;
            void sendOfferNow(iceRestart);
          }, 280);
        }
      } finally {
        makingOfferRef.current = false;
      }
    },
    [sendSignalSafe]
  );

  const scheduleRenegotiation = useCallback(
    (iceRestart = false) => {
      renegotiationPendingRef.current = true;
      renegotiateRetriesRef.current = 0;
      if (renegotiateTimerRef.current !== null) {
        window.clearTimeout(renegotiateTimerRef.current);
      }
      renegotiateTimerRef.current = window.setTimeout(() => {
        renegotiateTimerRef.current = null;
        void sendOfferNow(iceRestart);
      }, 90);
    },
    [sendOfferNow]
  );

  // 1. Load authorized room config (+ HMAC signaling token for cookie-free iframe/Safari auth!)
  useEffect(() => {
    let active = true;
    setLoadingRoom(true);
    setRoomError(null);
    fetchVideoCallRoomConfig(roomCode, role)
      .then((res) => {
        if (!active) return;
        setRoomAccess(res.room);
      })
      .catch((err) => {
        if (!active) return;
        setRoomError(err instanceof Error ? err.message : 'Unable to load video call room.');
      })
      .finally(() => {
        if (active) setLoadingRoom(false);
      });
    return () => {
      active = false;
    };
  }, [roomCode, role]);

  // Helper to push a newly acquired local track into the active transceiver sender
  const replaceOrAddLocalTrack = useCallback(
    async (kind: 'audio' | 'video', track: MediaStreamTrack, stream: MediaStream) => {
      const pc = pcRef.current;
      if (!pc || pc.signalingState === 'closed') return;
      const trRef = kind === 'audio' ? camAudioTransceiverRef : camVideoTransceiverRef;
      const tr = trRef.current;
      if (tr && tr.sender) {
        try {
          tr.direction = 'sendrecv';
        } catch {
          // ignore
        }
        await tr.sender.replaceTrack(track);
        scheduleRenegotiation();
      } else {
        const addedTr = pc.addTransceiver(track, {
          direction: 'sendrecv',
          streams: [stream],
        });
        trRef.current = addedTr;
        scheduleRenegotiation();
      }
    },
    [scheduleRenegotiation]
  );

  // 2. Request camera & microphone permissions immediately on open
  const requestMediaPermissions = useCallback(
    async (preferredFacing: 'user' | 'environment' = 'user') => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setPermissionState('denied');
        setShowOpenTabHint(inIframe);
        setPermissionMessage(
          'Camera and microphone require HTTPS and a modern browser (Chrome, Edge, or Safari).'
        );
        return null;
      }

      setPermissionState('requesting');
      setPermissionMessage(null);
      setInlineNotice(null);

      const stopOld = (s: MediaStream | null) => {
        s?.getTracks().forEach((t) => t.stop());
      };

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: preferredFacing,
              width: { ideal: 1280, max: 1920 },
              height: { ideal: 720, max: 1080 },
            },
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: preferredFacing },
            audio: true,
          });
        }

        stopOld(localCamRef.current);
        localCamRef.current = stream;
        const aTrack = stream.getAudioTracks()[0] || null;
        const vTrack = stream.getVideoTracks()[0] || null;
        micOnRef.current = Boolean(aTrack);
        camOnRef.current = Boolean(vTrack);
        setMicOn(Boolean(aTrack));
        setCamOn(Boolean(vTrack));
        refreshLocalPreview();
        setPermissionState('granted');
        setShowOpenTabHint(false);

        if (pcRef.current && pcRef.current.signalingState !== 'closed') {
          if (aTrack) await replaceOrAddLocalTrack('audio', aTrack, stream);
          if (vTrack) await replaceOrAddLocalTrack('video', vTrack, stream);
          void broadcastMediaState();
        }
        return stream;
      } catch (bothErr) {
        try {
          const audioOnly = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
            video: false,
          });
          stopOld(localCamRef.current);
          localCamRef.current = audioOnly;
          micOnRef.current = true;
          camOnRef.current = false;
          setMicOn(true);
          setCamOn(false);
          refreshLocalPreview();
          setPermissionState('partial');
          setPermissionMessage(
            'Microphone is ready! Camera could not be opened — you can still hear and talk, or tap Video On anytime.'
          );
          const aTrack = audioOnly.getAudioTracks()[0];
          if (aTrack && pcRef.current && pcRef.current.signalingState !== 'closed') {
            await replaceOrAddLocalTrack('audio', aTrack, audioOnly);
            void broadcastMediaState();
          }
          return audioOnly;
        } catch {
          try {
            const videoOnly = await navigator.mediaDevices.getUserMedia({
              video: { facingMode: preferredFacing },
              audio: false,
            });
            stopOld(localCamRef.current);
            localCamRef.current = videoOnly;
            micOnRef.current = false;
            camOnRef.current = true;
            setMicOn(false);
            setCamOn(true);
            refreshLocalPreview();
            setPermissionState('partial');
            setPermissionMessage(
              'Camera is ready! Microphone could not be opened — tap Unmute anytime to retry.'
            );
            const vTrack = videoOnly.getVideoTracks()[0];
            if (vTrack && pcRef.current && pcRef.current.signalingState !== 'closed') {
              await replaceOrAddLocalTrack('video', vTrack, videoOnly);
              void broadcastMediaState();
            }
            return videoOnly;
          } catch {
            micOnRef.current = false;
            camOnRef.current = false;
            setMicOn(false);
            setCamOn(false);
            refreshLocalPreview();
            setPermissionState('denied');
            setShowOpenTabHint(inIframe);
            setPermissionMessage(describeMediaError(bothErr, 'camera'));
            return null;
          }
        }
      }
    },
    [broadcastMediaState, inIframe, refreshLocalPreview, replaceOrAddLocalTrack]
  );

  useEffect(() => {
    if (!roomAccess) return;
    void requestMediaPermissions('user');
  }, [roomAccess, requestMediaPermissions]);

  const cleanupPeerConnection = useCallback(() => {
    if (renegotiateTimerRef.current !== null) {
      window.clearTimeout(renegotiateTimerRef.current);
      renegotiateTimerRef.current = null;
    }
    try {
      pcRef.current?.close();
    } catch {
      // ignore
    }
    pcRef.current = null;
    camVideoTransceiverRef.current = null;
    camAudioTransceiverRef.current = null;
    screenSendersRef.current = [];
    pendingIceRef.current = [];
    makingOfferRef.current = false;
    ignoreOfferRef.current = false;
    renegotiationPendingRef.current = false;
    renegotiateRetriesRef.current = 0;
    remoteTracksByIdRef.current.clear();
    remoteStreamByTrackIdRef.current.clear();
    activeRemoteTrackIdsRef.current = {
      camVideo: '',
      camAudio: '',
      scrVideo: '',
      scrAudio: '',
    };
    setRemoteCamVideoStream(null);
    setRemoteMicAudioStream(null);
    setRemoteScreenVideoStream(null);
    setRemoteScreenAudioStream(null);
  }, []);

  const stopSignalingTransports = useCallback(() => {
    if (sseWatchdogRef.current !== null) {
      window.clearTimeout(sseWatchdogRef.current);
      sseWatchdogRef.current = null;
    }
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    sseConnectedRef.current = false;
    try {
      esRef.current?.close();
    } catch {
      // ignore
    }
    esRef.current = null;
  }, []);

  const teardownAll = useCallback(() => {
    callStartedRef.current = false;
    stopSignalingTransports();
    cleanupPeerConnection();
    if (micMeterRafRef.current !== null) {
      cancelAnimationFrame(micMeterRafRef.current);
      micMeterRafRef.current = null;
    }
    if (micMeterCtxRef.current) {
      try {
        void micMeterCtxRef.current.close();
      } catch {
        // ignore
      }
      micMeterCtxRef.current = null;
    }
    localScreenRef.current?.getTracks().forEach((t) => t.stop());
    localScreenRef.current = null;
    localCamRef.current?.getTracks().forEach((t) => t.stop());
    localCamRef.current = null;
    if (audioCtxRef.current) {
      try {
        void audioCtxRef.current.close();
      } catch {
        // ignore
      }
      audioCtxRef.current = null;
    }
    void leaveVideoCallRoom(roomCode, role, myPeerIdRef.current, signalingTokenRef.current);
  }, [cleanupPeerConnection, role, roomCode, stopSignalingTransports]);

  useEffect(() => {
    return () => {
      teardownAll();
    };
  }, [teardownAll]);

  // Call timer
  useEffect(() => {
    if (phase !== 'incall') return;
    const id = window.setInterval(() => setElapsedSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [phase]);

  // Always attach sendrecv audio & video transceivers so even a mic-less/cam-less device can receive audio & video!
  const attachLocalTracksToPc = useCallback((pc: RTCPeerConnection) => {
    screenSendersRef.current = [];
    const cam = localCamRef.current;
    const audioTrack = cam?.getAudioTracks().find((t) => t.readyState === 'live') || null;
    const videoTrack = cam?.getVideoTracks().find((t) => t.readyState === 'live') || null;

    if (audioTrack && cam) {
      camAudioTransceiverRef.current = pc.addTransceiver(audioTrack, {
        direction: 'sendrecv',
        streams: [cam],
      });
    } else {
      camAudioTransceiverRef.current = pc.addTransceiver('audio', {
        direction: 'sendrecv',
      });
    }

    if (videoTrack && cam) {
      camVideoTransceiverRef.current = pc.addTransceiver(videoTrack, {
        direction: 'sendrecv',
        streams: [cam],
      });
    } else {
      camVideoTransceiverRef.current = pc.addTransceiver('video', {
        direction: 'sendrecv',
      });
    }

    const scr = localScreenRef.current;
    if (scr && isSharingRef.current) {
      for (const track of scr.getTracks()) {
        if (track.readyState !== 'live') continue;
        if (pc.getSenders().some((s) => s.track?.id === track.id)) continue;
        screenSendersRef.current.push(pc.addTrack(track, scr));
      }
    }
  }, []);

  const createPeerConnection = useCallback(
    (targetPeerId: string): RTCPeerConnection => {
      cleanupPeerConnection();
      remotePeerIdRef.current = targetPeerId;
      isPoliteRef.current = myPeerIdRef.current < targetPeerId;

      const iceServers = roomAccessRef.current?.iceServers || [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:stun2.l.google.com:19302' },
        { urls: 'stun:stun.cloudflare.com:3478' },
        { urls: 'stun:global.stun.twilio.com:3478' },
      ];
      const pc = new RTCPeerConnection({
        iceServers,
        iceCandidatePoolSize: 6,
        bundlePolicy: 'max-bundle',
        rtcpMuxPolicy: 'require',
      });
      pcRef.current = pc;

      pc.onicecandidate = (event) => {
        if (!event.candidate) return;
        void sendSignalSafe('ice-candidate', event.candidate.toJSON(), targetPeerId);
      };

      pc.ontrack = (event) => {
        const track = event.track;
        remoteTracksByIdRef.current.set(track.id, track);
        const stream = event.streams?.[0];
        if (stream) {
          remoteStreamByTrackIdRef.current.set(track.id, stream.id);
        }
        track.onended = () => {
          remoteTracksByIdRef.current.delete(track.id);
          remoteStreamByTrackIdRef.current.delete(track.id);
          syncRemoteStreams();
        };
        track.onunmute = () => {
          syncRemoteStreams();
          // Ensure audio playback resumes cleanly on Safari when remote track unmutes
          if (track.kind === 'audio' && !speakerMuted) {
            const el = remoteMicAudioRef.current;
            if (el && el.srcObject) {
              const p = el.play();
              if (p && typeof p.catch === 'function') p.catch(() => setAutoplayBlocked(true));
            }
          }
        };
        syncRemoteStreams();
      };

      pc.onconnectionstatechange = () => {
        const state = pc.connectionState;
        if (state === 'connected') {
          setConnectionStatus('connected');
          setShowSlowConnectHelp(false);
          void broadcastMediaState();
        } else if (state === 'connecting' || state === 'new') {
          setConnectionStatus('connecting');
        } else if (state === 'disconnected') {
          setConnectionStatus('reconnecting');
        } else if (state === 'failed') {
          setConnectionStatus('reconnecting');
          scheduleRenegotiation(true);
        } else if (state === 'closed') {
          setConnectionStatus('waiting');
        }
      };

      pc.oniceconnectionstatechange = () => {
        const state = pc.iceConnectionState;
        if (state === 'connected' || state === 'completed') {
          setConnectionStatus('connected');
          setShowSlowConnectHelp(false);
          void broadcastMediaState();
        } else if (state === 'failed') {
          setConnectionStatus('reconnecting');
          scheduleRenegotiation(true);
        }
      };

      pc.onnegotiationneeded = () => {
        scheduleRenegotiation();
      };

      attachLocalTracksToPc(pc);
      return pc;
    },
    [
      attachLocalTracksToPc,
      broadcastMediaState,
      cleanupPeerConnection,
      scheduleRenegotiation,
      sendSignalSafe,
      speakerMuted,
      syncRemoteStreams,
    ]
  );

  // Unified handler for signaling events from BOTH SSE and HTTP polling (deduplicated by seq!)
  const processRoomEvent = useCallback(
    async (eventName: string, rawData: unknown, seq?: number) => {
      if (seq && seq > 0) {
        if (seenSeqsRef.current.has(seq)) return;
        seenSeqsRef.current.add(seq);
        if (seq > lastSeqRef.current) lastSeqRef.current = seq;
        if (seenSeqsRef.current.size > 400) {
          const sorted = Array.from(seenSeqsRef.current).sort((a, b) => a - b);
          seenSeqsRef.current = new Set(sorted.slice(-200));
        }
      }

      const myId = myPeerIdRef.current;

      if (eventName === 'peer-joined') {
        const data = rawData as { peerId: string; role: string; displayName: string };
        if (!data || data.peerId === myId) return;
        remotePeerNameRef.current = data.displayName;
        setRemotePeerName(data.displayName);
        setRemotePeerRole(data.role);
        setConnectionStatus('connecting');
        createPeerConnection(data.peerId);
        void broadcastMediaState();
        scheduleRenegotiation();
        onNotify?.('info', `${data.displayName} joined the video call.`);
        return;
      }

      if (eventName === 'peer-left') {
        const data = rawData as { peerId: string };
        if (data && remotePeerIdRef.current === data.peerId) {
          cleanupPeerConnection();
          remotePeerIdRef.current = null;
          remotePeerNameRef.current = null;
          remoteMetaRef.current = null;
          setRemoteMeta(null);
          setRemotePeerName(null);
          setRemotePeerRole(null);
          setConnectionStatus('waiting');
          onNotify?.('info', 'The other participant left the call.');
        }
        return;
      }

      if (eventName === 'signal') {
        const env = rawData as SignalEnvelope;
        if (!env || env.fromPeerId === myId) return;

        if (!remotePeerNameRef.current && env.fromName) {
          remotePeerNameRef.current = env.fromName;
          setRemotePeerName(env.fromName);
          setRemotePeerRole(env.fromRole);
        }

        if (env.type === 'media-state' && env.payload && typeof env.payload === 'object') {
          const meta = env.payload as PeerMediaMeta;
          remoteMetaRef.current = meta;
          setRemoteMeta(meta);
          remotePeerNameRef.current = meta.displayName || env.fromName;
          setRemotePeerName(meta.displayName || env.fromName);
          setRemotePeerRole(meta.role || env.fromRole);
          syncRemoteStreams();
          return;
        }

        let pc = pcRef.current;
        if (!pc || remotePeerIdRef.current !== env.fromPeerId) {
          pc = createPeerConnection(env.fromPeerId);
        }

        if (env.type === 'offer' || env.type === 'answer') {
          const desc = env.payload as RTCSessionDescriptionInit;
          const offerCollision =
            env.type === 'offer' && (makingOfferRef.current || pc.signalingState !== 'stable');

          ignoreOfferRef.current = !isPoliteRef.current && offerCollision;
          if (ignoreOfferRef.current) return;

          // CRITICAL: Sequential await (NOT Promise.all) so Safari never throws InvalidStateError!
          if (offerCollision && isPoliteRef.current && pc.signalingState !== 'stable') {
            try {
              await pc.setLocalDescription({ type: 'rollback' });
            } catch {
              // ignore if browser already rolled back
            }
          }
          await pc.setRemoteDescription(new RTCSessionDescription(desc));

          while (pendingIceRef.current.length > 0) {
            const candidate = pendingIceRef.current.shift();
            if (candidate) {
              try {
                await pc.addIceCandidate(new RTCIceCandidate(candidate));
              } catch {
                // ignore stale candidate
              }
            }
          }

          if (env.type === 'offer') {
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            if (pc.localDescription) {
              await sendSignalSafe('answer', pc.localDescription, env.fromPeerId);
            }
          }
          syncRemoteStreams();
          void broadcastMediaState();
          if (renegotiationPendingRef.current && pc.signalingState === 'stable') {
            scheduleRenegotiation();
          }
        } else if (env.type === 'ice-candidate' && env.payload) {
          const candidate = env.payload as RTCIceCandidateInit;
          if (pc.remoteDescription && pc.remoteDescription.type) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(candidate));
            } catch {
              // ignore transient ICE failure
            }
          } else {
            pendingIceRef.current.push(candidate);
          }
        }
      }
    },
    [
      broadcastMediaState,
      cleanupPeerConnection,
      createPeerConnection,
      onNotify,
      scheduleRenegotiation,
      sendSignalSafe,
      syncRemoteStreams,
    ]
  );

  // Start HTTP polling fallback automatically whenever SSE is unavailable or slow
  const startPollingFallback = useCallback(() => {
    if (pollTimerRef.current !== null || !callStartedRef.current) return;

    const runPoll = async () => {
      if (!callStartedRef.current) return;
      try {
        const res = await pollVideoCallEvents(
          roomCode,
          role,
          myPeerIdRef.current,
          lastSeqRef.current,
          signalingTokenRef.current
        );
        // Handle peer discovery if we haven't connected to anyone yet
        if (!remotePeerIdRef.current && res.peers && res.peers.length > 0) {
          const target = res.peers[res.peers.length - 1];
          remotePeerNameRef.current = target.displayName;
          setRemotePeerName(target.displayName);
          setRemotePeerRole(target.role);
          setConnectionStatus('connecting');
          createPeerConnection(target.peerId);
          void broadcastMediaState();
          scheduleRenegotiation();
        }
        if (res.events && res.events.length > 0) {
          for (const ev of res.events) {
            await processRoomEvent(ev.event, ev.data, ev.seq);
          }
        }
      } catch {
        // retry on next tick
      }
    };

    void runPoll();
    pollTimerRef.current = window.setInterval(() => {
      void runPoll();
    }, 650);
  }, [broadcastMediaState, createPeerConnection, processRoomEvent, role, roomCode, scheduleRenegotiation]);

  const startSignaling = useCallback(() => {
    stopSignalingTransports();
    const myId = myPeerIdRef.current;
    const sig = signalingTokenRef.current;
    const params = new URLSearchParams({ peerId: myId, asRole: role });
    if (sig) params.set('sig', sig);
    const sseUrl = `/api/video-call/rooms/${encodeURIComponent(roomCode)}/events?${params.toString()}`;

    const es = new EventSource(sseUrl, { withCredentials: true });
    esRef.current = es;

    // Watchdog: if SSE doesn't connect within 1.5s (e.g. proxy buffering / Safari ITP), launch polling too!
    sseWatchdogRef.current = window.setTimeout(() => {
      if (!sseConnectedRef.current && callStartedRef.current) {
        startPollingFallback();
      }
    }, 1500);

    es.addEventListener('connected', (evt) => {
      sseConnectedRef.current = true;
      try {
        const data = JSON.parse((evt as MessageEvent).data) as {
          peers: Array<{ peerId: string; role: string; displayName: string }>;
          currentSeq?: number;
        };
        if (typeof data.currentSeq === 'number' && data.currentSeq > lastSeqRef.current) {
          lastSeqRef.current = data.currentSeq;
        }
        const others = (data.peers || []).filter((p) => p.peerId !== myId);
        if (others.length > 0) {
          const target = others[others.length - 1];
          remotePeerNameRef.current = target.displayName;
          setRemotePeerName(target.displayName);
          setRemotePeerRole(target.role);
          setConnectionStatus('connecting');
          createPeerConnection(target.peerId);
          void broadcastMediaState();
          scheduleRenegotiation();
        }
      } catch {
        // ignore parse error
      }
    });

    es.addEventListener('peer-joined', (evt) => {
      try {
        const data = JSON.parse((evt as MessageEvent).data) as Record<string, unknown>;
        void processRoomEvent('peer-joined', data, Number(data._seq || 0) || undefined);
      } catch {
        // ignore
      }
    });

    es.addEventListener('peer-left', (evt) => {
      try {
        const data = JSON.parse((evt as MessageEvent).data) as Record<string, unknown>;
        void processRoomEvent('peer-left', data, Number(data._seq || 0) || undefined);
      } catch {
        // ignore
      }
    });

    es.addEventListener('signal', (evt) => {
      try {
        const data = JSON.parse((evt as MessageEvent).data) as SignalEnvelope;
        void processRoomEvent('signal', data, Number(data._seq || 0) || undefined);
      } catch {
        // ignore
      }
    });

    es.onerror = () => {
      sseConnectedRef.current = false;
      if (callStartedRef.current) {
        startPollingFallback();
      }
    };
  }, [
    broadcastMediaState,
    createPeerConnection,
    processRoomEvent,
    role,
    roomCode,
    scheduleRenegotiation,
    startPollingFallback,
    stopSignalingTransports,
  ]);

  const handleJoinCall = useCallback(() => {
    if (!roomAccess) return;
    unlockSafariAudio(true);
    callStartedRef.current = true;
    setPhase('incall');
    setConnectionStatus('waiting');
    startSignaling();
  }, [roomAccess, startSignaling, unlockSafariAudio]);

  const handleManualReconnect = useCallback(() => {
    setInlineNotice(null);
    setShowSlowConnectHelp(false);
    setConnectionStatus('reconnecting');
    unlockSafariAudio(true);
    startSignaling();
    if (pcRef.current && remotePeerIdRef.current) {
      scheduleRenegotiation(true);
    }
    void broadcastMediaState();
    onNotify?.('info', 'Reconnecting video call…');
  }, [broadcastMediaState, onNotify, scheduleRenegotiation, startSignaling, unlockSafariAudio]);

  // ==========================================
  // MUTE / UNMUTE (RE-REQUESTS MIC IF NEEDED)
  // ==========================================
  const handleToggleMic = useCallback(async () => {
    setInlineNotice(null);
    let cam = localCamRef.current;
    let audioTrack = cam?.getAudioTracks().find((t) => t.readyState === 'live') || null;

    if (!audioTrack) {
      if (!navigator.mediaDevices?.getUserMedia) {
        showError('Microphone access is not available in this browser.', inIframe);
        return;
      }
      try {
        const micStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        });
        audioTrack = micStream.getAudioTracks()[0] || null;
        if (!audioTrack) {
          showError('No microphone track was returned by your device.');
          return;
        }
        if (!cam) {
          cam = new MediaStream([audioTrack]);
          localCamRef.current = cam;
        } else {
          cam.getAudioTracks().forEach((t) => {
            cam!.removeTrack(t);
            t.stop();
          });
          cam.addTrack(audioTrack);
        }
        await replaceOrAddLocalTrack('audio', audioTrack, cam);
        micOnRef.current = true;
        setMicOn(true);
        refreshLocalPreview();
        void broadcastMediaState();
        return;
      } catch (err) {
        showError(describeMediaError(err, 'mic'), inIframe);
        return;
      }
    }

    const next = !micOnRef.current;
    cam!.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
    micOnRef.current = next;
    setMicOn(next);
    if (!next) setMicLevel(0);
    void broadcastMediaState();
  }, [broadcastMediaState, inIframe, refreshLocalPreview, replaceOrAddLocalTrack, showError]);

  // ==========================================
  // VIDEO OFF / ON (RE-REQUESTS CAMERA IF NEEDED)
  // ==========================================
  const handleToggleCam = useCallback(async () => {
    setInlineNotice(null);
    let cam = localCamRef.current;
    let videoTrack = cam?.getVideoTracks().find((t) => t.readyState === 'live') || null;

    if (!videoTrack) {
      if (!navigator.mediaDevices?.getUserMedia) {
        showError('Camera access is not available in this browser.', inIframe);
        return;
      }
      try {
        const vidStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: facingModeRef.current },
          audio: false,
        });
        videoTrack = vidStream.getVideoTracks()[0] || null;
        if (!videoTrack) {
          showError('No camera track was returned by your device.');
          return;
        }
        if (!cam) {
          cam = new MediaStream([videoTrack]);
          localCamRef.current = cam;
        } else {
          cam.getVideoTracks().forEach((t) => {
            cam!.removeTrack(t);
            t.stop();
          });
          cam.addTrack(videoTrack);
        }
        await replaceOrAddLocalTrack('video', videoTrack, cam);
        camOnRef.current = true;
        setCamOn(true);
        refreshLocalPreview();
        void broadcastMediaState();
        return;
      } catch (err) {
        showError(describeMediaError(err, 'camera'), inIframe);
        return;
      }
    }

    const next = !camOnRef.current;
    cam!.getVideoTracks().forEach((t) => {
      t.enabled = next;
    });
    camOnRef.current = next;
    setCamOn(next);
    void broadcastMediaState();
  }, [broadcastMediaState, inIframe, refreshLocalPreview, replaceOrAddLocalTrack, showError]);

  // Flip front / rear camera (Mobile / iPhone)
  const handleFlipCamera = useCallback(async () => {
    setInlineNotice(null);
    const nextFacing = facingModeRef.current === 'user' ? 'environment' : 'user';
    try {
      const newStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextFacing },
        audio: false,
      });
      const newVideoTrack = newStream.getVideoTracks()[0];
      if (!newVideoTrack) return;

      const cam = localCamRef.current || new MediaStream();
      localCamRef.current = cam;
      cam.getVideoTracks().forEach((t) => {
        cam.removeTrack(t);
        t.stop();
      });
      cam.addTrack(newVideoTrack);
      newVideoTrack.enabled = camOnRef.current;

      await replaceOrAddLocalTrack('video', newVideoTrack, cam);
      facingModeRef.current = nextFacing;
      setFacingMode(nextFacing);
      refreshLocalPreview();
      void broadcastMediaState();
    } catch (err) {
      showError(describeMediaError(err, 'camera'), inIframe);
    }
  }, [broadcastMediaState, inIframe, refreshLocalPreview, replaceOrAddLocalTrack, showError]);

  // ==========================================
  // SCREEN SHARING WITH AUDIO (CROSS-BROWSER + SMART FALLBACK)
  // ==========================================
  const stopScreenShare = useCallback(() => {
    const scr = localScreenRef.current;
    if (scr) {
      scr.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
    }
    const pc = pcRef.current;
    if (pc && pc.signalingState !== 'closed' && screenSendersRef.current.length > 0) {
      for (const sender of screenSendersRef.current) {
        try {
          pc.removeTrack(sender);
        } catch {
          // ignore
        }
      }
      screenSendersRef.current = [];
      scheduleRenegotiation();
    } else {
      screenSendersRef.current = [];
    }

    localScreenRef.current = null;
    isSharingRef.current = false;
    screenAudioRef.current = false;
    setLocalScreenStream(null);
    setIsSharingScreen(false);
    setScreenHasAudio(false);
    void broadcastMediaState();
  }, [broadcastMediaState, scheduleRenegotiation]);

  const handleToggleScreenShare = useCallback(async () => {
    setInlineNotice(null);
    setShowOpenTabHint(false);

    if (isSharingRef.current) {
      stopScreenShare();
      return;
    }

    if (!hasDisplayMediaApi()) {
      showError(
        isIOS
          ? 'Apple iPhone/iPad Safari does not support web screen sharing. Use the Flip Camera button to show charts, or join from laptop/Android to share your screen.'
          : 'Screen sharing is not supported in this browser. Open this link in latest Chrome, Edge, or macOS Safari.'
      );
      return;
    }

    let screenStream: MediaStream;
    let audioCaptured = false;

    try {
      try {
        screenStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: true,
        });
        audioCaptured = screenStream.getAudioTracks().length > 0;
      } catch (firstErr) {
        const name = (firstErr as { name?: string })?.name || '';
        // If embedded preview policy blocks display-capture or user clicked Cancel, report clearly
        if (isDisplayCapturePolicyError(firstErr)) {
          showError(describeMediaError(firstErr, 'screen'), true);
          return;
        }
        if (name === 'AbortError' || (name === 'NotAllowedError' && !inIframe)) {
          showError(describeMediaError(firstErr, 'screen'));
          return;
        }
        // Fallback cleanly without audio if browser rejected audio capture constraint
        screenStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: false,
        });
        audioCaptured = false;
      }
    } catch (err) {
      showError(describeMediaError(err, 'screen'), isDisplayCapturePolicyError(err));
      return;
    }

    const videoTrack = screenStream.getVideoTracks()[0];
    if (!videoTrack || videoTrack.readyState !== 'live') {
      screenStream.getTracks().forEach((t) => t.stop());
      showError('Selected screen stream ended immediately. Please try sharing again.');
      return;
    }

    try {
      if ('contentHint' in videoTrack) {
        videoTrack.contentHint = 'detail';
      }
    } catch {
      // ignore unsupported contentHint
    }

    videoTrack.onended = () => {
      stopScreenShare();
    };

    localScreenRef.current = screenStream;
    isSharingRef.current = true;
    screenAudioRef.current = audioCaptured;
    setLocalScreenStream(new MediaStream([videoTrack]));
    setIsSharingScreen(true);
    setScreenHasAudio(audioCaptured);

    // Send media-state BEFORE renegotiating so receiver already knows exact screen track IDs!
    await broadcastMediaState();

    const pc = pcRef.current;
    if (pc && pc.signalingState !== 'closed') {
      screenSendersRef.current = [];
      for (const track of screenStream.getTracks()) {
        if (track.readyState !== 'live') continue;
        if (pc.getSenders().some((s) => s.track?.id === track.id)) continue;
        screenSendersRef.current.push(pc.addTrack(track, screenStream));
      }
      scheduleRenegotiation();
    }

    window.setTimeout(() => void broadcastMediaState(), 500);
    window.setTimeout(() => void broadcastMediaState(), 1200);
    onNotify?.(
      'success',
      audioCaptured
        ? 'Sharing your screen with audio.'
        : 'Sharing your screen. Check "Share tab audio" in the picker if you want sound too.'
    );
  }, [broadcastMediaState, inIframe, isIOS, onNotify, scheduleRenegotiation, showError, stopScreenShare]);

  const handleCopyPageLink = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      onNotify?.('success', 'Portal link copied! Open it in Chrome, Edge, or Safari.');
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      onNotify?.('error', 'Could not copy link automatically.');
    }
  }, [onNotify]);

  const handleLeaveCall = useCallback(() => {
    teardownAll();
    onClose();
  }, [onClose, teardownAll]);

  const handleToggleFullscreen = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      void el.requestFullscreen?.().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      void document.exitFullscreen?.().then(() => setIsFullscreen(false)).catch(() => {});
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && focusedTile) setFocusedTile(null);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [focusedTile]);

  useEffect(() => {
    if (
      focusedTile === 'remote-screen' &&
      (!remoteScreenVideoStream || remoteMeta?.isSharingScreen === false)
    ) {
      setFocusedTile(null);
    }
    if (focusedTile === 'local-screen' && (!localScreenStream || !isSharingScreen)) {
      setFocusedTile(null);
    }
  }, [focusedTile, isSharingScreen, localScreenStream, remoteMeta?.isSharingScreen, remoteScreenVideoStream]);

  const formatTimer = (total: number) => {
    const hrs = Math.floor(total / 3600);
    const mins = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    if (hrs > 0) {
      return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  if (loadingRoom) {
    return (
      <div className="fixed inset-0 z-[100] bg-[#0F0A1E] text-white flex flex-col items-center justify-center p-6 gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-[#A78BFA]" />
        <p className="text-sm font-medium text-white/85">Preparing your video conference room…</p>
      </div>
    );
  }

  if (roomError || !roomAccess) {
    return (
      <div className="fixed inset-0 z-[100] bg-[#0F0A1E] text-white flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl bg-[#1A1330] border border-white/15 p-6 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-full bg-red-500/15 text-red-300 flex items-center justify-center">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold">Cannot Join Video Call</h2>
          <p className="text-sm text-white/75 leading-relaxed">
            {roomError || 'This video call room could not be opened.'}
          </p>
          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-white text-[#19122B] font-semibold text-sm hover:bg-white/90"
          >
            Go Back
          </button>
        </div>
      </div>
    );
  }

  const remoteCamVisible = Boolean(remoteCamVideoStream && remoteMeta?.camOn !== false);
  const remoteScreenVisible = Boolean(remoteScreenVideoStream && remoteMeta?.isSharingScreen !== false);
  const localScreenVisible = Boolean(localScreenStream && isSharingScreen);
  const anyScreenActive = remoteScreenVisible || localScreenVisible;
  const currentUrl = typeof window !== 'undefined' ? window.location.href : '/';

  // ==========================================
  // LOBBY / PERMISSIONS PRE-JOIN SCREEN
  // ==========================================
  if (phase === 'lobby') {
    return (
      <div
        ref={containerRef}
        className="fixed inset-0 z-[100] bg-[#0F0A1E] text-white overflow-y-auto flex flex-col"
      >
        <div className="px-4 sm:px-6 py-4 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs text-[#C4B5FD] truncate">
              {formatSlotDateReadable(roomAccess.slotDate)} · {formatTime12Hour(roomAccess.startTime)} –{' '}
              {formatTime12Hour(roomAccess.endTime)}
            </p>
            <h1 className="text-base sm:text-lg font-bold truncate">{roomAccess.topic}</h1>
          </div>
          <button
            type="button"
            onClick={handleLeaveCall}
            className="min-h-[40px] px-3.5 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            Close
          </button>
        </div>

        <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
          <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-5 gap-6 items-center">
            <div className="lg:col-span-3 space-y-3">
              <div className="relative aspect-video rounded-2xl overflow-hidden bg-[#1A1330] border border-white/15">
                {localCamPreviewStream && camOn ? (
                  <VideoSurface
                    stream={localCamPreviewStream}
                    muted={true}
                    mirrored={facingMode === 'user'}
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-white/65 px-4 text-center">
                    {permissionState === 'requesting' ? (
                      <>
                        <Loader2 className="w-7 h-7 animate-spin text-[#A78BFA]" />
                        <p className="text-xs sm:text-sm font-medium">
                          Allow Camera &amp; Microphone when prompted…
                        </p>
                      </>
                    ) : (
                      <>
                        <CameraOff className="w-8 h-8" />
                        <p className="text-xs sm:text-sm">
                          {hasLiveCam ? 'Camera is turned off' : 'Camera permission needed'}
                        </p>
                      </>
                    )}
                  </div>
                )}

                {/* Live Mic Meter Badge */}
                {hasLiveMic && (
                  <div className="absolute top-3 left-3 z-20 px-2.5 py-1 rounded-lg bg-black/65 text-[11px] font-medium flex items-center gap-2">
                    {micOn ? (
                      <Mic className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <MicOff className="w-3.5 h-3.5 text-red-400" />
                    )}
                    <div className="w-12 h-1.5 rounded-full bg-white/20 overflow-hidden">
                      <div
                        className="h-full bg-emerald-400 transition-all duration-75"
                        style={{ width: `${Math.round((micOn ? micLevel : 0) * 100)}%` }}
                      />
                    </div>
                  </div>
                )}

                <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2.5 bg-black/65 backdrop-blur-md px-3 py-2 rounded-2xl border border-white/15">
                  <button
                    type="button"
                    onClick={() => void handleToggleMic()}
                    className={`min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center transition cursor-pointer ${
                      micOn && hasLiveMic
                        ? 'bg-white/15 hover:bg-white/25 text-white'
                        : 'bg-red-600 hover:bg-red-700 text-white'
                    }`}
                    aria-label={micOn && hasLiveMic ? 'Mute microphone' : 'Unmute microphone'}
                  >
                    {micOn && hasLiveMic ? <Mic className="w-5 h-5" /> : <MicOff className="w-5 h-5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleCam()}
                    className={`min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center transition cursor-pointer ${
                      camOn && hasLiveCam
                        ? 'bg-white/15 hover:bg-white/25 text-white'
                        : 'bg-red-600 hover:bg-red-700 text-white'
                    }`}
                    aria-label={camOn && hasLiveCam ? 'Turn camera off' : 'Turn camera on'}
                  >
                    {camOn && hasLiveCam ? (
                      <Camera className="w-5 h-5" />
                    ) : (
                      <CameraOff className="w-5 h-5" />
                    )}
                  </button>
                  {isMobile && camOn && hasLiveCam && (
                    <button
                      type="button"
                      onClick={() => void handleFlipCamera()}
                      className="min-h-[44px] min-w-[44px] rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
                      aria-label="Switch front or rear camera"
                    >
                      <SwitchCamera className="w-5 h-5" />
                    </button>
                  )}
                </div>
              </div>

              {(permissionMessage || inlineNotice) && (
                <div className="rounded-xl bg-amber-500/15 border border-amber-400/30 p-3 text-xs text-amber-100 space-y-2.5">
                  <p className="leading-relaxed">{inlineNotice || permissionMessage}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void requestMediaPermissions(facingMode)}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-400 text-[#19122B] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Retry
                    </button>
                    {(inIframe || showOpenTabHint) && (
                      <>
                        <a
                          href={currentUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white text-[#19122B] font-semibold inline-flex items-center gap-1"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Open Full Tab
                        </a>
                        <button
                          type="button"
                          onClick={() => void handleCopyPageLink()}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white/15 text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          {copiedLink ? 'Copied' : 'Copy Link'}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="lg:col-span-2 space-y-5">
              <div>
                <h2 className="text-xl sm:text-2xl font-bold">Ready to join?</h2>
                <p className="text-sm text-white/75 mt-1.5">
                  With <strong className="text-white">{roomAccess.peerLabel}</strong>
                </p>
              </div>

              {inIframe && !isIOS && (
                <div className="rounded-xl bg-[#4C1D95]/30 border border-[#A78BFA]/35 p-3.5 text-xs text-[#EDE9FE] space-y-2">
                  <p className="leading-relaxed">
                    You are inside an embedded preview window, which can block screen sharing. Open
                    the portal directly in a full browser tab for best audio, video &amp; screen share.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <a
                      href={currentUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[34px] px-3 py-1.5 rounded-lg bg-white text-[#250B52] font-semibold inline-flex items-center gap-1.5"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Open Full Tab</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => void handleCopyPageLink()}
                      className="min-h-[34px] px-3 py-1.5 rounded-lg bg-white/15 text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedLink ? 'Copied' : 'Copy Link'}</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="rounded-xl bg-white/5 border border-white/10 p-4 space-y-2.5 text-xs text-white/80">
                <div className="flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>Live peer-to-peer call only — no recording or video storage.</span>
                </div>
                <div className="flex items-start gap-2">
                  <MonitorUp className="w-4 h-4 text-[#C4B5FD] shrink-0 mt-0.5" />
                  <span>
                    {canDisplayMedia && !isIOS
                      ? 'Both mentor and student can share screens with audio side-by-side.'
                      : 'On iPhone/iPad Safari, you can view shared screens with audio and use Flip Camera to show charts.'}
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-2.5">
                <button
                  type="button"
                  onClick={handleJoinCall}
                  className="w-full min-h-[48px] py-3 px-5 rounded-xl bg-[#6D28D9] hover:bg-[#5B21B6] text-white font-semibold text-sm transition flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span>Join Video Call Now</span>
                </button>
                <button
                  type="button"
                  onClick={() => void requestMediaPermissions(facingMode)}
                  className="w-full min-h-[44px] py-2.5 px-4 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-semibold text-white/90 cursor-pointer"
                >
                  Re-check Video &amp; Audio Permissions
                </button>
              </div>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // ==========================================
  // ACTIVE IN-CALL VIEW
  // ==========================================
  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-[100] bg-[#0B0716] text-white flex flex-col overflow-hidden"
    >
      {/* Dedicated persistent audio elements — NEVER cleared on speaker mute */}
      <audio ref={remoteMicAudioRef} autoPlay playsInline muted={speakerMuted} />
      <audio ref={remoteScreenAudioRef} autoPlay playsInline muted={speakerMuted} />

      {/* Top Bar */}
      <header className="px-3 sm:px-5 py-2.5 border-b border-white/10 bg-[#120C24]/95 flex items-center justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-white/75">
            <span className="truncate font-semibold text-white">{roomAccess.topic}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-[#C4B5FD] shrink-0">
              {formatTimer(elapsedSeconds)}
            </span>
          </div>
          <p className="text-[11px] text-white/60 truncate">
            {connectionStatus === 'connected'
              ? `Connected with ${remotePeerName || roomAccess.peerLabel}`
              : connectionStatus === 'connecting'
                ? `Connecting with ${remotePeerName || roomAccess.peerLabel}…`
                : connectionStatus === 'reconnecting'
                  ? 'Reconnecting…'
                  : `Waiting for ${roomAccess.peerLabel} to join…`}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {(connectionStatus === 'reconnecting' || showSlowConnectHelp) && (
            <button
              type="button"
              onClick={handleManualReconnect}
              className="min-h-[36px] px-3 rounded-lg bg-amber-400 text-[#19122B] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Reconnect</span>
            </button>
          )}
          {!isMobile && (
            <button
              type="button"
              onClick={handleToggleFullscreen}
              className="min-h-[38px] min-w-[38px] rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          )}
          <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-emerald-300 font-medium">
            <ShieldCheck className="w-3.5 h-3.5" />
            Not recorded
          </span>
        </div>
      </header>

      {/* Inline warning/error banner inside active call */}
      {inlineNotice && (
        <div className="bg-amber-500/20 border-b border-amber-400/30 px-4 py-2 text-xs text-amber-100 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <span className="leading-relaxed">{inlineNotice}</span>
          <div className="flex items-center gap-2 shrink-0">
            {(showOpenTabHint || inIframe) && (
              <>
                <a
                  href={currentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2.5 py-1 rounded-lg bg-white text-[#19122B] font-semibold inline-flex items-center gap-1"
                >
                  <ExternalLink className="w-3 h-3" />
                  Open Full Tab
                </a>
                <button
                  type="button"
                  onClick={() => void handleCopyPageLink()}
                  className="px-2.5 py-1 rounded-lg bg-white/15 text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  {copiedLink ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  {copiedLink ? 'Copied' : 'Copy Link'}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setInlineNotice(null)}
              className="p-1 text-amber-100/80 hover:text-white cursor-pointer"
              aria-label="Dismiss notice"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Safari / iOS Audio Autoplay Unlock Banner */}
      {autoplayBlocked && (
        <button
          type="button"
          onClick={() => unlockSafariAudio(true)}
          className="w-full py-2.5 px-4 bg-[#6D28D9] text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 shrink-0 cursor-pointer"
        >
          <Volume2 className="w-4 h-4" />
          <span>Tap here to enable call audio</span>
        </button>
      )}

      {/* Main Media Stage */}
      <main className="flex-1 min-h-0 p-2 sm:p-3 overflow-hidden flex flex-col gap-2 sm:gap-3">
        {anyScreenActive ? (
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-4 gap-2 sm:gap-3">
            {/* Shared Screen Stage */}
            <div className="lg:col-span-3 min-h-0 flex flex-col gap-2">
              {remoteScreenVisible && remoteScreenVideoStream && (
                <div
                  className={
                    focusedTile === 'remote-screen'
                      ? 'fixed inset-0 z-[120] bg-black flex items-center justify-center'
                      : 'relative flex-1 min-h-[200px] rounded-2xl overflow-hidden bg-black border border-white/15'
                  }
                >
                  <VideoSurface stream={remoteScreenVideoStream} muted={true} fit="contain" />
                  <div className="absolute top-3 left-3 z-20 px-2.5 py-1 rounded-lg bg-black/75 text-[11px] font-semibold text-white max-w-[70%] truncate">
                    {remotePeerName || roomAccess.peerLabel} — Shared Screen
                    {remoteMeta?.hasScreenAudio ? ' (with audio)' : ''}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setFocusedTile((prev) => (prev === 'remote-screen' ? null : 'remote-screen'))
                    }
                    className="absolute top-3 right-3 z-20 min-h-[38px] px-3 rounded-lg bg-black/75 hover:bg-black text-white border border-white/20 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    aria-label={
                      focusedTile === 'remote-screen'
                        ? 'Exit fullscreen shared screen'
                        : 'Fullscreen shared screen'
                    }
                  >
                    {focusedTile === 'remote-screen' ? (
                      <>
                        <Minimize2 className="w-4 h-4" />
                        <span>Exit Fullscreen</span>
                      </>
                    ) : (
                      <>
                        <Maximize2 className="w-4 h-4" />
                        <span className="hidden sm:inline">Fullscreen</span>
                      </>
                    )}
                  </button>
                </div>
              )}

              {localScreenVisible && localScreenStream && (
                <div
                  className={
                    focusedTile === 'local-screen'
                      ? 'fixed inset-0 z-[120] bg-black flex items-center justify-center'
                      : `relative ${
                          remoteScreenVisible ? 'h-44 sm:h-52' : 'flex-1 min-h-[200px]'
                        } rounded-2xl overflow-hidden bg-black border border-[#A78BFA]/50`
                  }
                >
                  <VideoSurface stream={localScreenStream} muted={true} fit="contain" />
                  <div className="absolute top-3 left-3 z-20 px-2.5 py-1 rounded-lg bg-[#4C1D95]/90 text-[11px] font-semibold text-white max-w-[70%] truncate">
                    Your Shared Screen{screenHasAudio ? ' (with audio)' : ''}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setFocusedTile((prev) => (prev === 'local-screen' ? null : 'local-screen'))
                    }
                    className="absolute top-3 right-3 z-20 min-h-[38px] px-3 rounded-lg bg-black/75 hover:bg-black text-white border border-white/20 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    aria-label={
                      focusedTile === 'local-screen'
                        ? 'Exit fullscreen your screen'
                        : 'Fullscreen your screen'
                    }
                  >
                    {focusedTile === 'local-screen' ? (
                      <>
                        <Minimize2 className="w-4 h-4" />
                        <span>Exit Fullscreen</span>
                      </>
                    ) : (
                      <Maximize2 className="w-4 h-4" />
                    )}
                  </button>
                </div>
              )}
            </div>

            {/* Side-by-Side Cameras */}
            <div className="lg:col-span-1 grid grid-cols-2 lg:grid-cols-1 gap-2 sm:gap-3 min-h-[120px] lg:min-h-0">
              <div
                className={
                  focusedTile === 'remote-cam'
                    ? 'fixed inset-0 z-[120] bg-black flex items-center justify-center'
                    : 'relative rounded-2xl overflow-hidden bg-[#1A1330] border border-white/15 min-h-[110px]'
                }
              >
                {remoteCamVisible && remoteCamVideoStream ? (
                  <VideoSurface
                    stream={remoteCamVideoStream}
                    muted={true}
                    fit={focusedTile === 'remote-cam' ? 'contain' : 'cover'}
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-2 text-center text-white/65 text-xs">
                    <CameraOff className="w-5 h-5 mb-1 opacity-60" />
                    <span>{remotePeerName ? 'Camera off' : 'Waiting…'}</span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setFocusedTile((prev) => (prev === 'remote-cam' ? null : 'remote-cam'))
                  }
                  className="absolute top-2 right-2 z-20 min-h-[34px] px-2.5 rounded-lg bg-black/70 hover:bg-black text-white border border-white/20 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  aria-label={
                    focusedTile === 'remote-cam'
                      ? 'Exit fullscreen participant video'
                      : 'Fullscreen participant video'
                  }
                >
                  {focusedTile === 'remote-cam' ? (
                    <>
                      <Minimize2 className="w-3.5 h-3.5" />
                      <span>Exit</span>
                    </>
                  ) : (
                    <Maximize2 className="w-3.5 h-3.5" />
                  )}
                </button>
                <div className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-black/65 text-[11px] font-medium flex items-center gap-1 max-w-[90%]">
                  {remoteMeta && !remoteMeta.micOn && <MicOff className="w-3 h-3 text-red-400 shrink-0" />}
                  <span className="truncate">{remotePeerName || roomAccess.peerLabel}</span>
                </div>
              </div>

              <div
                className={
                  focusedTile === 'local-cam'
                    ? 'fixed inset-0 z-[120] bg-black flex items-center justify-center'
                    : 'relative rounded-2xl overflow-hidden bg-[#1A1330] border border-white/15 min-h-[110px]'
                }
              >
                {localCamPreviewStream && camOn ? (
                  <VideoSurface
                    stream={localCamPreviewStream}
                    muted={true}
                    mirrored={facingMode === 'user'}
                    fit={focusedTile === 'local-cam' ? 'contain' : 'cover'}
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-2 text-center text-white/65 text-xs">
                    <CameraOff className="w-5 h-5 mb-1 opacity-60" />
                    <span>Camera off</span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setFocusedTile((prev) => (prev === 'local-cam' ? null : 'local-cam'))
                  }
                  className="absolute top-2 right-2 z-20 min-h-[34px] px-2.5 rounded-lg bg-black/70 hover:bg-black text-white border border-white/20 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  aria-label={
                    focusedTile === 'local-cam'
                      ? 'Exit fullscreen your video'
                      : 'Fullscreen your video'
                  }
                >
                  {focusedTile === 'local-cam' ? (
                    <>
                      <Minimize2 className="w-3.5 h-3.5" />
                      <span>Exit</span>
                    </>
                  ) : (
                    <Maximize2 className="w-3.5 h-3.5" />
                  )}
                </button>
                <div className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-black/65 text-[11px] font-medium flex items-center gap-1">
                  {(!micOn || !hasLiveMic) && <MicOff className="w-3 h-3 text-red-400" />}
                  <span>You</span>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* Clean 50/50 Dual Camera View with single-window fullscreen buttons */
          <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-2 gap-2 sm:gap-3">
            <div
              className={
                focusedTile === 'remote-cam'
                  ? 'fixed inset-0 z-[120] bg-black flex items-center justify-center'
                  : 'relative rounded-2xl overflow-hidden bg-[#1A1330] border border-white/15 min-h-[220px]'
              }
            >
              {remoteCamVisible && remoteCamVideoStream ? (
                <VideoSurface
                  stream={remoteCamVideoStream}
                  muted={true}
                  fit={focusedTile === 'remote-cam' ? 'contain' : 'cover'}
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center gap-2 text-white/70">
                  {connectionStatus === 'waiting' ? (
                    <Loader2 className="w-7 h-7 animate-spin text-[#A78BFA]" />
                  ) : (
                    <CameraOff className="w-8 h-8 opacity-60" />
                  )}
                  <p className="text-sm font-semibold text-white">
                    {remotePeerName || roomAccess.peerLabel}
                  </p>
                  <p className="text-xs text-white/60">
                    {remoteMeta && !remoteMeta.camOn
                      ? 'Camera is turned off (audio stays live)'
                      : remotePeerName
                        ? 'Connecting camera & voice…'
                        : 'Waiting for the other person to join this room…'}
                  </p>
                </div>
              )}
              <button
                type="button"
                onClick={() =>
                  setFocusedTile((prev) => (prev === 'remote-cam' ? null : 'remote-cam'))
                }
                className="absolute top-3 right-3 z-20 min-h-[38px] px-3 rounded-lg bg-black/70 hover:bg-black text-white border border-white/20 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                aria-label={
                  focusedTile === 'remote-cam'
                    ? 'Exit fullscreen participant video'
                    : 'Fullscreen participant video'
                }
              >
                {focusedTile === 'remote-cam' ? (
                  <>
                    <Minimize2 className="w-4 h-4" />
                    <span>Exit Fullscreen</span>
                  </>
                ) : (
                  <>
                    <Maximize2 className="w-4 h-4" />
                    <span className="hidden sm:inline">Fullscreen</span>
                  </>
                )}
              </button>
              <div className="absolute bottom-3 left-3 px-2.5 py-1 rounded-lg bg-black/65 text-xs font-medium flex items-center gap-1.5">
                {remoteMeta && !remoteMeta.micOn && <MicOff className="w-3.5 h-3.5 text-red-400" />}
                <span>{remotePeerName || roomAccess.peerLabel}</span>
                {remotePeerRole && (
                  <span className="text-white/60 text-[10px] capitalize">· {remotePeerRole}</span>
                )}
              </div>
            </div>

            <div
              className={
                focusedTile === 'local-cam'
                  ? 'fixed inset-0 z-[120] bg-black flex items-center justify-center'
                  : 'relative rounded-2xl overflow-hidden bg-[#1A1330] border border-white/15 min-h-[200px]'
              }
            >
              {localCamPreviewStream && camOn ? (
                <VideoSurface
                  stream={localCamPreviewStream}
                  muted={true}
                  mirrored={facingMode === 'user'}
                  fit={focusedTile === 'local-cam' ? 'contain' : 'cover'}
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center gap-2 text-white/65">
                  <CameraOff className="w-8 h-8 opacity-60" />
                  <p className="text-sm font-semibold text-white">You ({roomAccess.displayName})</p>
                  <p className="text-xs text-white/60">
                    {hasLiveCam ? 'Your camera is turned off' : 'Tap Video On below to enable camera'}
                  </p>
                </div>
              )}
              <button
                type="button"
                onClick={() =>
                  setFocusedTile((prev) => (prev === 'local-cam' ? null : 'local-cam'))
                }
                className="absolute top-3 right-3 z-20 min-h-[38px] px-3 rounded-lg bg-black/70 hover:bg-black text-white border border-white/20 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                aria-label={
                  focusedTile === 'local-cam'
                    ? 'Exit fullscreen your video'
                    : 'Fullscreen your video'
                }
              >
                {focusedTile === 'local-cam' ? (
                  <>
                    <Minimize2 className="w-4 h-4" />
                    <span>Exit Fullscreen</span>
                  </>
                ) : (
                  <>
                    <Maximize2 className="w-4 h-4" />
                    <span className="hidden sm:inline">Fullscreen</span>
                  </>
                )}
              </button>
              <div className="absolute bottom-3 left-3 px-2.5 py-1 rounded-lg bg-black/65 text-xs font-medium flex items-center gap-1.5">
                {!micOn || !hasLiveMic ? (
                  <MicOff className="w-3.5 h-3.5 text-red-400" />
                ) : (
                  <span
                    className="w-2 h-2 rounded-full bg-emerald-400 transition-transform"
                    style={{ transform: `scale(${0.85 + micLevel * 0.6})` }}
                  />
                )}
                <span>You</span>
                <span className="text-white/60 text-[10px] capitalize">· {role}</span>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Bottom Control Bar */}
      <footer className="relative z-30 px-2 sm:px-3 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-white/10 bg-[#120C24] shrink-0">
        <div className="max-w-2xl mx-auto flex items-center justify-center gap-2 sm:gap-3 flex-wrap">
          <button
            type="button"
            onClick={() => void handleToggleMic()}
            className={`min-h-[48px] min-w-[64px] px-3 sm:px-4 rounded-2xl flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 text-[10px] sm:text-xs font-semibold transition cursor-pointer ${
              micOn && hasLiveMic
                ? 'bg-white/15 hover:bg-white/25 text-white'
                : 'bg-red-600 hover:bg-red-700 text-white'
            }`}
            aria-label={micOn && hasLiveMic ? 'Mute microphone' : 'Unmute microphone'}
          >
            {micOn && hasLiveMic ? (
              <Mic className="w-4 h-4 sm:w-5 sm:h-5" />
            ) : (
              <MicOff className="w-4 h-4 sm:w-5 sm:h-5" />
            )}
            <span>{micOn && hasLiveMic ? 'Mute' : 'Unmute'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleToggleCam()}
            className={`min-h-[48px] min-w-[68px] px-3 sm:px-4 rounded-2xl flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 text-[10px] sm:text-xs font-semibold transition cursor-pointer ${
              camOn && hasLiveCam
                ? 'bg-white/15 hover:bg-white/25 text-white'
                : 'bg-red-600 hover:bg-red-700 text-white'
            }`}
            aria-label={camOn && hasLiveCam ? 'Turn off camera' : 'Turn on camera'}
          >
            {camOn && hasLiveCam ? (
              <Camera className="w-4 h-4 sm:w-5 sm:h-5" />
            ) : (
              <CameraOff className="w-4 h-4 sm:w-5 sm:h-5" />
            )}
            <span>{camOn && hasLiveCam ? 'Video Off' : 'Video On'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleToggleScreenShare()}
            className={`min-h-[48px] min-w-[72px] px-3 sm:px-4 rounded-2xl flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 text-[10px] sm:text-xs font-semibold transition cursor-pointer ${
              isSharingScreen
                ? 'bg-[#6D28D9] hover:bg-[#5B21B6] text-white'
                : canDisplayMedia
                  ? 'bg-white/15 hover:bg-white/25 text-white'
                  : 'bg-white/10 text-white/60'
            }`}
            aria-label={isSharingScreen ? 'Stop sharing screen' : 'Share screen with audio'}
          >
            {isSharingScreen ? (
              <MonitorOff className="w-4 h-4 sm:w-5 sm:h-5" />
            ) : (
              <MonitorUp className="w-4 h-4 sm:w-5 sm:h-5" />
            )}
            <span>{isSharingScreen ? 'Stop Share' : 'Share'}</span>
          </button>

          {isMobile && camOn && hasLiveCam && (
            <button
              type="button"
              onClick={() => void handleFlipCamera()}
              className="min-h-[48px] min-w-[48px] px-2.5 rounded-2xl bg-white/15 hover:bg-white/25 text-white flex flex-col sm:flex-row items-center justify-center gap-1 text-[10px] sm:text-xs font-semibold cursor-pointer"
              aria-label="Flip camera"
            >
              <SwitchCamera className="w-4 h-4 sm:w-5 sm:h-5" />
              <span className="sm:hidden">Flip</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              const nextMuted = !speakerMuted;
              setSpeakerMuted(nextMuted);
              if (!nextMuted) unlockSafariAudio(true);
            }}
            className={`min-h-[48px] min-w-[48px] px-2.5 rounded-2xl flex flex-col sm:flex-row items-center justify-center gap-1 text-[10px] sm:text-xs font-semibold transition cursor-pointer ${
              speakerMuted ? 'bg-amber-600 text-white' : 'bg-white/15 hover:bg-white/25 text-white'
            }`}
            aria-label={speakerMuted ? 'Unmute speaker' : 'Mute speaker'}
          >
            {speakerMuted ? (
              <VolumeX className="w-4 h-4 sm:w-5 sm:h-5" />
            ) : (
              <Volume2 className="w-4 h-4 sm:w-5 sm:h-5" />
            )}
            <span className="sm:hidden">Sound</span>
          </button>

          <button
            type="button"
            onClick={handleLeaveCall}
            className="min-h-[48px] px-4 sm:px-5 rounded-2xl bg-red-600 hover:bg-red-700 text-white flex items-center justify-center gap-1.5 text-xs sm:text-sm font-semibold cursor-pointer"
          >
            <PhoneOff className="w-4 h-4 sm:w-5 sm:h-5" />
            <span>Leave</span>
          </button>
        </div>
      </footer>
    </div>
  );
}
