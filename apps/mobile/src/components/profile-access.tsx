import Feather from '@expo/vector-icons/Feather';
import type { ProfileAccessCounts, VisitorProfile, VisitorProfileCard } from '@peekalo/contracts';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { apiRequest, getSharingClient } from '../lib/sharing-client';
import { MomentComments, useSocial } from './social';
import { ReceivedMoment } from './received-moment';
import { SafetyPanel, type SafetyTarget } from './safety';
import { colors, Eyebrow, Eyes, Screen, tokens, typography } from './ui';

function Action({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={[styles.action, disabled && styles.disabled]}><Text style={styles.actionText}>{label}</Text></Pressable>;
}

/** Exact username navigation does not confer access to any card. */
export function AccountLookup({ ownUsername }: { ownUsername?: string | null }) {
  const [username, setUsername] = useState('');
  const [error, setError] = useState('');
  useFocusEffect(useCallback(() => () => { setUsername(''); setError(''); }, []));
  function open() {
    const target = username.trim().toLowerCase().replace(/^@/, '');
    if (!/^[a-z0-9_]{3,24}$/.test(target) || target === 'demo') { setError('Enter an exact username: 3–24 letters, numbers or underscores.'); return; }
    setError(''); setUsername('');
    if (target === ownUsername) router.navigate('/profile');
    else router.push({ pathname: '/u/[username]', params: { username: target } });
  }
  return <View style={styles.lookup}>
    <Text accessibilityRole="header" style={typography.section}>Find an account</Text>
    <TextInput accessibilityLabel="Find account username" value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false} maxLength={25} placeholder="@username" placeholderTextColor={colors.muted} style={styles.input} onSubmitEditing={open} returnKeyType="search" />
    <Action label="Open profile" onPress={open} disabled={!username.trim()} />
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
  </View>;
}

/** Owner-only access relationships; no public analytics or audience lists. */
export function ProfileAccessStats({ accountId, activeCount }: { accountId: string; activeCount: number }) {
  const state = useSocial<ProfileAccessCounts>('/api/profile/me/counts', accountId);
  const valid = state.data && [state.data.audienceCount, state.data.sharedByCount].every(value => Number.isSafeInteger(value) && value >= 0);
  return <View style={styles.statsSection}>
    <View style={styles.stats}>
      <View style={styles.stat}><Text style={styles.statNumber}>{activeCount}</Text><Text style={styles.statLabel}>Active moments</Text></View>
      <View style={styles.stat}><Text style={styles.statNumber}>{valid ? state.data!.audienceCount : '—'}</Text><Text style={styles.statLabel}>Given access</Text></View>
      <View style={styles.stat}><Text style={styles.statNumber}>{valid ? state.data!.sharedByCount : '—'}</Text><Text style={styles.statLabel}>Shared by</Text></View>
    </View>
    <Text style={typography.small} accessibilityHint="Counts include accepted moments with viewing time used up. These are access relationships, not measured views.">Private accepted access · each account counted once.</Text>
    {state.busy ? <ActivityIndicator color={colors.text} accessibilityLabel="Checking private access counts" /> : null}
    {state.error || (state.data && !valid) ? <Text accessibilityRole="alert" style={styles.error}>Private access counts are unavailable.</Text> : null}
    {state.error || (state.data && !valid) ? <Action label="Refresh access counts" disabled={state.busy} onPress={state.refresh} /> : null}
  </View>;
}

type AccountState = { state: 'loading' | 'signed_out' | 'unavailable' } | { state: 'ready'; accountId: string };

