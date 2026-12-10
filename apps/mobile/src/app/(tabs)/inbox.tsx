import Feather from '@expo/vector-icons/Feather';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button, colors, Eyebrow, Screen, typography } from '../../components/ui';
import { ShareCapture } from '../../components/share-capture';
import { Conversations, MomentComments } from '../../components/social';
import { ReceivedMoment } from '../../components/received-moment';
import { SafetyPanel, type SafetyTarget } from '../../components/safety';
import { AccountLookup } from '../../components/profile-access';
import { apiRequest, getSharingClient } from '../../lib/sharing-client';
import { readSocial, subscribeSocialSignals } from '../../lib/social-client';

type InboxItem = { postId: string; kind: 'photo' | 'video'; senderUsername: string | null; senderAccountId?: string; requestState: 'pending' | 'accepted'; remainingMs?: number | null };
export default function InboxScreen() {
  const route = useLocalSearchParams<{ conversationId?: string | string[]; conversationAccountId?: string | string[] }>();
  const routeConversation = typeof route.conversationId === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(route.conversationId) ? route.conversationId : undefined;
  const routeAccount = typeof route.conversationAccountId === 'string' ? route.conversationAccountId : undefined;
  const [items, setItems] = useState<InboxItem[]>([]);
  const [showMedia, setShowMedia] = useState(false);
  const [threadOpen, setThreadOpen] = useState(false);
  const [selected, setSelected] = useState<InboxItem | null>(null);
  const [commentSafety, setCommentSafety] = useState<string | null>(null);
  const [safety, setSafety] = useState<SafetyTarget | null>(null);
  const [account, setAccount] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const focused = useRef(false);
  const active = useRef(AppState.currentState === 'active');
  const identity = useRef<string | null | undefined>(undefined);
  const generation = useRef(0);
  const request = useRef<AbortController | null>(null);
  const busyAction = useRef<'refresh' | 'accept' | null>(null);
  const subscribeAuth = useRef<((client: Awaited<ReturnType<typeof getSharingClient>>) => void) | null>(null);
  const subscribeSignals = useRef<((client: Awaited<ReturnType<typeof getSharingClient>>, accountId: string) => void) | null>(null);
  const cancelRequests = useCallback(() => {
    generation.current++;
    request.current?.abort();
    request.current = null;
    busyAction.current = null;
  }, []);
  const refresh = useCallback(async () => {
    if (!focused.current || !active.current || busyAction.current === 'accept') return;
    cancelRequests();
    const controller = new AbortController();
    const turn = generation.current;
    request.current = controller;
    busyAction.current = 'refresh';
    const current = () => focused.current && active.current && !controller.signal.aborted && generation.current === turn;
    setBusy(true); setError(null); setItems([]);
    try {
      const client = await getSharingClient(controller.signal);
      if (!current()) return;
      subscribeAuth.current?.(client);
      if (!current()) return;
      const { data, error: sessionError } = await client.auth.getSession();
      if (!current()) return;
      if (sessionError) throw sessionError;
      const accountId = data.session?.user.id ?? null;
      if (identity.current !== accountId) {
        identity.current = accountId;
        setCommentSafety(null); setSelected(null); setSafety(null); setItems([]);
      }
      setSignedIn(!!accountId);
      if (!accountId) { setItems([]); return; }
      subscribeSignals.current?.(client, accountId);
      const response = await readSocial<{ items: InboxItem[] }>('/api/inbox', accountId, controller.signal);
      if (current()) {
        setItems(response.items);
        setSelected(previous => previous ? response.items.find(item => item.postId === previous.postId && item.requestState === 'accepted') ?? null : null);
      }
    } catch {
      if (current()) { setSelected(null); setCommentSafety(null); setError('Cannot load Chats. Check your connection and try again.'); }
    } finally {
      if (current()) { request.current = null; busyAction.current = null; setBusy(false); }
    }
  }, [cancelRequests]);
  useFocusEffect(useCallback(() => {
    focused.current = true;
    active.current = AppState.currentState === 'active';
    const controller = new AbortController();
    let unsubscribe: (() => void) | undefined;
    let releaseSignals: (() => void) | undefined;
    let signalAccount: string | null | undefined;
    subscribeSignals.current = (client, accountId) => {
      if (controller.signal.aborted || !active.current || signalAccount === accountId) return;
      releaseSignals?.(); signalAccount = accountId;
      releaseSignals = subscribeSocialSignals(client, accountId, () => { void refresh(); });
    };
    subscribeAuth.current = client => {
      if (controller.signal.aborted) return;
      if (unsubscribe) return;
      const { data } = client.auth.onAuthStateChange((_event, session) => {
        if (controller.signal.aborted) return;
        const accountId = session?.user.id ?? null;
        if (identity.current === accountId) return;
        if (identity.current !== undefined) router.setParams({ conversationId: undefined, conversationAccountId: undefined });
        cancelRequests();
        releaseSignals?.(); releaseSignals = undefined; signalAccount = undefined;
        identity.current = accountId;
        setCommentSafety(null); setSelected(null); setSafety(null); setItems([]); setShowMedia(false); setThreadOpen(false); setSignedIn(!!accountId); setBusy(false); setError(null);
        // Keep authenticated requests outside Supabase's synchronous auth callback.
        void Promise.resolve().then(() => { if (!controller.signal.aborted) void refresh(); });
      });
      unsubscribe = () => data.subscription.unsubscribe();
    };
    const app = AppState.addEventListener('change', value => {
      active.current = value === 'active';
      if (!active.current) {
        cancelRequests(); releaseSignals?.(); releaseSignals = undefined; signalAccount = undefined;
        setCommentSafety(null); setSelected(null); setSafety(null); setItems([]); setBusy(false);
      } else void refresh();
    });
    const poll = setInterval(() => { void refresh(); }, 15_000);
    void refresh();
    return () => {
      focused.current = false;
      controller.abort();
      unsubscribe?.();
      releaseSignals?.(); app.remove(); clearInterval(poll);
      subscribeAuth.current = null;
      subscribeSignals.current = null;
      cancelRequests();
      setCommentSafety(null); setSelected(null); setSafety(null); setItems([]); setShowMedia(false); setThreadOpen(false); setBusy(false); setError(null); setAccount(false);
    };
  }, [cancelRequests, refresh]));
  useEffect(() => { setShowMedia(false); setSelected(null); setCommentSafety(null); setSafety(null); }, [routeConversation]);
  const accept = async (item: InboxItem) => {
    // State updates are asynchronous; the ref closes the double-tap window.
    if (!focused.current || !active.current || busyAction.current || !identity.current) return;
    const accountId = identity.current;
    const controller = new AbortController();
    const turn = ++generation.current;
    request.current = controller;
    busyAction.current = 'accept';
    const current = () => focused.current && active.current && identity.current === accountId && !controller.signal.aborted && generation.current === turn;
    setBusy(true); setError(null);
    try {
      const response = await apiRequest<{ requestState: string }>(`/api/inbox/${item.postId}/accept`, { body: {}, signal: controller.signal, expectedAccountId: accountId });
      if (!current()) return;
      if (response.requestState !== 'accepted') throw new Error('Request not accepted');
      const accepted = { ...item, requestState: 'accepted' as const };
      setItems(previous => previous.map(entry => entry.postId === item.postId ? accepted : entry));
      setCommentSafety(null); setSelected(accepted);
    } catch {
      if (current()) setError('The request could not be accepted. Please try again.');
    } finally {
      if (current()) { request.current = null; busyAction.current = null; setBusy(false); }
    }
  };
  const initialConversation = routeConversation && (!routeAccount || routeAccount === identity.current) ? routeConversation : undefined;
  const selectedCurrent = !busy && selected && items.find(item => item.postId === selected.postId && item.requestState === 'accepted');
  const pendingCount = items.filter(item => item.requestState === 'pending').length;
  const senderLabel = (item: InboxItem) => item.senderUsername ? `@${item.senderUsername}` : 'Account awaiting review';
  const openSafety = (item: InboxItem) => {
    if (!focused.current || !active.current || busyAction.current || !identity.current) return;
    // Unmounting ReceivedMoment synchronously ends its reveal and video/audio.
    setCommentSafety(null); setSelected(null); setSafety({ postId: item.postId, username: item.senderUsername, accountId: item.senderAccountId });
  };
  return <Screen>
    {!threadOpen ? <><Eyebrow>Private conversations</Eyebrow>
    <Text accessibilityRole="header" style={[typography.title, styles.title]}>{selected ? `From ${senderLabel(selected)}` : 'Chats'}</Text></> : null}
    {safety && identity.current ? <SafetyPanel key={`${identity.current}:${safety.postId}`} target={safety} accountId={identity.current} backLabel="Back to Chats" onClose={() => setSafety(null)} onBlocked={() => {
      setItems(previous => previous.filter(item => safety.accountId ? item.senderAccountId !== safety.accountId : item.senderUsername !== safety.username)); setSafety(null); void refresh();
    }} /> : selected ? <>
      <Pressable accessibilityRole="button" style={styles.back} onPress={() => { setCommentSafety(null); setSelected(null); }}><Feather name="arrow-left" size={18} color={colors.text} /><Text style={typography.body}>Back to Chats</Text></Pressable>
      {selectedCurrent && commentSafety !== selected.postId ? <ReceivedMoment key={selected.postId} postId={selected.postId} kind={selected.kind} /> : null}
      {selectedCurrent ? <MomentComments key={`comments:${selected.postId}`} postId={selected.postId} accountId={identity.current!} onSafetyChange={open => setCommentSafety(open ? selected.postId : null)} /> : null}
      {!selectedCurrent ? <ActivityIndicator color={colors.text} accessibilityLabel="Checking moment access" /> : null}
      <Button secondary label="Report or block" onPress={() => openSafety(selected)} />
    </> : <>
      {!threadOpen ? <><View style={styles.actions}>
        <Button secondary label={signedIn ? 'Your account' : 'Sign in'} icon="user" onPress={() => setAccount(true)} />
        <Pressable accessibilityRole="button" accessibilityLabel="Refresh Chats" disabled={busy} onPress={() => { void refresh(); }} style={styles.refresh}><Feather name="refresh-cw" size={21} color={colors.text} /></Pressable>
      </View>
      {signedIn ? <Pressable accessibilityRole="button" accessibilityLabel={showMedia ? 'Back to conversations' : 'Shared with you'} onPress={() => setShowMedia(value => !value)} style={styles.mediaSwitch}>
        <View style={styles.sender}><Text style={typography.section}>{showMedia ? 'Back to conversations' : 'Shared with you'}</Text><Text style={typography.small}>{busy ? 'Checking media requests…' : `${pendingCount} ${pendingCount === 1 ? 'request' : 'requests'} · ${items.length} ${items.length === 1 ? 'moment' : 'moments'}`}</Text></View><Feather name={showMedia ? 'arrow-left' : 'chevron-right'} size={20} color={colors.text} />
      </Pressable> : <Text style={typography.body}>Sign in to chat and receive moments shared with your account.</Text>}</> : null}
      {signedIn && identity.current && !showMedia ? <Conversations key={`${identity.current}:${initialConversation ?? ''}`} accountId={identity.current} initialConversation={initialConversation} onThreadChange={setThreadOpen} /> : null}
      {showMedia ? <>
      <Text accessibilityRole="header" style={styles.momentsHeading}>Shared with you</Text>
      <Text style={typography.small}>Media access requests stay here even without a conversation. Accepting a conversation never accepts these requests.</Text>
      {busy && <ActivityIndicator color={colors.text} accessibilityLabel="Loading shared moments" />}
      {!busy && items.length === 0 && <View style={styles.empty}>
        <Feather name="message-circle" size={40} color={colors.text} />
        <Text style={typography.section}>Quiet, for now.</Text>
        <Text style={[typography.body, styles.center]}>{signedIn ? 'Ask a friend to share a moment with your username.' : 'Sign in to receive private moments and accept requests.'}</Text>
      </View>}
      {items.map(item => <View key={item.postId} style={styles.item}>
        <View style={styles.itemMeta}>
          <View style={styles.avatar}><Feather name={item.kind === 'video' ? 'video' : 'image'} size={19} color={colors.text} /></View>
          <View style={styles.sender}>
            <Text style={typography.section}>{senderLabel(item)}</Text>
            <Text style={typography.small}>{item.requestState === 'pending' ? 'Request to share' : typeof item.remainingMs === 'number' ? item.remainingMs <= 0 ? 'Viewing time used up' : `Hidden · ${(item.remainingMs / 1000).toFixed(1)}s left` : 'Hidden · viewing time checked when opened'}</Text>
          </View>
        </View>
        <View style={styles.itemAction}>
          <Button compact secondary={item.requestState !== 'pending'} icon="chevron-right" label={item.requestState === 'pending' ? 'Accept request' : 'Open moment'} onPress={() => {
            if (!focused.current || busyAction.current || !identity.current) return;
            if (item.requestState === 'pending') void accept(item); else { setCommentSafety(null); setSelected(item); }
          }} />
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={`Report or block ${senderLabel(item)}`} onPress={() => openSafety(item)} style={styles.more}>
          <Feather name="more-horizontal" color={colors.muted} size={22} />
        </Pressable>
      </View>)}
      </> : null}
      {signedIn && !threadOpen ? <AccountLookup /> : null}
      <Text style={styles.footer}>Moments and conversations have separate acceptance. Viewing time stays with the original moment.</Text>
    </>}
    {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    <ShareCapture visible={account} capture={null} onClose={() => { setAccount(false); void refresh(); }} />
  </Screen>;
}
const styles = StyleSheet.create({
  title: { marginTop: 7, marginBottom: 12, fontSize: 38, lineHeight: 46 }, actions: { marginTop: 4, marginBottom: 16, flexDirection: 'row', alignItems: 'center', gap: 16 },
  refresh: { minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center' }, empty: { paddingVertical: 42, paddingHorizontal: 20, alignItems: 'center', gap: 16 },
  center: { textAlign: 'center' },
  momentsHeading: { ...typography.section, paddingVertical: 12, borderBottomWidth: 1, borderColor: colors.border },
  mediaSwitch: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.elevated, borderRadius: 20, padding: 16, marginBottom: 20, minHeight: 64 },
  item: { paddingVertical: 14, borderBottomWidth: 1, borderColor: colors.border, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  itemAction: { maxWidth: '100%', marginLeft: 'auto' },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.elevated, borderWidth: 1, borderColor: colors.border },
  more: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  itemMeta: { flex: 1, minWidth: 118, flexDirection: 'row', alignItems: 'center', gap: 10 }, sender: { flex: 1, gap: 4 }, footer: { color: colors.muted, fontSize: 10, textAlign: 'center', lineHeight: 17, marginTop: 20 },
  back: { flexDirection: 'row', gap: 10, alignItems: 'center', paddingVertical: 16, marginBottom: 14 }, error: { color: colors.danger, marginVertical: 16, lineHeight: 21 },
});
