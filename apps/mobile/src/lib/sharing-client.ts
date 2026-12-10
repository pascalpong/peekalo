import 'react-native-url-polyfill/auto';
import { createClient, processLock, type SupabaseClient } from '@supabase/supabase-js';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import { AppState } from 'react-native';

export class SharingError extends Error {
  constructor(message: string, readonly code = 'unavailable') { super(message); }
}

export function resolveApiUrl(path: string) {
  // Expo's development env module prefers .env.local over shell API values.
  // A separate development-only flag selects the isolated test backend.
  const localTesting = __DEV__ && process.env.EXPO_PUBLIC_PEEKALO_LOCAL_TESTING === 'true';
  const base = localTesting ? 'http://127.0.0.1:3101' : process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, '');
  if (!base) throw new SharingError('Sharing is not connected yet. Please try again after the server is configured.', 'not_configured');
  const url = new URL(base);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && __DEV__)) {
    throw new SharingError('Sharing needs a secure server connection.', 'not_configured');
  }
  if (!path.startsWith('/') || path.startsWith('//')) throw new SharingError('This request is unavailable.');
  return `${base}${path}`;
}

export const newIdempotencyKey = () => Crypto.randomUUID();

// Keychain values can have a roughly 2 KB limit. Rotate a small manifest only
// after every encrypted chunk is written, so an interrupted write is not read.
const storageOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
type Manifest = { generation: string; count: number };
const storageQueues = new Map<string, Promise<unknown>>();
const storageKey = (key: string) => `peekalo.${key.replace(/[^a-zA-Z0-9._-]/g, '_')}`;

function serialized<T>(key: string, operation: () => Promise<T>): Promise<T> {
  const next = (storageQueues.get(key) ?? Promise.resolve()).catch(() => undefined).then(operation);
  storageQueues.set(key, next);
  void next.finally(() => { if (storageQueues.get(key) === next) storageQueues.delete(key); }).catch(() => undefined);
  return next;
}

async function readManifest(key: string): Promise<Manifest | null> {
  const value = await SecureStore.getItemAsync(key, storageOptions);
  if (!value) return null;
  try {
    const data = JSON.parse(value) as Manifest;
    return /^[a-f0-9-]{36}$/.test(data.generation) && Number.isInteger(data.count) && data.count > 0 && data.count < 256 ? data : null;
  } catch { return null; }
}

async function deleteChunks(key: string, manifest: Manifest | null) {
  if (manifest) await Promise.all(Array.from({ length: manifest.count }, (_, i) =>
    SecureStore.deleteItemAsync(`${key}.${manifest.generation}.${i}`, storageOptions)));
}

const sessionStorage = {
  getItem(key: string) {
    const safeKey = storageKey(key);
    return serialized(safeKey, async () => {
      const manifest = await readManifest(safeKey);
      if (!manifest) return null;
      const chunks = await Promise.all(Array.from({ length: manifest.count }, (_, i) =>
        SecureStore.getItemAsync(`${safeKey}.${manifest.generation}.${i}`, storageOptions)));
      return chunks.some(chunk => chunk === null) ? null : chunks.join('');
    });
  },
  setItem(key: string, value: string) {
    const safeKey = storageKey(key);
    return serialized(safeKey, async () => {
      const previous = await readManifest(safeKey);
      const points = Array.from(value);
      const chunks = Array.from({ length: Math.max(1, Math.ceil(points.length / 450)) }, (_, i) => points.slice(i * 450, (i + 1) * 450).join(''));
      if (chunks.length >= 256) throw new SharingError('Your sign-in could not be saved securely. Please try again.');
      const manifest = { generation: Crypto.randomUUID(), count: chunks.length };
      try {
        for (let i = 0; i < chunks.length; i++) {
          await SecureStore.setItemAsync(`${safeKey}.${manifest.generation}.${i}`, chunks[i], storageOptions);
        }
        await SecureStore.setItemAsync(safeKey, JSON.stringify(manifest), storageOptions);
      } catch {
        await deleteChunks(safeKey, manifest).catch(() => undefined);
        throw new SharingError('Your sign-in could not be saved securely. Please try again.');
      }
      await deleteChunks(safeKey, previous).catch(() => undefined);
    });
  },
  removeItem(key: string) {
    const safeKey = storageKey(key);
    return serialized(safeKey, async () => {
      const previous = await readManifest(safeKey);
      await SecureStore.deleteItemAsync(safeKey, storageOptions);
      await deleteChunks(safeKey, previous);
    });
  },
};