/** Account bootstrap is fenced separately from the visitor-specific resource. */
export function VisitorProfileScreen({ username }: { username: string }) {
  const [account, setAccount] = useState<AccountState>({ state: 'loading' });
  const retry = useRef<(() => void) | null>(null);
  useFocusEffect(useCallback(() => {
    let alive = true, active = AppState.currentState === 'active', turn = 0;
    let identity: string | null | undefined;
    let request: AbortController | undefined;
    let unsubscribe: (() => void) | undefined;
    const clear = () => { turn++; request?.abort(); request = undefined; setAccount({ state: 'loading' }); };
    async function refresh() {
      if (!alive || !active) return;
      clear();
      const controller = new AbortController(); request = controller;
      const revision = turn;
      const current = () => alive && active && !controller.signal.aborted && revision === turn;
      try {
        const client = await getSharingClient(controller.signal);
        if (!current()) return;
        if (!unsubscribe) {
          const auth = client.auth.onAuthStateChange((_event, session) => {
            if (!alive) return;
            const id = session?.user.id ?? null;
            if (identity === id) return;
            identity = id; clear();
            if (!id) setAccount({ state: 'signed_out' });
            else void Promise.resolve().then(refresh);
          });
          unsubscribe = () => auth.data.subscription.unsubscribe();
        }
        const session = await client.auth.getSession();
        if (!current()) return;
        if (session.error) throw session.error;
        const id = session.data.session?.user.id ?? null;
        identity = id;
        if (!id) { setAccount({ state: 'signed_out' }); return; }
        const own = await apiRequest<{ username: string | null }>('/api/profile', { signal: controller.signal, expectedAccountId: id });
        if (!current()) return;
        if (own.username === username) { router.replace('/profile'); return; }
        setAccount({ state: 'ready', accountId: id });
      } catch { if (current()) setAccount({ state: 'unavailable' }); }
    }
    retry.current = () => { void refresh(); };
    const app = AppState.addEventListener('change', value => {
      active = value === 'active';
      if (!active) clear(); else void refresh();
    });
    void refresh();
    return () => { alive = false; turn++; request?.abort(); unsubscribe?.(); app.remove(); retry.current = null; setAccount({ state: 'loading' }); };
  }, [username]));
  const validUsername = /^[a-z0-9_]{3,24}$/.test(username) && username !== 'demo';
  return <Screen>
    <View style={styles.topRow}><Eyebrow>Profile</Eyebrow><Action label="Back to your profile" onPress={() => router.navigate('/profile')} /></View>
    {!validUsername ? <Text accessibilityRole="alert" style={styles.error}>This profile is unavailable.</Text>
      : account.state === 'ready' ? <VisitorProfileContent key={`${account.accountId}:${username}`} username={username} accountId={account.accountId} />
        : account.state === 'loading' ? <ActivityIndicator color={colors.text} accessibilityLabel="Checking your account" />
          : account.state === 'signed_out' ? <View style={styles.section}><Text style={typography.title}>Sign in to visit.</Text><Text style={typography.body}>Your account’s permissions are checked separately for every moment.</Text><Action label="Sign in from Profile" onPress={() => router.navigate('/profile')} /></View>
            : <View style={styles.section}><Text accessibilityRole="alert" style={styles.error}>Cannot load this profile. Check your connection and try again.</Text><Action label="Try profile again" onPress={() => retry.current?.()} /></View>}
  </Screen>;
}

const cardLabel = (card: VisitorProfileCard) => card.state === 'available' ? `Hidden · ${(card.remainingMs / 1000).toFixed(1)}s left`
  : card.state === 'exhausted' ? 'Viewing time used up' : card.state === 'pending' ? 'Accept access request' : card.state === 'revoked' ? 'Access revoked' : 'Locked';

