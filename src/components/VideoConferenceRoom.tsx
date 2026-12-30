import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CameraOff,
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

function describeMediaError(err: unknown, kind: 'camera' | 'mic' | 'screen'): string {
  const name = (err as { name?: string })?.name || '';
  const msg = (err as { message?: string })?.message || '';
  const inIframe = isEmbeddedFrame();

  if (kind === 'screen') {
    if (/display-capture/i.test(msg) || (name === 'NotAllowedError' && inIframe)) {
      return 'Screen sharing is blocked inside this embedded preview window. Open the website directly in a new browser tab (Chrome, Edge, or Safari) to share your screen with audio.';
    }
    if (name === 'NotAllowedError' || name === 'AbortError') {
      return 'Screen share permission was cancelled or denied.';
    }
    if (name === 'NotSupportedError' || name === 'TypeError') {
      return isIOSBrowser()
        ? 'Apple Safari on iPhone/iPad blocks web screen sharing. Use the Flip Camera button to show charts, or join from Mac/Windows/Android to share your screen.'
        : 'Your browser does not support screen sharing on this page.';
    }
    return `Could not start screen sharing${msg ? `: ${msg}` : '.'}`;
  }

  const label = kind === 'mic' ? 'Microphone' : 'Camera';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    if (inIframe) {
      return `${label} permission was blocked. Allow it in your browser bar or open the site in a new tab.`;
    }
    return isIOSBrowser()
      ? `${label} permission denied. On iPhone/iPad tap AA in Safari address bar → Website Settings → allow Camera & Microphone, then tap Retry.`
      : `${label} permission denied. Click the lock/camera icon in your browser address bar to allow access, then tap Retry.`;
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return `No ${label.toLowerCase()} device was found on this device.`;
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return `${label} is currently in use by another app. Close other video apps and try again.`;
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

  // Local media state
  const [localCamPreviewStream, setLocalCamPreviewStream] = useState<MediaStream | null>(null);
  const [localScreenStream, setLocalScreenStream] = useState<MediaStream | null>(null);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [hasLiveMic, setHasLiveMic] = useState(false);
  const [hasLiveCam, setHasLiveCam] = useState(false);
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
  const [remotePeerName, setRemotePeerName] = useState<string | null>(null);
  const [remotePeerRole, setRemotePeerRole] = useState<string | null>(null);
  const [remoteCamVideoStream, setRemoteCamVideoStream] = useState<MediaStream | null>(null);
  const [remoteMicAudioStream, setRemoteMicAudioStream] = useState<MediaStream | null>(null);
  const [remoteScreenVideoStream, setRemoteScreenVideoStream] = useState<MediaStream | null>(null);
  const [remoteScreenAudioStream, setRemoteScreenAudioStream] = useState<MediaStream | null>(null);
  const [remoteMeta, setRemoteMeta] = useState<PeerMediaMeta | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  // Refs for WebRTC lifecycle (no stale closures!)
  const containerRef = useRef<HTMLDivElement | null>(null);
  const remoteMicAudioRef = useRef<HTMLAudioElement | null>(null);
  const remoteScreenAudioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const myPeerIdRef = useRef<string>(makePeerId(role));
  const remotePeerIdRef = useRef<string | null>(null);
  const remotePeerNameRef = useRef<string | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const esRef = useRef<EventSource | null>(null);

  const localCamRef = useRef<MediaStream | null>(null);
  const localScreenRef = useRef<MediaStream | null>(null);
  const camVideoSenderRef = useRef<RTCRtpSender | null>(null);
  const camAudioSenderRef = useRef<RTCRtpSender | null>(null);
  const screenSendersRef = useRef<RTCRtpSender[]>([]);

  // Track-level remote registry so Safari/Chrome track routing NEVER loses audio or confuses screen vs cam
  const remoteTracksByIdRef = useRef<Map<string, MediaStreamTrack>>(new Map());
  const remoteStreamByTrackIdRef = useRef<Map<string, string>>(new Map());
  const remoteMetaRef = useRef<PeerMediaMeta | null>(null);

  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const makingOfferRef = useRef(false);
  const ignoreOfferRef = useRef(false);
  const isPoliteRef = useRef<boolean>(role === 'student');
  const renegotiateTimerRef = useRef<number | null>(null);
  const renegotiationPendingRef = useRef(false);
  const renegotiateRetriesRef = useRef(0);

  const roomAccessRef = useRef<VideoCallRoomAccess | null>(null);
  const micOnRef = useRef(true);
  const camOnRef = useRef(true);
  const isSharingRef = useRef(false);
  const screenAudioRef = useRef(false);
  const callStartedRef = useRef(false);
  const facingModeRef = useRef<'user' | 'environment'>('user');

  const canDisplayMedia = hasDisplayMediaApi();
  const isMobile =
    typeof navigator !== 'undefined' && /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || '');

  useEffect(() => {
    roomAccessRef.current = roomAccess;
  }, [roomAccess]);

  useEffect(() => {
    facingModeRef.current = facingMode;
  }, [facingMode]);

  const showError = useCallback(
    (msg: string) => {
      setInlineNotice(msg);
      onNotify?.('error', msg);
    },
    [onNotify]
  );

  // Sync local preview stream with live video track
  const refreshLocalPreview = useCallback(() => {
    const cam = localCamRef.current;
    const liveAudio = cam?.getAudioTracks().find((t) => t.readyState === 'live') || null;
    const liveVideo = cam?.getVideoTracks().find((t) => t.readyState === 'live') || null;
    setHasLiveMic(Boolean(liveAudio));
    setHasLiveCam(Boolean(liveVideo));
    if (liveVideo) {
      setLocalCamPreviewStream(new MediaStream([liveVideo]));
    } else {
      setLocalCamPreviewStream(null);
    }
  }, []);

  // Recompute remote cam/mic/screen streams reliably using track IDs + stream IDs + fallback
  const syncRemoteStreams = useCallback(() => {
    const tracksMap = remoteTracksByIdRef.current;
    const streamOfTrack = remoteStreamByTrackIdRef.current;
    const meta = remoteMetaRef.current;

    // Prune ended tracks
    for (const [id, t] of tracksMap.entries()) {
      if (t.readyState === 'ended') {
        tracksMap.delete(id);
        streamOfTrack.delete(id);
      }
    }

    const liveTracks = Array.from(tracksMap.values());
    if (liveTracks.length === 0) {
      setRemoteCamVideoStream(null);
      setRemoteMicAudioStream(null);
      setRemoteScreenVideoStream(null);
      setRemoteScreenAudioStream(null);
      return;
    }

    let camVideo: MediaStreamTrack | null = null;
    let camAudio: MediaStreamTrack | null = null;
    let scrVideo: MediaStreamTrack | null = null;
    let scrAudio: MediaStreamTrack | null = null;

    if (meta) {
      if (meta.cameraVideoTrackId && tracksMap.has(meta.cameraVideoTrackId)) {
        camVideo = tracksMap.get(meta.cameraVideoTrackId) || null;
      }
      if (meta.cameraAudioTrackId && tracksMap.has(meta.cameraAudioTrackId)) {
        camAudio = tracksMap.get(meta.cameraAudioTrackId) || null;
      }
      if (meta.isSharingScreen && meta.screenVideoTrackId && tracksMap.has(meta.screenVideoTrackId)) {
        scrVideo = tracksMap.get(meta.screenVideoTrackId) || null;
      }
      if (meta.isSharingScreen && meta.screenAudioTrackId && tracksMap.has(meta.screenAudioTrackId)) {
        scrAudio = tracksMap.get(meta.screenAudioTrackId) || null;
      }

      // Secondary match by stream ID (in case browser re-assigned track IDs via transceiver)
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

    // Fallback assignment if metadata hasn't arrived yet (never promote a known screen track into camera/mic)
    const videoTracks = liveTracks.filter((t) => t.kind === 'video');
    const audioTracks = liveTracks.filter((t) => t.kind === 'audio');
    const knownScreenVideoId = meta?.screenVideoTrackId || null;
    const knownScreenAudioId = meta?.screenAudioTrackId || null;
    const knownScreenStreamId = meta?.screenStreamId || null;
    const isLikelyScreenTrack = (t: MediaStreamTrack) =>
      t.id === knownScreenVideoId ||
      t.id === knownScreenAudioId ||
      (knownScreenStreamId !== null && streamOfTrack.get(t.id) === knownScreenStreamId);

    if (!camVideo && videoTracks.length > 0 && (!meta || meta.cameraVideoTrackId !== null || meta.camOn)) {
      camVideo =
        videoTracks.find((t) => t.id !== scrVideo?.id && !isLikelyScreenTrack(t)) || null;
    }
    if (!scrVideo && meta?.isSharingScreen && videoTracks.length >= 2) {
      scrVideo = videoTracks.find((t) => t.id !== camVideo?.id) || null;
    }
    if (!camAudio && audioTracks.length > 0 && (!meta || meta.cameraAudioTrackId !== null || meta.micOn)) {
      camAudio =
        audioTracks.find((t) => t.id !== scrAudio?.id && !isLikelyScreenTrack(t)) || null;
    }

    setRemoteCamVideoStream(camVideo ? new MediaStream([camVideo]) : null);
    setRemoteMicAudioStream(camAudio ? new MediaStream([camAudio]) : null);
    setRemoteScreenVideoStream(scrVideo ? new MediaStream([scrVideo]) : null);
    setRemoteScreenAudioStream(scrAudio ? new MediaStream([scrAudio]) : null);
  }, []);

  // Attach persistent remote audio tracks so Video Off NEVER cuts off audio!
  useEffect(() => {
    const el = remoteMicAudioRef.current;
    if (!el) return;
    if (remoteMicAudioStream && !speakerMuted) {
      el.srcObject = remoteMicAudioStream;
      el.muted = false;
      const p = el.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => setAutoplayBlocked(true));
      }
    } else {
      el.srcObject = null;
    }
  }, [remoteMicAudioStream, speakerMuted]);

  useEffect(() => {
    const el = remoteScreenAudioRef.current;
    if (!el) return;
    if (remoteScreenAudioStream && !speakerMuted) {
      el.srcObject = remoteScreenAudioStream;
      el.muted = false;
      const p = el.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => setAutoplayBlocked(true));
      }
    } else {
      el.srcObject = null;
    }
  }, [remoteScreenAudioStream, speakerMuted]);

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

    try {
      await sendVideoCallSignal(roomCode, role, {
        fromPeerId: myPeerIdRef.current,
        targetPeerId: remotePeerIdRef.current || undefined,
        type: 'media-state',
        payload,
      });
    } catch {
      // ignore transient network failure
    }
  }, [role, roomCode]);

  const sendOfferNow = useCallback(async () => {
    const pc = pcRef.current;
    const targetPeerId = remotePeerIdRef.current;
    if (!pc || !targetPeerId || pc.signalingState === 'closed') {
      renegotiationPendingRef.current = false;
      renegotiateRetriesRef.current = 0;
      return;
    }
    if (makingOfferRef.current || pc.signalingState !== 'stable') {
      renegotiationPendingRef.current = true;
      if (renegotiateRetriesRef.current < 8) {
        renegotiateRetriesRef.current += 1;
        if (renegotiateTimerRef.current !== null) {
          window.clearTimeout(renegotiateTimerRef.current);
        }
        renegotiateTimerRef.current = window.setTimeout(() => {
          renegotiateTimerRef.current = null;
          void sendOfferNow();
        }, 200);
      }
      return;
    }
    try {
      makingOfferRef.current = true;
      renegotiationPendingRef.current = false;
      await pc.setLocalDescription();
      if (pc.localDescription) {
        await sendVideoCallSignal(roomCode, role, {
          fromPeerId: myPeerIdRef.current,
          targetPeerId,
          type: 'offer',
          payload: pc.localDescription,
        });
      }
      renegotiateRetriesRef.current = 0;
    } catch {
      if (renegotiateRetriesRef.current < 5) {
        renegotiationPendingRef.current = true;
        renegotiateRetriesRef.current += 1;
        if (renegotiateTimerRef.current !== null) {
          window.clearTimeout(renegotiateTimerRef.current);
        }
        renegotiateTimerRef.current = window.setTimeout(() => {
          renegotiateTimerRef.current = null;
          void sendOfferNow();
        }, 250);
      }
    } finally {
      makingOfferRef.current = false;
    }
  }, [role, roomCode]);

  const scheduleRenegotiation = useCallback(() => {
    renegotiationPendingRef.current = true;
    renegotiateRetriesRef.current = 0;
    if (renegotiateTimerRef.current !== null) {
      window.clearTimeout(renegotiateTimerRef.current);
    }
    renegotiateTimerRef.current = window.setTimeout(() => {
      renegotiateTimerRef.current = null;
      void sendOfferNow();
    }, 80);
  }, [sendOfferNow]);

  // 1. Load authorized room config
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

  // 2. Request camera & microphone permissions immediately on open
  const requestMediaPermissions = useCallback(
    async (preferredFacing: 'user' | 'environment' = 'user') => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setPermissionState('denied');
        setPermissionMessage(
          'Camera and microphone require HTTPS and a modern browser (Safari, Chrome, or Edge).'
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
        const hasAudio = stream.getAudioTracks().length > 0;
        const hasVideo = stream.getVideoTracks().length > 0;
        micOnRef.current = hasAudio;
        camOnRef.current = hasVideo;
        setMicOn(hasAudio);
        setCamOn(hasVideo);
        refreshLocalPreview();
        setPermissionState('granted');
        return stream;
      } catch (bothErr) {
        try {
          const audioOnly = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
          stopOld(localCamRef.current);
          localCamRef.current = audioOnly;
          micOnRef.current = true;
          camOnRef.current = false;
          setMicOn(true);
          setCamOn(false);
          refreshLocalPreview();
          setPermissionState('partial');
          setPermissionMessage(
            'Microphone is ready, but camera could not be opened. You can tap Video On anytime to retry.'
          );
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
              'Camera is ready, but microphone could not be opened. You can tap Unmute anytime to retry.'
            );
            return videoOnly;
          } catch {
            micOnRef.current = false;
            camOnRef.current = false;
            setMicOn(false);
            setCamOn(false);
            refreshLocalPreview();
            setPermissionState('denied');
            setPermissionMessage(describeMediaError(bothErr, 'camera'));
            return null;
          }
        }
      }
    },
    [refreshLocalPreview]
  );

  useEffect(() => {
    if (!roomAccess) return;
    void requestMediaPermissions('user');
  }, [roomAccess, requestMediaPermissions]);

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
        if (el && el.srcObject && allowPlay) {
          el.muted = false;
          const p = el.play();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        }
      }
      setAutoplayBlocked(false);
    },
    [speakerMuted]
  );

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
    camVideoSenderRef.current = null;
    camAudioSenderRef.current = null;
    screenSendersRef.current = [];
    pendingIceRef.current = [];
    makingOfferRef.current = false;
    ignoreOfferRef.current = false;
    renegotiationPendingRef.current = false;
    renegotiateRetriesRef.current = 0;
    remoteTracksByIdRef.current.clear();
    remoteStreamByTrackIdRef.current.clear();
    setRemoteCamVideoStream(null);
    setRemoteMicAudioStream(null);
    setRemoteScreenVideoStream(null);
    setRemoteScreenAudioStream(null);
  }, []);

  const teardownAll = useCallback(() => {
    callStartedRef.current = false;
    try {
      esRef.current?.close();
    } catch {
      // ignore
    }
    esRef.current = null;
    cleanupPeerConnection();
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
  }, [cleanupPeerConnection]);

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

  const attachLocalTracksToPc = useCallback((pc: RTCPeerConnection) => {
    camVideoSenderRef.current = null;
    camAudioSenderRef.current = null;
    screenSendersRef.current = [];

    const cam = localCamRef.current;
    if (cam) {
      for (const track of cam.getTracks()) {
        if (track.readyState !== 'live') continue;
        if (pc.getSenders().some((s) => s.track?.id === track.id)) continue;
        const sender = pc.addTrack(track, cam);
        if (track.kind === 'video') camVideoSenderRef.current = sender;
        if (track.kind === 'audio') camAudioSenderRef.current = sender;
      }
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
        { urls: 'stun:stun.cloudflare.com:3478' },
      ];
      const pc = new RTCPeerConnection({ iceServers, iceCandidatePoolSize: 4 });
      pcRef.current = pc;

      pc.onicecandidate = (event) => {
        if (!event.candidate) return;
        void sendVideoCallSignal(roomCode, role, {
          fromPeerId: myPeerIdRef.current,
          targetPeerId,
          type: 'ice-candidate',
          payload: event.candidate.toJSON(),
        }).catch(() => {});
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
        track.onunmute = () => syncRemoteStreams();
        track.onmute = () => syncRemoteStreams();
        syncRemoteStreams();
      };

      pc.onconnectionstatechange = () => {
        const state = pc.connectionState;
        if (state === 'connected') {
          setConnectionStatus('connected');
          void broadcastMediaState();
        } else if (state === 'connecting' || state === 'new') {
          setConnectionStatus('connecting');
        } else if (state === 'disconnected') {
          setConnectionStatus('reconnecting');
        } else if (state === 'failed') {
          setConnectionStatus('reconnecting');
          try {
            pc.restartIce();
          } catch {
            // ignore
          }
        } else if (state === 'closed') {
          setConnectionStatus('waiting');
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
      role,
      roomCode,
      scheduleRenegotiation,
      syncRemoteStreams,
    ]
  );

  // Join call: unlock Safari audio & connect SSE signaling
  const handleJoinCall = useCallback(() => {
    if (!roomAccess) return;
    unlockSafariAudio();
    callStartedRef.current = true;
    setPhase('incall');
    setConnectionStatus('waiting');

    const myId = myPeerIdRef.current;
    const sseUrl = `/api/video-call/rooms/${encodeURIComponent(roomCode)}/events?peerId=${encodeURIComponent(
      myId
    )}&asRole=${encodeURIComponent(role)}`;

    try {
      esRef.current?.close();
    } catch {
      // ignore
    }

    const es = new EventSource(sseUrl, { withCredentials: true });
    esRef.current = es;

    es.addEventListener('connected', (evt) => {
      try {
        const data = JSON.parse((evt as MessageEvent).data) as {
          peers: Array<{ peerId: string; role: string; displayName: string }>;
        };
        const others = (data.peers || []).filter((p) => p.peerId !== myId);
        if (others.length > 0) {
          const target = others[others.length - 1];
          remotePeerNameRef.current = target.displayName;
          setRemotePeerName(target.displayName);
          setRemotePeerRole(target.role);
          setConnectionStatus('connecting');
          createPeerConnection(target.peerId);
          void broadcastMediaState();
          // Ensure offer fires even if zero local tracks were available
          scheduleRenegotiation();
        }
      } catch {
        // ignore parse error
      }
    });

    es.addEventListener('peer-joined', (evt) => {
      try {
        const data = JSON.parse((evt as MessageEvent).data) as {
          peerId: string;
          role: string;
          displayName: string;
        };
        if (data.peerId === myId) return;
        remotePeerNameRef.current = data.displayName;
        setRemotePeerName(data.displayName);
        setRemotePeerRole(data.role);
        setConnectionStatus('connecting');
        createPeerConnection(data.peerId);
        void broadcastMediaState();
        scheduleRenegotiation();
        onNotify?.('info', `${data.displayName} joined the video call.`);
      } catch {
        // ignore
      }
    });

    es.addEventListener('peer-left', (evt) => {
      try {
        const data = JSON.parse((evt as MessageEvent).data) as { peerId: string };
        if (remotePeerIdRef.current === data.peerId) {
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
      } catch {
        // ignore
      }
    });

    es.addEventListener('signal', async (evt) => {
      try {
        const env = JSON.parse((evt as MessageEvent).data) as {
          fromPeerId: string;
          fromRole: string;
          fromName: string;
          type: string;
          payload: unknown;
        };
        if (env.fromPeerId === myId) return;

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

          if (offerCollision && isPoliteRef.current && pc.signalingState !== 'stable') {
            await Promise.all([
              pc.setLocalDescription({ type: 'rollback' }),
              pc.setRemoteDescription(desc),
            ]);
          } else {
            await pc.setRemoteDescription(desc);
          }

          while (pendingIceRef.current.length > 0) {
            const candidate = pendingIceRef.current.shift();
            if (candidate) {
              try {
                await pc.addIceCandidate(candidate);
              } catch {
                // ignore stale candidate
              }
            }
          }

          if (env.type === 'offer') {
            await pc.setLocalDescription();
            if (pc.localDescription) {
              await sendVideoCallSignal(roomCode, role, {
                fromPeerId: myId,
                targetPeerId: env.fromPeerId,
                type: 'answer',
                payload: pc.localDescription,
              });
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
              await pc.addIceCandidate(candidate);
            } catch {
              // ignore transient ICE failure
            }
          } else {
            pendingIceRef.current.push(candidate);
          }
        }
      } catch {
        // keep SSE stream alive
      }
    });

    es.onerror = () => {
      if (callStartedRef.current) {
        setConnectionStatus('reconnecting');
      }
    };
  }, [
    broadcastMediaState,
    cleanupPeerConnection,
    createPeerConnection,
    onNotify,
    role,
    roomAccess,
    roomCode,
    scheduleRenegotiation,
    syncRemoteStreams,
    unlockSafariAudio,
  ]);

  // ==========================================
  // MUTE / UNMUTE (RE-REQUESTS MIC IF NEEDED)
  // ==========================================
  const handleToggleMic = useCallback(async () => {
    setInlineNotice(null);
    let cam = localCamRef.current;
    let audioTrack = cam?.getAudioTracks().find((t) => t.readyState === 'live') || null;

    if (!audioTrack) {
      // If user wants to turn mic ON and no live track exists, ask browser for mic right now!
      if (!navigator.mediaDevices?.getUserMedia) {
        showError('Microphone access is not available in this browser.');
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
        const pc = pcRef.current;
        if (pc && pc.signalingState !== 'closed') {
          if (camAudioSenderRef.current) {
            await camAudioSenderRef.current.replaceTrack(audioTrack);
          } else {
            camAudioSenderRef.current = pc.addTrack(audioTrack, cam);
            scheduleRenegotiation();
          }
        }
        micOnRef.current = true;
        setMicOn(true);
        refreshLocalPreview();
        void broadcastMediaState();
        return;
      } catch (err) {
        showError(describeMediaError(err, 'mic'));
        return;
      }
    }

    const next = !micOnRef.current;
    cam!.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
    micOnRef.current = next;
    setMicOn(next);
    void broadcastMediaState();
  }, [broadcastMediaState, refreshLocalPreview, scheduleRenegotiation, showError]);

  // ==========================================
  // VIDEO OFF / ON (RE-REQUESTS CAMERA IF NEEDED)
  // ==========================================
  const handleToggleCam = useCallback(async () => {
    setInlineNotice(null);
    let cam = localCamRef.current;
    let videoTrack = cam?.getVideoTracks().find((t) => t.readyState === 'live') || null;

    if (!videoTrack) {
      if (!navigator.mediaDevices?.getUserMedia) {
        showError('Camera access is not available in this browser.');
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
        const pc = pcRef.current;
        if (pc && pc.signalingState !== 'closed') {
          if (camVideoSenderRef.current) {
            await camVideoSenderRef.current.replaceTrack(videoTrack);
          } else {
            camVideoSenderRef.current = pc.addTrack(videoTrack, cam);
            scheduleRenegotiation();
          }
        }
        camOnRef.current = true;
        setCamOn(true);
        refreshLocalPreview();
        void broadcastMediaState();
        return;
      } catch (err) {
        showError(describeMediaError(err, 'camera'));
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
  }, [broadcastMediaState, refreshLocalPreview, scheduleRenegotiation, showError]);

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
      const oldVideoTracks = cam.getVideoTracks();
      oldVideoTracks.forEach((t) => {
        cam.removeTrack(t);
        t.stop();
      });
      cam.addTrack(newVideoTrack);
      newVideoTrack.enabled = camOnRef.current;

      const pc = pcRef.current;
      if (pc && pc.signalingState !== 'closed') {
        if (camVideoSenderRef.current) {
          await camVideoSenderRef.current.replaceTrack(newVideoTrack);
        } else {
          camVideoSenderRef.current = pc.addTrack(newVideoTrack, cam);
          scheduleRenegotiation();
        }
      }

      facingModeRef.current = nextFacing;
      setFacingMode(nextFacing);
      refreshLocalPreview();
      void broadcastMediaState();
    } catch (err) {
      showError(describeMediaError(err, 'camera'));
    }
  }, [broadcastMediaState, refreshLocalPreview, scheduleRenegotiation, showError]);

  // ==========================================
  // SCREEN SHARING WITH AUDIO (RELIABLE RENEGOTIATION)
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
    if (isSharingRef.current) {
      stopScreenShare();
      return;
    }

    if (!hasDisplayMediaApi()) {
      showError(
        isIOSBrowser()
          ? 'Apple Safari on iPhone/iPad blocks web screen sharing. Use the Flip Camera button to show charts, or join from Mac/Windows/Android to share your screen.'
          : 'Screen sharing is not supported in this browser.'
      );
      return;
    }

    let screenStream: MediaStream;
    let audioCaptured = false;

    try {
      try {
        // Simple cross-browser constraints work reliably across Chrome, Edge, Brave & macOS Safari
        screenStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: true,
        });
        audioCaptured = screenStream.getAudioTracks().length > 0;
      } catch (firstErr) {
        const name = (firstErr as { name?: string })?.name || '';
        const msg = (firstErr as { message?: string })?.message || '';
        if (name === 'NotAllowedError' || name === 'AbortError' || /display-capture/i.test(msg)) {
          showError(describeMediaError(firstErr, 'screen'));
          return;
        }
        // Fallback without audio when a browser rejects audio capture for screen share
        screenStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: false,
        });
        audioCaptured = false;
      }
    } catch (err) {
      showError(describeMediaError(err, 'screen'));
      return;
    }

    const videoTrack = screenStream.getVideoTracks()[0];
    if (!videoTrack) {
      screenStream.getTracks().forEach((t) => t.stop());
      showError('No screen video track was selected.');
      return;
    }

    if (videoTrack.readyState !== 'live') {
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

    await broadcastMediaState();
    // Re-send metadata once renegotiated so remote assigns exact stream/track IDs
    window.setTimeout(() => void broadcastMediaState(), 600);
    onNotify?.(
      'success',
      audioCaptured
        ? 'Sharing your screen with audio.'
        : 'Sharing your screen. Check "Share tab audio" in your browser picker if you want sound too.'
    );
  }, [broadcastMediaState, onNotify, scheduleRenegotiation, showError, stopScreenShare]);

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

  // Sync fullscreen state with native browser events & allow Escape to exit single-window fullscreen
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && focusedTile) {
        setFocusedTile(null);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [focusedTile]);

  // Clear single-window fullscreen cleanly if a shared screen stops
  useEffect(() => {
    if (focusedTile === 'remote-screen' && (!remoteScreenVideoStream || remoteMeta?.isSharingScreen === false)) {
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
                <div className="rounded-xl bg-amber-500/15 border border-amber-400/30 p-3 text-xs text-amber-100 flex items-start justify-between gap-3">
                  <p className="leading-relaxed">{inlineNotice || permissionMessage}</p>
                  <button
                    type="button"
                    onClick={() => void requestMediaPermissions(facingMode)}
                    className="shrink-0 min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-400 text-[#19122B] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Retry
                  </button>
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

              <div className="rounded-xl bg-white/5 border border-white/10 p-4 space-y-2.5 text-xs text-white/80">
                <div className="flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>Live peer-to-peer call only — no recording or video storage.</span>
                </div>
                <div className="flex items-start gap-2">
                  <MonitorUp className="w-4 h-4 text-[#C4B5FD] shrink-0 mt-0.5" />
                  <span>
                    {canDisplayMedia && !isIOSBrowser()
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
  // ACTIVE IN-CALL VIEW (PERSISTENT AUDIO + SIDE-BY-SIDE VIDEO & SCREEN SHARE)
  // ==========================================
  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-[100] bg-[#0B0716] text-white flex flex-col overflow-hidden"
    >
      {/* Dedicated persistent audio elements so turning Video Off NEVER mutes voice */}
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
        <div className="bg-amber-500/20 border-b border-amber-400/30 px-4 py-2 text-xs text-amber-100 flex items-center justify-between gap-3 shrink-0">
          <span>{inlineNotice}</span>
          <button
            type="button"
            onClick={() => setInlineNotice(null)}
            className="p-1 text-amber-100/80 hover:text-white cursor-pointer"
            aria-label="Dismiss notice"
          >
            <X className="w-4 h-4" />
          </button>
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
                        ? 'Connecting camera…'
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
                {(!micOn || !hasLiveMic) && <MicOff className="w-3.5 h-3.5 text-red-400" />}
                <span>You</span>
                <span className="text-white/60 text-[10px] capitalize">· {role}</span>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Bottom Control Bar — Clear Labels & ≥48px Touch Targets */}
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
            {micOn && hasLiveMic ? <Mic className="w-4 h-4 sm:w-5 sm:h-5" /> : <MicOff className="w-4 h-4 sm:w-5 sm:h-5" />}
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
