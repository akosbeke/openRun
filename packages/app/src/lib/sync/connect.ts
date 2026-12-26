import type { TrackPoint } from '@plansays/engine';
import type { ConnectProblem } from '@plansays/text';
import type { TrainingDocument } from '@plansays/training';
import type { PlanStorage } from '../planStore';
import { loadTrack } from '../runStore';
import type { TrackStore } from '../trackStore';
import type { TrainingStore } from '../trainingStore';
import { checkAddress } from './client';
import type { Client } from './client';
import { hasTraining, summaryOf } from './controller';
import type { ServerConnectPlugin } from './serverConnect';
import { saveSyncState } from './state';
import type { Confirmed, Connection, Summary, SyncState } from './types';

export type FirstConnect = 'upload' | 'download' | 'choose' | 'nothing';

export type ConnectResult =
  | { kind: 'connected'; state: SyncState }
  | { kind: 'choose'; phone: Summary; server: Summary }
  | { kind: 'cancelled' }
  | { kind: 'failed'; problem: ConnectProblem };

export type ConnectDeps = {
  // key: the bearer every call carries; without one, only probe and token work
  client: (address: string, key?: string) => Client;
  plugin: ServerConnectPlugin;
  store: Pick<TrainingStore, 'doc'>;
  storage: PlanStorage & { loaded(): boolean };
  tracks: Pick<TrackStore, 'read'>;
  now: () => string;
  newId: () => string;
  // The language in use with the region, such as "hu-HU"
  language: () => string;
  // false when the runner closed the share sheet without saving
  exportPhone(): Promise<boolean>;
  exportServer(doc: TrainingDocument, tracks: ReadonlyMap<string, TrackPoint[]>): Promise<boolean>;
  replaceAll: (
    doc: TrainingDocument,
    tracks: ReadonlyMap<string, TrackPoint[]>,
    state: () => SyncState | undefined,
  ) => Promise<void>;
};

// The app and every server know each other by these
const CLIENT_ID = 'plansays-app';
const REDIRECT_URI = 'run.plansays.app://connected';
const CALLBACK_SCHEME = 'run.plansays.app';
// The plugin rejects with this code when the runner closes the sign-in sheet
const CANCELLED = 'cancelled';
// No source of the model name yet; the server shows it in the account's device list
const DEVICE_NAME = 'iPhone';

const failed = (problem: ConnectProblem): ConnectResult => ({ kind: 'failed', problem });

export function firstConnectCase(
  phoneHasTraining: boolean,
  accountHasTraining: boolean,
): FirstConnect {
  if (phoneHasTraining) return accountHasTraining ? 'choose' : 'upload';
  return accountHasTraining ? 'download' : 'nothing';
}

export function authorizeUrl(
  address: string,
  p: { state: string; challenge: string; deviceName: string; locale: string },
): string {
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    state: p.state,
    code_challenge: p.challenge,
    code_challenge_method: 'S256',
    device_name: p.deviceName,
    // The server's pages follow it before the browser's language
    ui_locales: p.locale,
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
type Download = { generation: string } & Confirmed;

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
): Promise<Map<string, TrackPoint[]> | { status: ConnectProblem }> {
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
  { generation, ...confirmed }: Download,
): SyncState => ({
  connection: { address: s.address, account: s.account, generation },
  confirmed,
  queue: [],
  syncedAt: deps.now(),
});

// clear: the account holds a document, which the upload would refuse
async function upload(s: Session, deps: ConnectDeps, clear: boolean): Promise<ConnectResult> {
  if (clear) {
    const cleared = await s.client.clear();
    if (cleared !== 'cleared') return failed(cleared);
  }
  const doc = deps.store.doc();
  const done = await s.client.upload(doc, await phoneTracks(deps, doc));
  if ('status' in done) return failed(done.status);
  const state = stateOf(s, deps, { generation: done.generation, version: 0, doc });
  // A failed save keeps the state in memory, as the controller does; its next change saves it whole
  if (!saveSyncState(deps.storage, state)) console.warn('Could not save the sync state');
  pending = undefined;
  return { kind: 'connected', state };
}

async function download(s: Session, deps: ConnectDeps, got: Download): Promise<ConnectResult> {
  const tracks = await serverTracks(s.client, got.doc);
  if ('status' in tracks) return failed(tracks.status);
  const state = stateOf(s, deps, got);
  try {
    await deps.replaceAll(got.doc, tracks, () => state);
  } catch (e) {
    console.error('Could not replace the training from the server', nameOf(e));
    return failed('notReplaced');
  }
  pending = undefined;
  return { kind: 'connected', state };
}

async function first(s: Session, deps: ConnectDeps): Promise<ConnectResult> {
  const got = await s.client.document();
  if ('status' in got && got.status !== 'empty') return failed(got.status);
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
  if (!deps.storage.loaded()) return failed('unreadableHere');
  if (running) return failed('busy');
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
  if (origin === undefined) return failed('badAddress');
  const client = deps.client(origin);
  const found = await client.probe(origin);
  // Its sign-in page would refuse this app without a reason
  if (found === 'tooOld') return failed('updateServer');
  if (found !== 'plansays') return failed('noServer');

  const sent = deps.newId();
  const { verifier, challenge } = await pkce();
  let callback: string;
  try {
    ({ url: callback } = await deps.plugin.signIn({
      url: authorizeUrl(origin, {
        state: sent,
        challenge,
        deviceName: DEVICE_NAME,
        locale: deps.language(),
      }),
      callbackScheme: CALLBACK_SCHEME,
    }));
  } catch (e) {
    if ((e as { code?: unknown } | undefined)?.code === CANCELLED) return { kind: 'cancelled' };
    console.error('The sign-in sheet failed', nameOf(e));
    return failed('noSignIn');
  }
  const read = readCallback(callback, sent);
  if (read === 'refused') return failed('noSignIn');

  const key = await client.token(read.code, verifier);
  if (key === 'refused') return failed('noSignIn');
  if (key === 'offline') return failed('offline');
  try {
    await deps.plugin.setKey({ key });
  } catch (e) {
    console.error('Could not save the device key', nameOf(e));
    return failed('keyNotSaved');
  }

  const keyed = deps.client(origin, key);
  const status = await keyed.status();
  if ('status' in status) return failed(status.status);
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
  if ('status' in got && got.status !== 'empty') return failed(got.status);
  // Cleared on another device meanwhile: only the phone has training
  if ('status' in got) return upload(s, deps, false);

  if (keep === 'server') {
    const saved = await exported(() => deps.exportPhone());
    if (saved !== true) return saved;
    return download(s, deps, got);
  }
  const tracks = await serverTracks(s.client, got.doc);
  if ('status' in tracks) return failed(tracks.status);
  const saved = await exported(() => deps.exportServer(got.doc, tracks));
  if (saved !== true) return saved;
  return upload(s, deps, true);
}

async function exported(save: () => Promise<boolean>): Promise<true | ConnectResult> {
  try {
    return (await save()) ? true : { kind: 'cancelled' };
  } catch (e) {
    console.error('The export before connecting failed', nameOf(e));
    return failed('exportFailed');
  }
}