/** The current authorized response is the only source of card permissions. */
export function VisitorProfileContent({ username, accountId }: { username: string; accountId: string }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [safety, setSafety] = useState<SafetyTarget | null>(null);
  const [commentSafety, setCommentSafety] = useState(false);
  const [notice, setNotice] = useState('');
  const state = useSocial<VisitorProfile>(`/api/profile/${username}/access`, accountId, () => { setSelected(null); setSafety(null); setCommentSafety(false); setNotice(''); });
  const card = state.data?.items.find(item => item.postId === selected);
  useEffect(() => {
    // Ordinal slots may move after deletion. Never let a new card inherit an
    // old selection, or retain rights removed by a refreshed projection.
    if (state.data && selected && !card) { setSelected(null); setCommentSafety(false); }
  }, [card, selected, state.data]);
  function open(item: VisitorProfileCard) {
    if (!state.data || state.busy) return;
    setNotice(''); setCommentSafety(false);
    if (item.postId) setSelected(item.postId);
    else setNotice(item.state === 'revoked' ? 'The owner revoked your access to this moment. Only the owner can grant it again.' : 'This moment is locked. Ask the owner to share this card with your account.');
  }
  async function accept(item: VisitorProfileCard) {
    if (item.state !== 'pending' || !state.data) return;
    await state.mutate(async signal => {
      const result = await apiRequest<{ requestState: string }>(`/api/inbox/${item.postId}/accept`, { body: {}, signal, expectedAccountId: accountId });
      if (result.requestState !== 'accepted') throw new Error('Unconfirmed acceptance');
    });
  }
  function report() {
    if (!state.data?.ownerAccountId || state.busy) return;
    // A report panel and a clear viewer never coexist, even while a hold is active.
    setSelected(null); setCommentSafety(false);
    setSafety({ username, accountId: state.data.ownerAccountId, ...(card?.postId ? { postId: card.postId } : {}) });
  }
  return <View style={styles.section}>
    <View style={styles.identity}><View style={styles.avatar}><Text style={styles.initial}>{username[0].toUpperCase()}</Text></View><View style={styles.nameBlock}><Text accessibilityRole="header" style={styles.name}>@{username}</Text><Text style={typography.small}>Moments are shared personally.</Text></View></View>
    {safety ? <SafetyPanel key={`${accountId}:${username}:${safety.postId ?? 'account'}`} target={safety} accountId={accountId} backLabel="Back to profile" onClose={() => setSafety(null)} onBlocked={() => { setSafety(null); setSelected(null); setNotice('Account blocked. Previous access stays revoked.'); state.refresh(); }} /> : <>
      <View style={styles.topRow}><Text style={typography.section}>{state.data ? `${state.data.momentCount} ${state.data.momentCount === 1 ? 'moment' : 'moments'}` : 'Moments'}</Text><Text style={typography.small}>Hidden by default</Text></View>
      {state.busy ? <ActivityIndicator color={colors.text} accessibilityLabel="Checking profile permissions" /> : null}
      {state.error ? <Text accessibilityRole="alert" style={styles.error}>This profile is unavailable. Refresh to check your access.</Text> : null}
      {card ? <View style={styles.section}>
        <Action label="Back to moments" onPress={() => { setSelected(null); setCommentSafety(false); }} />
        <Text accessibilityRole="header" style={typography.section}>{card.kind === 'video' ? 'Video' : 'Photo'} moment</Text>
        <Text style={typography.body}>{cardLabel(card)}</Text>
        {card.state === 'pending' ? <><Text style={typography.body}>Accept this owner-created media request before revealing. Conversation acceptance is separate.</Text><Action label="Accept moment access" disabled={state.busy} onPress={() => { void accept(card); }} /></>
          : card.postId && (card.state === 'available' || card.state === 'exhausted') ? <>
            {!commentSafety ? <ReceivedMoment key={card.postId} postId={card.postId} kind={card.kind} /> : null}
            <MomentComments key={`comments:${accountId}:${card.postId}`} postId={card.postId} accountId={accountId} onSafetyChange={setCommentSafety} />
          </> : null}
      </View> : state.data ? <>
        <View style={styles.grid}>{state.data.items.map(item => <Pressable key={item.slot} accessibilityRole="button" accessibilityLabel={`${item.kind === 'video' ? 'Video' : 'Photo'} moment ${item.slot}: ${cardLabel(item)}`} onPress={() => open(item)} disabled={state.busy} style={styles.card}>
          <View style={styles.cardTop}><Feather name={item.kind === 'video' ? 'video' : 'image'} color={colors.muted} size={15} /><Text style={styles.cardNumber}>{item.slot.padStart(2, '0')}</Text></View>
          <View style={styles.cardCenter}><Eyes /><Feather name={item.state === 'available' ? 'eye-off' : item.state === 'exhausted' ? 'clock' : 'lock'} color={colors.muted} size={16} /></View>
          <Text style={styles.cardState}>{cardLabel(item)}</Text>
        </Pressable>)}</View>
        {state.data.items.length === 0 ? <Text style={typography.body}>No active moments to show.</Text> : null}
      </> : null}
      {notice ? <Text accessibilityLiveRegion="polite" style={typography.body}>{notice}</Text> : null}
      <Action label="Refresh profile" onPress={state.refresh} disabled={state.busy} />
      <Action label="Report or block account" onPress={report} disabled={!state.data?.ownerAccountId || state.busy} />
      <Text style={typography.small}>Browsing never spends viewing time. An accepted card keeps the same allowance everywhere you open it.</Text>
    </>}
  </View>;
}

const styles = StyleSheet.create({
  section: { gap: tokens.space.md }, topRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: tokens.space.sm },
  lookup: { marginVertical: tokens.space.lg, gap: tokens.space.sm, paddingTop: tokens.space.lg, borderTopWidth: 1, borderColor: colors.border },
  input: { minHeight: 50, paddingHorizontal: tokens.space.md, borderRadius: tokens.radius.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.elevated, color: colors.text, fontSize: tokens.type.body },
  action: { minHeight: 48, paddingVertical: 13, paddingHorizontal: tokens.space.md, borderRadius: tokens.radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, justifyContent: 'center', alignItems: 'center' }, actionText: { color: colors.text, fontSize: tokens.type.body, fontWeight: '600' }, disabled: { opacity: 0.5 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.md, marginVertical: tokens.space.lg }, avatar: { width: 64, height: 64, borderRadius: 32, backgroundColor: colors.elevated, borderWidth: 1, borderColor: colors.border, justifyContent: 'center', alignItems: 'center' },
  initial: { color: colors.text, fontSize: 26, fontFamily: tokens.font.display }, nameBlock: { flex: 1, gap: 5 }, name: { color: colors.text, fontSize: 24, fontFamily: tokens.font.display, letterSpacing: -0.6 },
  statsSection: { gap: tokens.space.sm, marginVertical: tokens.space.md }, stats: { flexDirection: 'row', gap: tokens.space.sm, paddingVertical: tokens.space.md, borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.border }, stat: { flex: 1, alignItems: 'center', gap: 5 }, statNumber: { fontSize: 23, fontFamily: tokens.font.display, color: colors.text }, statLabel: { color: colors.muted, fontSize: tokens.type.small, textAlign: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: '2%' }, card: { width: '32%', aspectRatio: 9 / 16, padding: tokens.space.sm, borderRadius: tokens.radius.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.elevated, justifyContent: 'space-between', marginBottom: tokens.space.sm },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 2 }, cardNumber: { color: colors.muted, fontSize: 10 }, cardCenter: { alignItems: 'center', gap: tokens.space.sm }, cardState: { color: colors.text, fontSize: 10, lineHeight: 15 }, error: { color: colors.danger, lineHeight: 22 },
});
