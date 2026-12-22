import type { TrackPoint } from '@openrun/engine';
import type { TrainingDocument } from '@openrun/training';
import type { PlanStorage } from '../planStore';
import { loadTrack } from '../runStore';
import { UNREADABLE_HERE } from '../storage';
import type { TrackStore } from '../trackStore';
import type { TrainingStore } from '../trainingStore';
import { checkAddress } from './client';
import type { Client } from './client';
import { hasTraining, summaryOf } from './controller';
import type { ServerConnectPlugin } from './serverConnect';
import { saveSyncState } from './state';
import type { Connection, Summary, SyncState } from './types';

export type FirstConnect = 'upload' | 'download' | 'choose' | 'nothing';

export type ConnectResult =
  | { kind: 'connected'; state: SyncState }
  | { kind: 'choose'; phone: Summary; server: Summary }
  | { kind: 'cancelled' }
  | { kind: 'failed'; message: string };

export type ConnectDeps = {
  // key: the bearer every call carries; without one, only probe and token work
  client: (address: string, key?: string) => Client;
  plugin: ServerConnectPlugin;
  store: Pick<TrainingStore, 'doc'>;
  storage: PlanStorage & { loaded(): boolean };
  tracks: Pick<TrackStore, 'read'>;
  now: () => string;
  newId: () => string;
  // false when the runner closed the share sheet without saving
  exportPhone(): Promise<boolean>;
  exportServer(doc: TrainingDocument, tracks: ReadonlyMap<string, TrackPoint[]>): Promise<boolean>;
  replaceAll: (
    doc: TrainingDocument,
    tracks: ReadonlyMap<string, TrackPoint[]>,
    state: () => SyncState | undefined,
  ) => Promise<void>;
};

const CLIENT_ID = 'openrun-app';
const REDIRECT_URI = 'openrun://connected';
const CALLBACK_SCHEME = 'openrun';
// The plugin rejects with this code when the runner closes the sign-in sheet
const CANCELLED = 'cancelled';
// No source of the model name yet; the server shows it in the account's device list
const DEVICE_NAME = 'iPhone';

const NO_SERVER = 'No openRun server answered at this address. Check it and try again.';
const BAD_ADDRESS =
  'Enter the address starting with https:// (http:// only for localhost or 127.0.0.1).';
const NO_SIGN_IN = 'The sign-in did not finish. Try again.';
const KEY_NOT_SAVED = 'openRun could not save the sign-in on this phone. Try again.';
const EXPORT_FAILED = 'The export file could not be saved, so nothing was changed. Try again.';
const BUSY = 'openRun is already connecting. Wait for it to finish.';
const NOT_REPLACED = 'The training on this phone could not be replaced, so nothing was changed.';

const failed = (message: string): ConnectResult => ({ kind: 'failed', message });

type Problem =
  'offline' | 'unauthorized' | 'invalid' | 'updateApp' | 'updateServer' | 'tooLarge' | 'notEmpty';

// Plain words for each of the client's answers, never the answer's name
const MESSAGES: Record<Problem, string> = {
  offline: 'Your server could not be reached. Check your connection and try again.',
  unauthorized: 'Your server did not accept the sign-in. Connect again.',
  invalid: 'Your server sent an answer openRun cannot read.',
  updateApp: 'Update openRun to connect to this server.',
  updateServer: 'Update your openRun server, then connect again.',
  tooLarge: 'Your training is too large for this server.',
  notEmpty: 'The training on your server changed meanwhile. Try again.',
};
const failedWith = (status: Problem): ConnectResult => failed(MESSAGES[status]);

export function firstConnectCase(
  phoneHasTraining: boolean,
  accountHasTraining: boolean,
): FirstConnect {
  if (phoneHasTraining) return accountHasTraining ? 'choose' : 'upload';
  return accountHasTraining ? 'download' : 'nothing';
}

export function authorizeUrl(
  address: string,
  p: { state: string; challenge: string; deviceName: string },
): string {
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    state: p.state,
    code_challenge: p.challenge,
    code_challenge_method: 'S256',
    device_name: p.deviceName,
  });
  return `${address}/authorize?${query}`;
}

const base64url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

export async function pkce(): Promise<{ verifier: string; challenge: string }> {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: base64url(new Uint8Array(hash)) };
}