let clientPromise: Promise<SupabaseClient> | undefined;
let authConfig: { supabaseUrl: string; supabaseAnonKey: string } | undefined;
type EmailClient = { client?: SupabaseClient; key?: string; session: string | null };
const emailClients: Record<'recovery' | 'confirmation', EmailClient> = {
  recovery: { session: null }, confirmation: { session: null },
};

// Email verifiers survive process death. Their sessions stay in memory and can
// never replace an existing ordinary login (including a different account).
async function getEmailClient(kind: 'recovery' | 'confirmation', signal?: AbortSignal) {
  await getSharingClient(signal);
  checkCancelled(signal);
  const state = emailClients[kind];
  if (!state.client) {
    const key = `${kind}-${new URL(authConfig!.supabaseUrl).host}`;
    state.key = key;
    const indexKey = `${key}-stored-keys`;
    const storage = {
      getItem: (name: string) => name === key ? Promise.resolve(state.session) : sessionStorage.getItem(name),
      async setItem(name: string, value: string) {
        if (name === key) { state.session = value; return; }
        await serialized(indexKey, async () => {
          const keys = JSON.parse(await sessionStorage.getItem(indexKey) ?? '[]') as string[];
          if (!keys.includes(name)) await sessionStorage.setItem(indexKey, JSON.stringify([...keys, name]));
          await sessionStorage.setItem(name, value);
        });
      },
      async removeItem(name: string) {
        if (name === key) state.session = null;
        else await sessionStorage.removeItem(name);
      },
    };
    state.client = createClient(authConfig!.supabaseUrl, authConfig!.supabaseAnonKey, {
      global: { fetch: authFetch },
      auth: { storage, storageKey: key, persistSession: true, autoRefreshToken: false, detectSessionInUrl: false, flowType: 'pkce', lock: processLock },
    });
    state.client.auth.stopAutoRefresh();
  }
  return state.client;
}
async function clearEmailStorage(kind: 'recovery' | 'confirmation') {
  const state = emailClients[kind];
  state.session = null;
  if (!state.key) return;
  const key = `${state.key}-stored-keys`;
  await serialized(key, async () => {
    const keys = JSON.parse(await sessionStorage.getItem(key) ?? '[]') as string[];
    await Promise.all(keys.map(name => sessionStorage.removeItem(name)));
    await sessionStorage.removeItem(key);
  });
  state.client = undefined;
}
export const getPasswordRecoveryClient = (signal?: AbortSignal) => getEmailClient('recovery', signal);
export const clearPasswordRecoveryStorage = () => clearEmailStorage('recovery');
export const getEmailConfirmationClient = (signal?: AbortSignal) => getEmailClient('confirmation', signal);
export const clearEmailConfirmationStorage = () => clearEmailStorage('confirmation');

async function requestWithTimeout(url: string, options: RequestInit, timeoutMs: number) {
  if (options.signal?.aborted) throw new SharingError('The request was cancelled.', 'cancelled');
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const timer = setTimeout(cancel, timeoutMs);
  const signal = options.signal;
  if (signal?.aborted) cancel();
  else signal?.addEventListener('abort', cancel, { once: true });
  try { return await fetch(url, { ...options, signal: controller.signal }); }
  finally { clearTimeout(timer); signal?.removeEventListener('abort', cancel); }
}

// Bound Auth requests as well as product requests. Preserve the SDK's abort
// signal and, for isolated OAuth, also observe the screen's lifetime.
function authFetch(input: RequestInfo | URL, init?: RequestInit, screenSignal?: AbortSignal) {
  const controller = new AbortController();
  const signals = [init?.signal, screenSignal].filter((signal): signal is AbortSignal => !!signal);
  const abort = () => controller.abort();
  for (const signal of signals) {
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
  }
  const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  return requestWithTimeout(url, { ...init, signal: controller.signal }, 30_000)
    .finally(() => { for (const signal of signals) signal.removeEventListener('abort', abort); });
}

