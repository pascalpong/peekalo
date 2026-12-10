import Feather from '@expo/vector-icons/Feather';
import { preventScreenCaptureAsync, allowScreenCaptureAsync, enableAppSwitcherProtectionAsync, disableAppSwitcherProtectionAsync } from 'expo-screen-capture';
import { useFocusEffect } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState, Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { apiRequest, getSharingClient, newIdempotencyKey, resolveApiUrl, SharingError } from '../lib/sharing-client';
import { colors, tokens } from './ui';
import { captureGuard, captureGuardAllowsReveal } from '../lib/capture-guard';
import { loadPrivatePhoto } from '../lib/private-photo';

type Lease = { leaseId: string; mediaUrl: string; grantedMs: number; remainingMs: number; expiresAt: string };
type Reveal = { uri: string; authorization: string; deadline: number; remainingMs: number };
type MediaSource = Reveal & { turn: number };

// Expo's iOS app-switcher setting is global. Finish an old focus's native
// cleanup before a new focus can enable protection and permit media.
let protectionQueue: Promise<void> = Promise.resolve();
function serializeProtection(operation: () => Promise<void>) {
  const pending = protectionQueue.then(operation);
  protectionQueue = pending.catch(() => undefined);
  return pending;
}

function ReceivedVideo({ source, reveal, canPlay, onReady, onError, position, pausePlayback }: { source: MediaSource; reveal: Reveal | null; canPlay: () => boolean; onReady: (ready: boolean) => void; onError: () => void; position: { current: number }; pausePlayback: { current: (() => void) | null } }) {
  const player = useVideoPlayer({ uri: source.uri, headers: { Authorization: source.authorization }, useCaching: false }, p => {
    p.allowsExternalPlayback = false;
    p.loop = false;
    // Keep Android's startup/rebuffer target below a two-second prepaid slice.
    if (Platform.OS === 'android') p.bufferOptions = { preferredForwardBufferDuration: 1, minBufferForPlayback: 0.1 };
    p.currentTime = position.current;
    p.timeUpdateEventInterval = 0.1;
  });
  const pause = useCallback(() => {
    // A failed position read must never prevent the audio pause itself.
    try { const current = player.currentTime; if (Number.isFinite(current) && current >= 0) position.current = current; } catch { /* The native player may already be unavailable. */ }
    try { player.pause(); } catch { /* Already released or interrupted. */ }
  }, [player, position]);
  useLayoutEffect(() => {
    const status = () => {
      if (player.status === 'error') { pause(); onError(); return; }
      const ready = player.status === 'readyToPlay';
      onReady(ready);
      if (ready && reveal && canPlay()) player.play();
      else pause();
    };
    const subscription = player.addListener('statusChange', status);
    status();
    const time = player.addListener('timeUpdate', e => { if (Number.isFinite(e.currentTime) && e.currentTime >= 0) position.current = e.currentTime; });
    return () => {
      // Layout cleanup runs before useVideoPlayer's passive auto-release. The
      // parent may already have captured/reset this position during sign-out.
      if (pausePlayback.current === pause) { pause(); pausePlayback.current = null; }
      else { try { player.pause(); } catch { /* Already stopped/released. */ } }
      subscription.remove(); time.remove();
    };
  }, [canPlay, onError, onReady, pause, pausePlayback, player, position, reveal]);
  useLayoutEffect(() => {
    // A fresh grant may arrive in the same commit as local expiry. Resume the
    // existing player only after that grant has restored the callback.
    pausePlayback.current = pause;
    if (reveal && canPlay() && player.status === 'readyToPlay') player.play();
    else pause();
  }, [canPlay, pause, pausePlayback, player, reveal]);
  return <VideoView player={player} style={StyleSheet.absoluteFill} nativeControls={false} contentFit="contain"
    surfaceType="textureView" allowsPictureInPicture={false} fullscreenOptions={{ enable: false }} />;
}