export function readCallback(url: string, sentState: string): { code: string } | 'refused' {
  if (!url.startsWith(`${REDIRECT_URI}?`)) return 'refused';
  const fields = new URLSearchParams(url.slice(REDIRECT_URI.length + 1));
  const state = fields.getAll('state');
  const code = fields.getAll('code');
  if (state.length !== 1 || state[0] !== sentState) return 'refused';
  if (code.length !== 1 || !code[0]) return 'refused';
  return { code: code[0] };
}

// Kept in memory between a choose result and finishChoice, the key with it: a flow never reads
// its bearer from the Keychain, which another connect may have written meanwhile
let pending: { address: string; account: string; key: string } | undefined;
// One connect or finishChoice at a time
let running = false;

type Session = {
  address: string;
  account: string;
  key: string;
  updatedAt?: string;
  client: Client;
};
type Download = { generation: string; version: number; doc: TrainingDocument };

const nameOf = (e: unknown): string => (e instanceof Error ? e.name : typeof e);

async function phoneTracks(deps: ConnectDeps, doc: TrainingDocument) {
  const tracks = new Map<string, TrackPoint[]>();
  for (const run of doc.runs) {
    if (!run.hasTrack) continue;
    // A track that can't be read goes without, as in the export
    const track = await loadTrack(deps.tracks, run.id);
    if (track !== undefined) tracks.set(run.id, track);
  }
  return tracks;
}

async function serverTracks(
  client: Client,
  doc: TrainingDocument,
): Promise<Map<string, TrackPoint[]> | { status: Problem }> {
  const tracks = new Map<string, TrackPoint[]>();
  for (const run of doc.runs) {
    if (!run.hasTrack) continue;
    const answer = await client.track(run.id);
    if (Array.isArray(answer)) tracks.set(run.id, answer);
    else if (answer.status !== 'notFound') return { status: answer.status };
  }
  return tracks;
}

const stateOf = (
  s: Session,
  deps: ConnectDeps,
  generation: string,
  version: number,
  doc: TrainingDocument,
): SyncState => ({
  connection: { address: s.address, account: s.account, generation },
  confirmed: { version, doc },
  queue: [],
  syncedAt: deps.now(),
});

// clear: the account holds a document, which the upload would refuse
async function upload(s: Session, deps: ConnectDeps, clear: boolean): Promise<ConnectResult> {
  if (clear) {
    const cleared = await s.client.clear();
    if (cleared !== 'cleared') return failedWith(cleared);
  }
  const doc = deps.store.doc();
  const done = await s.client.upload(doc, await phoneTracks(deps, doc));
  if ('status' in done) return failedWith(done.status);
  const state = stateOf(s, deps, done.generation, 0, doc);
  // A failed save keeps the state in memory, as the controller does; its next change saves it whole
  if (!saveSyncState(deps.storage, state)) console.warn('Could not save the sync state');
  pending = undefined;
  return { kind: 'connected', state };
}

async function download(s: Session, deps: ConnectDeps, got: Download): Promise<ConnectResult> {
  const tracks = await serverTracks(s.client, got.doc);
  if ('status' in tracks) return failedWith(tracks.status);
  const state = stateOf(s, deps, got.generation, got.version, got.doc);
  try {
    await deps.replaceAll(got.doc, tracks, () => state);
  } catch (e) {
    console.error('Could not replace the training from the server', nameOf(e));
    return failed(NOT_REPLACED);
  }
  pending = undefined;
  return { kind: 'connected', state };
}

async function first(s: Session, deps: ConnectDeps): Promise<ConnectResult> {
  const got = await s.client.document();
  if ('status' in got && got.status !== 'empty') return failedWith(got.status);
  if ('status' in got) return upload(s, deps, false);
  const phone = deps.store.doc();
  switch (firstConnectCase(hasTraining(phone), hasTraining(got.doc))) {
    // The account's document holds settings or a log, no training
    case 'upload':
      return upload(s, deps, true);
    case 'download':
    case 'nothing':
      return download(s, deps, got);
    case 'choose':
      pending = { address: s.address, account: s.account, key: s.key };
      return {
        kind: 'choose',
        phone: summaryOf(phone),
        server: summaryOf(got.doc, s.updatedAt),
      };
  }
}