const cancelled = () => new SharingError('The request was cancelled.', 'cancelled');
function checkCancelled(signal?: AbortSignal) {
  if (signal?.aborted) throw cancelled();
}

// A screen may stop waiting without cancelling another screen's shared bootstrap.
function waitForClient(promise: Promise<SupabaseClient>, signal?: AbortSignal): Promise<SupabaseClient> {
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    const cancel = () => { signal.removeEventListener('abort', cancel); reject(cancelled()); };
    signal.addEventListener('abort', cancel, { once: true });
    if (signal.aborted) cancel();
    void promise.then(value => {
      signal.removeEventListener('abort', cancel);
      if (!signal.aborted) resolve(value);
    }, error => {
      signal.removeEventListener('abort', cancel);
      if (!signal.aborted) reject(error);
    });
  });
}

export function getSharingClient(signal?: AbortSignal): Promise<SupabaseClient> {
  if (signal?.aborted) return Promise.reject(cancelled());
  if (!clientPromise) {
    clientPromise = (async () => {
      let response: Response;
      try { response = await requestWithTimeout(resolveApiUrl('/api/shares/config'), { cache: 'no-store' }, 90_000); }
      catch (error) {
        if (error instanceof SharingError) throw error;
        throw new SharingError('Cannot reach Peekalo. Check your connection and try again.');
      }
      if (!response.ok) throw new SharingError('Sharing is not available right now. Please try again.');
      const config = await response.json() as { ready?: boolean; supabaseUrl?: string; supabaseAnonKey?: string };
      if (!config.ready || !config.supabaseUrl || !config.supabaseAnonKey || config.supabaseAnonKey.startsWith('sb_secret_')) {
        throw new SharingError('Sharing is not connected yet. Please try again after the server is configured.', 'not_configured');
      }
      authConfig = { supabaseUrl: config.supabaseUrl, supabaseAnonKey: config.supabaseAnonKey };
      // Persist ordinary login in encrypted native storage; URL callbacks are handled explicitly.
      const client = createClient(config.supabaseUrl, config.supabaseAnonKey, {
        global: { fetch: authFetch },
        auth: { storage: sessionStorage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, flowType: 'pkce', lock: processLock },
      });
      if (AppState.currentState === 'active') client.auth.startAutoRefresh();
      else client.auth.stopAutoRefresh();
      AppState.addEventListener('change', state => {
        if (state === 'active') client.auth.startAutoRefresh();
        else client.auth.stopAutoRefresh();
      });
      return client;
    })().catch(error => { clientPromise = undefined; throw error; });
  }
  return waitForClient(clientPromise, signal);
}

// Must match an entry in Supabase Auth > URL Configuration > Redirect URLs.
export const authRedirectUrl = 'peekalo://auth-callback';

export type AuthProviders = { google: boolean | null; email: boolean | null; apple?: boolean | null };

export async function getAuthProviders(signal?: AbortSignal): Promise<AuthProviders> {
  await getSharingClient(signal);
  checkCancelled(signal);
  try {
    const response = await requestWithTimeout(`${authConfig!.supabaseUrl}/auth/v1/settings`, {
      headers: { apikey: authConfig!.supabaseAnonKey }, cache: 'no-store', signal,
    }, 15_000);
    if (!response.ok) return { google: null, email: null, apple: null };
    const settings = await response.json() as { external?: Record<string, boolean> };
    checkCancelled(signal);
    return {
      apple: typeof settings.external?.apple === 'boolean' ? settings.external.apple : null,
      google: typeof settings.external?.google === 'boolean' ? settings.external.google : null,
      email: typeof settings.external?.email === 'boolean' ? settings.external.email : null,
    };
  } catch {
    checkCancelled(signal);
    return { google: null, email: null, apple: null };
  }
}

// Every user-triggered ordinary session mutation shares this queue. OAuth
// exchanges stay isolated; only their final transfer enters the commit boundary.
let accountAuthQueue: Promise<unknown> = Promise.resolve();
let accountAuthRevision = 0;
let googleAttemptActive = false;
let appleAttemptActive = false;
type CommitListener = (committing: boolean) => void;