export function ReceivedMoment({ postId, kind, ownerPreview = false }: { postId: string; kind: 'photo' | 'video'; ownerPreview?: boolean }) {
  const [protectedScreen, setProtectedScreen] = useState(false);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  // One transport per deliberate hold: lease gaps cover/pause it without
  // restarting native buffering. Release/auth/navigation still discard it.
  const [mediaSource, setMediaSource] = useState<MediaSource | null>(null);
  const [photoData, setPhotoData] = useState<{ uri: string; turn: number } | null>(null);
  const photoRequest = useRef<AbortController | null>(null);
  const [mediaReady, setMediaReady] = useState(false);
  const ready = useRef(false);
  const [remaining, setRemaining] = useState<number | null>(null);
  const statusRequest = useRef<AbortController | null>(null);
  const statusTurn = useRef(0);
  const allowanceReady = useRef(false);
  const [message, setMessage] = useState('Hold to reveal. Release to hide.');
  const [busy, setBusy] = useState(false);
  const session = useRef(newIdempotencyKey());
  const videoPosition = useRef(0);
  const pausePlayback = useRef<(() => void) | null>(null);
  const epoch = useRef(0);
  const held = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ownerHoldTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeLease = useRef<Reveal | null>(null);
  const abort = useRef<AbortController | null>(null);
  const bounds = useRef({ width: 0, height: 0 });
  const expiry = useRef<ReturnType<typeof setTimeout> | null>(null);
  const identity = useRef<string | null>(null);
  const mounted = useRef(true);

  const pauseVideo = useCallback(() => {
    const pause = pausePlayback.current;
    pausePlayback.current = null;
    pause?.();
  }, []);
  const stop = useCallback(() => {
    pauseVideo();
    epoch.current++;
    held.current = false;
    abort.current?.abort();
    abort.current = null;
    photoRequest.current?.abort();
    photoRequest.current = null;
    if (timer.current) clearTimeout(timer.current);
    if (ownerHoldTimer.current) clearTimeout(ownerHoldTimer.current);
    ownerHoldTimer.current = null;
    if (expiry.current) clearTimeout(expiry.current);
    timer.current = null;
    expiry.current = null;
    // Release discards unused prepaid time, without retaining another
    // account's media URL or bearer credential for the next hold.
    const lease = activeLease.current;
    activeLease.current = null;
    if (mounted.current) {
      if (lease) setRemaining(lease.remainingMs);
      setReveal(null);
      setMediaSource(null);
      setPhotoData(null);
      ready.current = false;
      setMediaReady(false);
      setBusy(false);
      setMessage(lease?.remainingMs === 0 ? 'Your viewing time is used up.' : 'Hold to reveal. Release to hide.');
    }
  }, [pauseVideo]);

  const refreshStatus = useCallback(async () => {
    statusRequest.current?.abort();
    const controller = new AbortController();
    statusRequest.current = controller;
    const turn = ++statusTurn.current;
    const viewer = identity.current;
    allowanceReady.current = false;
    setRemaining(null);
    if (!viewer) { setMessage('Sign in to view this moment.'); return; }
    setMessage(ownerPreview ? 'Checking owner preview access…' : 'Checking your viewing time…');
    const current = () => mounted.current && !controller.signal.aborted && statusTurn.current === turn && identity.current === viewer;
    try {
      const result = await apiRequest<{ remainingMs: number; kind: string; state: string }>(ownerPreview ? '/api/view/owner/status' : '/api/view/direct/status', {
        body: { postId }, signal: controller.signal, expectedAccountId: viewer,
      });
      if (!current()) return;
      if (!Number.isInteger(result.remainingMs) || result.remainingMs < 0 || result.remainingMs > 10_000 || result.kind !== kind || !['available', 'exhausted'].includes(result.state) || (result.state === 'exhausted') !== (result.remainingMs === 0)) throw new Error('Invalid allowance');
      setRemaining(result.remainingMs);
      allowanceReady.current = result.remainingMs > 0;
      setMessage(result.remainingMs === 0 ? 'Your viewing time is used up.' : 'Hold to reveal. Release to hide.');
    } catch (error) {
      if (current()) setMessage(error instanceof SharingError ? error.message : 'Cannot check your viewing time. Try again.');
    } finally { if (current()) statusRequest.current = null; }
  }, [kind, ownerPreview, postId]);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; stop(); };
  }, [stop]);

  useFocusEffect(useCallback(() => {
    let alive = true;
    let authRevision = 0;
    let unsubscribe: (() => void) | undefined;
    const setup = new AbortController();
    const unsubscribeCapture = Platform.OS === 'android' ? captureGuard.subscribe(() => {
      if (!captureGuardAllowsReveal()) stop();
    }) : undefined;
    const key = `received-${newIdempotencyKey()}`;
    let released = false;
    const releaseProtection = () => {
      if (released) return;
      released = true;
      void serializeProtection(async () => {
        try { await allowScreenCaptureAsync(key); }
        finally { if (Platform.OS === 'ios') await disableAppSwitcherProtectionAsync(); }
      }).catch(() => undefined);
    };
    setProtectedScreen(false);
    void (async () => {
      try {
        await serializeProtection(async () => {
          await preventScreenCaptureAsync(key);
          if (Platform.OS === 'ios') await enableAppSwitcherProtectionAsync(1);
        });
        if (!alive) return;
        const client = await getSharingClient(setup.signal);
        if (!alive) return;
        const { data: subscription } = client.auth.onAuthStateChange((event, session) => {
          if (!alive) return;
          authRevision++;
          const next = session?.user.id ?? null;
          if (next !== identity.current || event === 'SIGNED_OUT') {
            identity.current = next;
            stop();
            videoPosition.current = 0;
            statusRequest.current?.abort(); statusTurn.current++; allowanceReady.current = false;
            setRemaining(null);
            setMessage(next ? 'Checking your viewing time…' : 'Sign in to view this moment.');
            void Promise.resolve().then(() => { if (alive) void refreshStatus(); });
          }
        });
        unsubscribe = () => subscription.subscription.unsubscribe();
        const revision = authRevision;
        const { data, error } = await client.auth.getSession();
        if (!alive) return;
        if (error) throw error;
        if (revision === authRevision) identity.current = data.session?.user.id ?? null;
        setProtectedScreen(true);
        await refreshStatus();
      } catch { releaseProtection(); if (alive) setMessage('Protected viewing couldn’t start. Close and try again.'); }
    })();
    const change = AppState.addEventListener('change', state => {
      if (state !== 'active') { stop(); statusRequest.current?.abort(); statusTurn.current++; allowanceReady.current = false; setRemaining(null); }
      else if (alive) void refreshStatus();
    });
    const blur = Platform.OS === 'android' ? AppState.addEventListener('blur', stop) : null;
    return () => {
      alive = false;
      setup.abort();
      statusRequest.current?.abort(); statusTurn.current++; allowanceReady.current = false;
      unsubscribe?.();
      unsubscribeCapture?.();
      stop();
      identity.current = null;
      if (mounted.current) setProtectedScreen(false);
      change.remove(); blur?.remove();
      releaseProtection();
    };
  }, [refreshStatus, stop]));

  const start = async (duration?: number) => {
    if (!protectedScreen || !allowanceReady.current || !captureGuardAllowsReveal() || held.current || AppState.currentState !== 'active') return;
    statusRequest.current?.abort(); statusTurn.current++;
    held.current = true;
    if (ownerPreview) {
      // A hold gets its own owner delivery window. A later hold must never
      // revive the first source URL from an earlier preview session.
      session.current = newIdempotencyKey();
      ownerHoldTimer.current = setTimeout(stop, 10_000);
    }
    const current = ++epoch.current;
    const viewer = identity.current;
    setBusy(true);
    setMessage('Opening your moment…');
    const controller = new AbortController();
    abort.current = controller;
    const valid = () => mounted.current && captureGuardAllowsReveal() && held.current && epoch.current === current && identity.current === viewer && !controller.signal.aborted && AppState.currentState === 'active';
    let pending = false;
    let source: MediaSource | null = null;
    // Bound loading failures to four prepaid seconds; never refund server time.
    let loadingSlices = 0;
    ready.current = false;
    setMediaReady(false);
    let renewalWaitStarted: number | null = null;
    try {
      const client = await getSharingClient(controller.signal);
      const { data, error } = await client.auth.getSession();
      if (!valid()) return;
      if (error || !data.session || data.session.user.id !== viewer) throw new SharingError('Please sign in again.');
      const authorization = `Bearer ${data.session.access_token}`;
      const tick = async () => {
        if (!valid() || pending) return;
        if (!ready.current && loadingSlices >= 2) return;
        if (timer.current) clearTimeout(timer.current);
        timer.current = null;
        pending = true;
        const sentAt = performance.now();
        const previous = activeLease.current;
        try {
          const response = await apiRequest<Lease>(ownerPreview ? '/api/view/owner/lease' : '/api/view/direct', {
            body: { postId, sessionId: session.current, requestId: newIdempotencyKey() }, signal: controller.signal, expectedAccountId: viewer ?? undefined,
          });
          if (!valid()) return;
          const serverExpires = Date.parse(response.expiresAt);
          if (typeof response.leaseId !== 'string' || !/^[a-f0-9-]{36}$/i.test(response.leaseId) ||
            !Number.isFinite(response.grantedMs) || response.grantedMs <= 0 || response.grantedMs > 2_000 ||
            !Number.isFinite(response.remainingMs) || response.remainingMs < 0 || response.remainingMs > 10_000 || !Number.isFinite(serverExpires)) throw new Error('Invalid viewing allowance');
          const mediaUrl = new URL(response.mediaUrl, resolveApiUrl('/'));
          if (mediaUrl.origin !== new URL(resolveApiUrl('/')).origin || mediaUrl.pathname !== `/api/view/${ownerPreview ? 'owner/media' : 'media'}/${response.leaseId}` || mediaUrl.search || mediaUrl.hash) throw new Error('Invalid delivery path');
          const now = performance.now();
          const deadline = Math.min(Math.max(sentAt, previous?.deadline ?? 0) + response.grantedMs, now + Math.max(0, serverExpires - Date.now()));
          const lease: Reveal = {
            uri: source?.uri ?? mediaUrl.toString(),
            authorization, deadline, remainingMs: response.remainingMs,
          };
          activeLease.current = lease;
          renewalWaitStarted = null;
          setRemaining(Math.min(10_000, lease.remainingMs + Math.max(0, deadline - now)));
          if (deadline <= now) { stop(); return; }
          if (!source) { source = { ...lease, turn: current }; setMediaSource(source); }
          if (!ready.current) loadingSlices++;
          setBusy(!ready.current);
          setReveal(lease);
          setMessage(ready.current ? 'Revealed · release to hide' : 'Loading your moment…');
          if (expiry.current) clearTimeout(expiry.current);
          expiry.current = setTimeout(() => {
            if (!valid()) return;
            pauseVideo();
            setReveal(null);
            setRemaining(lease.remainingMs);
            if (!ready.current && loadingSlices >= 2) { stop(); setMessage('The moment couldn’t load. Hold to try again.'); return; }
            if (duration !== undefined || lease.remainingMs === 0) { stop(); return; }
            setBusy(true);
            setMessage('Opening your next glimpse…');
            if (!pending) void tick();
          }, Math.max(0, Math.min(duration ?? Infinity, deadline - performance.now())));
          if (duration === undefined && lease.remainingMs > 0) {
            timer.current = setTimeout(() => { void tick(); }, Math.max(0, deadline - performance.now() - 600));
          }
        } catch (error) {
          if (!valid()) return;
          if (error instanceof SharingError && error.code === 'renew_later') {
            renewalWaitStarted ??= performance.now();
            if (performance.now() - renewalWaitStarted < 3_000) {
              timer.current = setTimeout(() => { void tick(); }, 100);
              return;
            }
          }
          stop();
          setMessage(error instanceof SharingError ? error.message : 'This moment is unavailable. Try again in a moment.');
          if (error instanceof SharingError && error.code === 'exhausted') { allowanceReady.current = false; setRemaining(0); }
          else if (error instanceof SharingError && ['unavailable', 'suspended', 'blocked', 'moderation_pending', 'rejected', 'taken_down', 'unauthorized', 'account_changed', 'sign_in_required'].includes(error.code)) { allowanceReady.current = false; setRemaining(null); }
        } finally { pending = false; }
      };
      await tick();
    } catch { if (valid()) { stop(); setMessage('Sign in to view this moment.'); } }
  };

  useEffect(() => {
    if (!reveal) return;
    const ticker = setInterval(() => {
      if (!held.current || activeLease.current !== reveal) return;
      const left = reveal.deadline - performance.now();
      setRemaining(Math.max(0, Math.min(10_000, reveal.remainingMs + Math.max(0, left))));
      if (left <= 0) {
        pauseVideo();
        setReveal(null);
        setMessage('Opening your next glimpse…');
      }
    }, 50);
    return () => clearInterval(ticker);
  }, [pauseVideo, reveal]);

  const canPlay = useCallback(() => Boolean(mediaSource && mediaSource.turn === epoch.current && held.current && ready.current &&
    captureGuardAllowsReveal() && AppState.currentState === 'active' && activeLease.current && activeLease.current.deadline > performance.now()), [mediaSource]);
  const mediaReadyChanged = useCallback((value: boolean) => {
    if (!mediaSource || mediaSource.turn !== epoch.current || !held.current || !captureGuardAllowsReveal() || AppState.currentState !== 'active') return;
    ready.current = value;
    setMediaReady(value);
    const visible = value && activeLease.current && activeLease.current.deadline > performance.now();
    if (visible) { setBusy(false); setMessage('Revealed · release to hide'); }
    else { pauseVideo(); setBusy(true); setMessage('Loading your moment…'); }
  }, [mediaSource, pauseVideo]);
  const mediaFailed = useCallback(() => {
    if (!mediaSource || mediaSource.turn !== epoch.current || !held.current) return;
    stop(); setMessage('The moment couldn’t load. Hold to try again.');
  }, [mediaSource, stop]);
  useEffect(() => {
    if (kind !== 'photo' || !mediaSource) return;
    const controller = new AbortController();
    const current = () => mounted.current && !controller.signal.aborted && mediaSource.turn === epoch.current && held.current &&
      captureGuardAllowsReveal() && AppState.currentState === 'active';
    // A stop can fence this committed source before its passive effect runs.
    // Do not begin even the authorized transport from that obsolete hold.
    if (!current()) { controller.abort(); return; }
    photoRequest.current = controller;
    void loadPrivatePhoto({ uri: mediaSource.uri, authorization: mediaSource.authorization, expectedOrigin: resolveApiUrl('/'), ownerPreview, signal: controller.signal })
      .then(uri => { if (current()) setPhotoData({ uri, turn: mediaSource.turn }); })
      .catch(() => { if (current()) mediaFailed(); });
    return () => {
      controller.abort();
      if (photoRequest.current === controller) photoRequest.current = null;
    };
  }, [kind, mediaFailed, mediaSource, ownerPreview]);
  return <View style={styles.section}>
    <View style={styles.viewerHeader}><Text style={styles.viewerLabel}>{ownerPreview ? 'OWNER PREVIEW' : 'UP TO 10 SECONDS TOTAL'}</Text><Text style={styles.budget}>{ownerPreview ? 'No recipient time spent' : remaining === null ? 'Viewing time not checked' : `${(Math.ceil(remaining / 100) / 10).toFixed(1)}s left`}</Text></View>
    <View style={styles.card} accessible accessibilityRole="button" accessibilityLabel="Hold to reveal this moment"
      accessibilityHint={ownerPreview ? "Release to hide. This is your own moment; no recipient time is spent." : "Release to hide. Ten seconds total across all holds."}
      onLayout={e => { bounds.current = e.nativeEvent.layout; }}
      onStartShouldSetResponder={() => protectedScreen && remaining !== null && remaining > 0}
      onResponderGrant={e => { if (e.nativeEvent.touches.length === 1) void start(); }}
      onResponderStart={e => { if (e.nativeEvent.touches.length !== 1) stop(); }}
      onResponderRelease={stop} onResponderTerminate={stop} onResponderTerminationRequest={() => true}
      onResponderMove={e => {
        const { locationX: x, locationY: y, touches } = e.nativeEvent;
        if (touches.length !== 1 || x < 0 || y < 0 || x > bounds.current.width || y > bounds.current.height) stop();
      }}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {mediaSource ? <View style={[StyleSheet.absoluteFill, { opacity: reveal && mediaReady ? 1 : 0 }]}>
          {kind === 'photo' ? photoData?.turn === mediaSource.turn ? <Image source={{ uri: photoData.uri }}
            style={StyleSheet.absoluteFill} resizeMode="contain" onLoad={() => mediaReadyChanged(true)} onError={mediaFailed} /> : null
            : <ReceivedVideo source={mediaSource} reveal={reveal} canPlay={canPlay} onReady={mediaReadyChanged} onError={mediaFailed} position={videoPosition} pausePlayback={pausePlayback} />}
        </View> : null}
        {!reveal || !mediaReady ? <View style={styles.cover}><View style={styles.coverIcon}><Feather name="eye-off" size={28} color={colors.text} /></View><Text style={styles.prompt}>{busy ? 'Opening…' : remaining === null ? 'Checking viewing time' : remaining <= 0 ? 'Time used up' : 'Hold to reveal'}</Text>
          {!busy && remaining !== null && remaining > 0 && <Text style={styles.coverHint}>Release to hide</Text>}
        </View> : null}
      </View>
    </View>
    <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text>
    <Pressable accessibilityRole="button" disabled={!protectedScreen || remaining === null || remaining <= 0} style={styles.button} onPress={() => { void start(1000); }}>
      <Text style={styles.buttonText}>Reveal for 1 second</Text>
    </Pressable>
    {!held.current && <Pressable accessibilityRole="button" style={styles.button} onPress={() => { stop(); void refreshStatus(); }}><Text style={styles.buttonText}>{ownerPreview ? 'Check preview access' : 'Check viewing time again'}</Text></Pressable>}
    <Text style={styles.note}>{ownerPreview ? 'Owner preview does not change recipients’ viewing time.' : 'Viewing time is shared across your devices.'} Revealed content may still be photographed or retained.</Text>
  </View>;
}
const styles = StyleSheet.create({
  section: { gap: 14 },
  viewerHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingBottom: 4 },
  viewerLabel: { color: colors.muted, fontSize: 10, letterSpacing: 1.25, fontWeight: '600' },
  budget: { color: colors.text, fontSize: 15, fontVariant: ['tabular-nums'] },
  card: { width: '100%', aspectRatio: 9 / 16, backgroundColor: colors.background, borderRadius: 24, overflow: 'hidden' },
  cover: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 20, backgroundColor: colors.elevated },
  coverIcon: { width: 62, height: 62, borderRadius: 31, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, marginBottom: 8 },
  prompt: { color: colors.text, fontSize: 21, textAlign: 'center', fontFamily: tokens.font.display },
  coverHint: { color: colors.muted, fontSize: 13, textAlign: 'center' },
  message: { color: colors.text, textAlign: 'center', fontSize: 13 }, button: { minHeight: 50, borderRadius: 28, backgroundColor: colors.accent, padding: 16, alignItems: 'center' },
  buttonText: { color: colors.onAccent, fontWeight: '600' }, note: { color: colors.muted, fontSize: 11, lineHeight: 17 },
});