// What could not be read would be missing from an upload, and an upload can replace the server's
// training
async function alone(
  deps: ConnectDeps,
  flow: () => Promise<ConnectResult>,
): Promise<ConnectResult> {
  if (!deps.storage.loaded()) return failed(UNREADABLE_HERE);
  if (running) return failed(BUSY);
  running = true;
  try {
    return await flow();
  } finally {
    running = false;
  }
}

export const connect = (address: string, deps: ConnectDeps): Promise<ConnectResult> =>
  alone(deps, () => connectOnce(address, deps));

async function connectOnce(address: string, deps: ConnectDeps): Promise<ConnectResult> {
  pending = undefined;
  const origin = checkAddress(address);
  if (origin === undefined) return failed(BAD_ADDRESS);
  const client = deps.client(origin);
  if ((await client.probe(origin)) !== 'openrun') return failed(NO_SERVER);

  const sent = deps.newId();
  const { verifier, challenge } = await pkce();
  let callback: string;
  try {
    ({ url: callback } = await deps.plugin.signIn({
      url: authorizeUrl(origin, { state: sent, challenge, deviceName: DEVICE_NAME }),
      callbackScheme: CALLBACK_SCHEME,
    }));
  } catch (e) {
    if ((e as { code?: unknown } | undefined)?.code === CANCELLED) return { kind: 'cancelled' };
    console.error('The sign-in sheet failed', nameOf(e));
    return failed(NO_SIGN_IN);
  }
  const read = readCallback(callback, sent);
  if (read === 'refused') return failed(NO_SIGN_IN);

  const key = await client.token(read.code, verifier);
  if (key === 'refused') return failed(NO_SIGN_IN);
  if (key === 'offline') return failedWith('offline');
  try {
    await deps.plugin.setKey({ key });
  } catch (e) {
    console.error('Could not save the device key', nameOf(e));
    return failed(KEY_NOT_SAVED);
  }

  const keyed = deps.client(origin, key);
  const status = await keyed.status();
  if ('status' in status) return failedWith(status.status);
  const { account, updatedAt } = status;
  return first(
    { address: origin, account, key, client: keyed, ...(updatedAt !== undefined && { updatedAt }) },
    deps,
  );
}

// Saves the side not kept as a file first; a closed share sheet changes nothing and keeps the key
export const finishChoice = (keep: 'phone' | 'server', deps: ConnectDeps): Promise<ConnectResult> =>
  alone(deps, () => finishOnce(keep, deps));

// Cancel at the choice: the phone stays unconnected and its key is removed
export async function abandonChoice(deps: Pick<ConnectDeps, 'plugin'>): Promise<void> {
  pending = undefined;
  await deps.plugin.deleteKey();
}

// A choose while connected: the account was replaced on another device. The choice is finished
// with the connected server's key
export async function resumeChoice(
  c: Pick<Connection, 'address' | 'account'>,
  deps: Pick<ConnectDeps, 'plugin'>,
): Promise<void> {
  const { key } = await deps.plugin.getKey();
  if (key === undefined) throw new Error('No device key is stored for the connected server');
  pending = { address: c.address, account: c.account, key };
}

async function finishOnce(keep: 'phone' | 'server', deps: ConnectDeps): Promise<ConnectResult> {
  if (pending === undefined) throw new Error('No connect is waiting for a choice');
  const s: Session = { ...pending, client: deps.client(pending.address, pending.key) };
  const got = await s.client.document();
  if ('status' in got && got.status !== 'empty') return failedWith(got.status);
  // Cleared on another device meanwhile: only the phone has training
  if ('status' in got) return upload(s, deps, false);

  if (keep === 'server') {
    const saved = await exported(() => deps.exportPhone());
    if (saved !== true) return saved;
    return download(s, deps, got);
  }
  const tracks = await serverTracks(s.client, got.doc);
  if ('status' in tracks) return failedWith(tracks.status);
  const saved = await exported(() => deps.exportServer(got.doc, tracks));
  if (saved !== true) return saved;
  return upload(s, deps, true);
}

async function exported(save: () => Promise<boolean>): Promise<true | ConnectResult> {
  try {
    return (await save()) ? true : { kind: 'cancelled' };
  } catch (e) {
    console.error('The export before connecting failed', nameOf(e));
    return failed(EXPORT_FAILED);
  }
}