function commitAccountAuth<T>(action: (client: SupabaseClient) => Promise<T>, signal?: AbortSignal, onCommit?: CommitListener, oauthRevision?: number, restoreOnCancel = true): Promise<T> {
  const current = () => {
    checkCancelled(signal);
    if (oauthRevision !== undefined && oauthRevision !== accountAuthRevision) throw cancelled();
  };
  const pending = accountAuthQueue.catch(() => undefined).then(async () => {
    current();
    const client = await getSharingClient(signal);
    const previous = await client.auth.getSession();
    current();
    if (previous.error) throw new SharingError('Your sign-in could not be restored. Please try again.');
    onCommit?.(true);
    try {
      const result = await action(client);
      current();
      return result;
    } catch (error) {
      if (signal?.aborted || (oauthRevision !== undefined && oauthRevision !== accountAuthRevision)) {
        // Unmount cannot be blocked. Compensate inside the lock so an old
        // completion cannot overwrite the next queued sign-in/sign-out.
        if (!restoreOnCancel) throw cancelled(); // Sign-out revocation cannot be undone.
        const session = previous.data.session;
        const restored = session
          ? await client.auth.setSession({ access_token: session.access_token, refresh_token: session.refresh_token })
          : await client.auth.signOut({ scope: 'local' });
        if (restored.error) throw new SharingError('Your sign-in changed while closing. Please reopen your account and sign in again.');
        throw cancelled();
      }
      throw error;
    } finally { onCommit?.(false); }
  });
  accountAuthQueue = pending.catch(() => undefined);
  return pending;
}

/** Serialize email sign-in/signup and local sign-out with Google's final commit. */
export function performAccountAuth<T>(action: (client: SupabaseClient) => Promise<T>, signal?: AbortSignal, onCommit?: CommitListener, options: { restoreOnCancel?: boolean } = {}): Promise<T> {
  accountAuthRevision++;
  return commitAccountAuth(action, signal, onCommit, undefined, options.restoreOnCancel);
}

function googleCallbackCode(raw: string, flowId: string) {
  const invalid = () => new SharingError('Google sign-in did not finish. Please try again.');
  let redirect: URL;
  try { redirect = new URL(raw); } catch { throw invalid(); }
  const expected = new URL(authRedirectUrl);
  const codes = redirect.searchParams.getAll('code');
  const flows = redirect.searchParams.getAll('sb_flow_id');
  if (redirect.protocol !== expected.protocol || redirect.host !== expected.host || redirect.pathname !== expected.pathname
    || redirect.username || redirect.password || redirect.port || redirect.hash
    || redirect.searchParams.has('error') || redirect.searchParams.has('error_code') || redirect.searchParams.has('error_description')
    || redirect.searchParams.has('access_token') || redirect.searchParams.has('refresh_token')
    || codes.length !== 1 || !/^[a-zA-Z0-9_-]{1,2048}$/.test(codes[0])
    || flows.length > 1 || (flows.length === 1 && flows[0] !== flowId)) throw invalid();
  return codes[0];
}

/** Returns false when the person closes the Google sheet without signing in. */
export async function signInWithGoogle(signal?: AbortSignal, onCommit?: CommitListener, expectedAccountId?: string): Promise<boolean> {
  if (googleAttemptActive || appleAttemptActive) throw new SharingError('Google sign-in is already open. Finish or close it before trying again.');
  googleAttemptActive = true;
  const revision = ++accountAuthRevision;
  const temporaryStorage = new Map<string, string>();
  let oauth: SupabaseClient | undefined;
  const current = () => {
    checkCancelled(signal);
    if (revision !== accountAuthRevision) throw cancelled();
  };
  try {
    await getSharingClient(signal);
    const providers = await getAuthProviders(signal);
    if (providers.google === false) throw new SharingError('Google sign-in is not configured on this test backend yet.', 'not_configured');
    if (providers.google === null) throw new SharingError('Cannot check Google sign-in right now. Check your connection and try again.');
    current();
    // Neither the PKCE verifier nor a late exchange can touch ordinary login.
    // This attempt intentionally cannot resume after process death: restart it.
    oauth = createClient(authConfig!.supabaseUrl, authConfig!.supabaseAnonKey, {
      global: { fetch: (input, init) => authFetch(input, init, signal) },
      auth: {
        storageKey: `oauth-${Crypto.randomUUID()}`, persistSession: true, autoRefreshToken: false, detectSessionInUrl: false, flowType: 'pkce', lock: processLock,
        storage: {
          getItem: (key: string) => temporaryStorage.get(key) ?? null,
          setItem: (key: string, value: string) => { temporaryStorage.set(key, value); },
          removeItem: (key: string) => { temporaryStorage.delete(key); },
        },
      },
    });
    oauth.auth.stopAutoRefresh();
    const { data, error } = await oauth.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: authRedirectUrl, skipBrowserRedirect: true, queryParams: { prompt: 'select_account' } },
    });
    current();
    if (error || !data.url || !data.flowId) throw new SharingError('Google sign-in could not start. Please try again.');
    // Android cannot dismiss a Custom Tab programmatically. Back/close returns
    // control; cancellation still prevents any callback from committing login.
    const dismiss = () => { try { WebBrowser.dismissAuthSession(); } catch { /* Already closed or Android. */ } };
    signal?.addEventListener('abort', dismiss, { once: true });
    let result: WebBrowser.WebBrowserAuthSessionResult;
    try { result = await WebBrowser.openAuthSessionAsync(data.url, authRedirectUrl); }
    finally { signal?.removeEventListener('abort', dismiss); }
    current();
    if (result.type !== 'success') return false;
    const code = googleCallbackCode(result.url, data.flowId);
    const exchanged = await oauth.auth.exchangeCodeForSession(code, { flowId: data.flowId });
    current();
    const session = exchanged.data.session;
    if (exchanged.error || !session) throw new SharingError('Google sign-in did not finish. Please try again.');
    if (expectedAccountId && session.user.id !== expectedAccountId) throw new SharingError('Use the same account to confirm deletion.', 'account_changed');
    await commitAccountAuth(async client => {
      if (expectedAccountId && (await client.auth.getSession()).data.session?.user.id !== expectedAccountId) throw new SharingError('Your account changed. Reopen deletion before continuing.', 'account_changed');
      const committed = await client.auth.setSession({ access_token: session.access_token, refresh_token: session.refresh_token });
      if (committed.error || !committed.data.session) throw new SharingError('Google sign-in did not finish. Please try again.');
    }, signal, onCommit, revision);
    return true;
  } finally {
    oauth?.auth.stopAutoRefresh();
    // Do not sign out the temporary SDK: transferred tokens are now the normal
    // session too. Only discard this attempt's private memory and verifiers.
    temporaryStorage.clear();
    googleAttemptActive = false;
  }
}

/** Native Apple exchange stays isolated until the same serialized commit as Google. */
export async function signInWithApple(signal?: AbortSignal, onCommit?: CommitListener, expectedAccountId?: string, onAuthorizationCode?: (code: string) => void): Promise<boolean> {
  if (googleAttemptActive || appleAttemptActive) throw new SharingError('Sign-in is already open. Finish or close it before trying again.');
  appleAttemptActive = true;
  const revision = ++accountAuthRevision;
  const current = () => { checkCancelled(signal); if (revision !== accountAuthRevision) throw cancelled(); };
  let isolated: SupabaseClient | undefined;
  try {
    const Apple = await import('expo-apple-authentication');
    if (!await Apple.isAvailableAsync()) throw new SharingError('Apple sign-in is unavailable on this device.', 'not_configured');
    const providers = await getAuthProviders(signal);
    current();
    if (providers.apple !== true) throw new SharingError(providers.apple === false ? 'Apple sign-in is not configured yet.' : 'Cannot check Apple sign-in right now. Please try again.', 'not_configured');
    const nonce = Crypto.randomUUID();
    const state = Crypto.randomUUID();
    const hashedNonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, nonce);
    current();
    const credential = await Apple.signInAsync({ requestedScopes: [Apple.AppleAuthenticationScope.EMAIL], nonce: hashedNonce, state });
    current();
    if (!credential.identityToken || credential.state !== state) throw new SharingError('Apple sign-in did not finish. Please try again.');
    isolated = createClient(authConfig!.supabaseUrl, authConfig!.supabaseAnonKey, {
      global: { fetch: (input, init) => authFetch(input, init, signal) },
      auth: { storageKey: `apple-${Crypto.randomUUID()}`, persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, lock: processLock },
    });
    isolated.auth.stopAutoRefresh();
    const exchanged = await isolated.auth.signInWithIdToken({ provider: 'apple', token: credential.identityToken, nonce });
    current();
    const session = exchanged.data.session;
    if (exchanged.error || !session) throw new SharingError('Apple sign-in did not finish. Please try again.');
    if (expectedAccountId && session.user.id !== expectedAccountId) throw new SharingError('Use the same account to confirm deletion.', 'account_changed');
    await commitAccountAuth(async client => {
      if (expectedAccountId && (await client.auth.getSession()).data.session?.user.id !== expectedAccountId) throw new SharingError('Your account changed. Reopen deletion before continuing.', 'account_changed');
      const result = await client.auth.setSession({ access_token: session.access_token, refresh_token: session.refresh_token });
      if (result.error || !result.data.session) throw new SharingError('Apple sign-in did not finish. Please try again.');
    }, signal, onCommit, revision);
    current();
    if (credential.authorizationCode) onAuthorizationCode?.(credential.authorizationCode);
    return true;
  } catch (error) {
    current();
    if ((error as { code?: string })?.code === 'ERR_REQUEST_CANCELED') return false;
    if (error instanceof SharingError) throw error;
    throw new SharingError('Apple sign-in did not finish. Please try again.');
  } finally { isolated?.auth.stopAutoRefresh(); appleAttemptActive = false; }
}

/** Password proof is isolated and can only refresh the account being deleted. */
export async function reauthenticateForDeletion(accountId: string, password: string, signal?: AbortSignal) {
  const ordinary = await getSharingClient(signal);
  const existing = await ordinary.auth.getSession();
  checkCancelled(signal);
  if (existing.error || existing.data.session?.user.id !== accountId || !existing.data.session.user.email) throw new SharingError('Your account changed. Reopen deletion before continuing.', 'account_changed');
  const revision = ++accountAuthRevision;
  const isolated = createClient(authConfig!.supabaseUrl, authConfig!.supabaseAnonKey, {
    global: { fetch: (input, init) => authFetch(input, init, signal) },
    auth: { storageKey: `delete-proof-${Crypto.randomUUID()}`, persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, lock: processLock },
  });
  isolated.auth.stopAutoRefresh();
  try {
    const result = await isolated.auth.signInWithPassword({ email: existing.data.session.user.email, password });
    checkCancelled(signal);
    const proof = result.data.session;
    if (result.error || !proof) throw new SharingError('Password confirmation did not finish. Check your password or use your sign-in provider.', 'recent_auth_required');
    if (proof.user.id !== accountId) throw new SharingError('Use the same account to confirm deletion.', 'account_changed');
    await commitAccountAuth(async client => {
      if ((await client.auth.getSession()).data.session?.user.id !== accountId) throw new SharingError('Your account changed. Reopen deletion before continuing.', 'account_changed');
      const committed = await client.auth.setSession({ access_token: proof.access_token, refresh_token: proof.refresh_token });
      if (committed.error || !committed.data.session) throw new SharingError('Password confirmation did not finish. Please try again.');
    }, signal, undefined, revision);
  } finally { isolated.auth.stopAutoRefresh(); }
}

const errorMessages: Record<string, string> = {
  recent_auth_required: 'Confirm your password or sign in again with the same provider, then retry deletion.',
  terms_required: 'Read and accept the current terms before continuing.',
  policy_unavailable: 'Peekalo policies are still being prepared. Sharing is closed until they are published.',
  account_deleting: 'Account deletion is pending. Your account access is disabled.',
  unauthorized: 'Please sign in again to continue.',
  sign_in_required: 'Please sign in again to continue.',
  username_reserved: 'That username is reserved for Peekalo’s sample profile. Please choose another.',
  username_taken: 'That username is taken. Please choose another.',
  invalid_username: 'Use 3–24 letters, numbers or underscores for your username.',
  recipient_not_found: 'That username was not found. Check the spelling and try again.',
  cannot_share_with_self: 'Choose someone else’s username.',
  self_recipient: 'Choose someone else’s username.',
  not_found: 'This item is unavailable. Check the username and try again.',
  invalid_media: 'This capture could not be processed. Please retake it.',
  media_too_large: 'This capture is too large. Please try a shorter video.',
  file_too_large: 'This capture is too large. Please try a shorter video.',
  processing_failed: 'This capture could not be processed. Please retake it.',
  invalid_video: 'This video could not be processed. Please retake it.',
  video_processing_failed: 'This video could not be prepared. Try again, or record a shorter clip.',
  video_processing_timeout: 'This video took too long to prepare. Try the same action again.',
  upload_in_progress: 'This capture is still being prepared. Wait a moment, then try the same action again.',
  upload_failed: 'The upload did not finish. Check your connection and try the same action again.',
  request_timeout: 'The upload took too long. Check your connection and try the same action again.',
  processing_busy: 'Another capture is being prepared. Wait a moment and try again.',
  sharing_unavailable: 'Peekalo sharing is temporarily unavailable. Please try again.',
  rate_limited: 'Too many attempts. Wait a moment, then try again.',
  limit_reached: 'You have three active moments. Delete one from Profile to make room.',
  active_limit: 'You have three active moments. Delete one from Profile to make room.',
  exhausted: 'Your viewing time is used up.',
  moderation_pending: 'Your moment is waiting for safety review. It cannot be shared yet. Check again here or in Profile after approval.',
  rejected: 'This moment was not approved for sharing. You can delete it from Profile.',
  taken_down: 'This moment has been removed by the safety team and cannot be shared.',
  suspended: 'This account is suspended. Contact Peekalo support for help.',
  blocked: 'This account connection is blocked. Sharing and viewing are unavailable.',
  already_claimed: 'This single-use link has already been claimed.',
  expired: 'This link has expired.',
  unavailable: 'This moment is no longer available. It may have been deleted or access revoked.',
  viewer_busy: 'This moment is open on another device. Wait a moment and try again.',
  renew_later: 'Your previous viewing slice is still active. Hold again in a moment.',
  account_changed: 'Your account changed. Reopen sharing before continuing.',
  conflict: 'This action changed while it was being retried. Close sharing and try again.',
  idempotency_conflict: 'This action changed while it was being retried. Close sharing and try again.',
};

export async function apiRequest<T>(path: string, options: {
  method?: string; body?: unknown; headers?: Record<string, string>; signal?: AbortSignal; expectedAccountId?: string;
} = {}): Promise<T> {
  checkCancelled(options.signal);
  const client = await getSharingClient(options.signal);
  const { data, error } = await client.auth.getSession();
  checkCancelled(options.signal);
  if (error || !data.session) throw new SharingError(errorMessages.unauthorized, 'unauthorized');
  if (options.expectedAccountId && data.session.user.id !== options.expectedAccountId) throw new SharingError(errorMessages.account_changed, 'account_changed');
  const multipart = options.body instanceof FormData;
  let response: Response;
  try {
    response = await requestWithTimeout(resolveApiUrl(path), {
      method: options.method ?? (options.body === undefined ? 'GET' : 'POST'),
      headers: {
        ...(!multipart && options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers, Authorization: `Bearer ${data.session.access_token}`, 'Cache-Control': 'no-store',
      },
      body: options.body === undefined ? undefined : options.body instanceof FormData ? options.body : JSON.stringify(options.body),
      signal: options.signal,
      // The pinned RN fetch polyfill appends a query parameter for cache:'no-store'.
      // Keep strict API pagination intact; request/response HTTP directives carry
      // the cache policy without changing the authorized URL.
    }, multipart ? 120_000 : 30_000);
  } catch (error) {
    if (options.signal?.aborted) throw new SharingError('The request was cancelled.', 'cancelled');
    if (error instanceof SharingError) throw error;
    throw new SharingError('Cannot reach Peekalo. Check your connection and try again.');
  }
  checkCancelled(options.signal);
  const result = await response.json().catch(() => null);
  checkCancelled(options.signal);
  if (!response.ok) {
    const code = typeof result?.error === 'string' ? result.error : typeof result?.code === 'string' ? result.code : response.status === 401 ? 'unauthorized' : 'unavailable';
    throw new SharingError(errorMessages[code] ?? 'This action did not finish. Please try again.', code);
  }
  return result as T;
}
