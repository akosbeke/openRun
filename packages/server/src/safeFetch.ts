import type { LookupAddress } from 'node:dns';
import { lookup } from 'node:dns/promises';
import type { ClientRequest, IncomingMessage, RequestOptions } from 'node:http';
import { request } from 'node:https';
import { isIPv4, isIPv6, type LookupFunction } from 'node:net';

export const FETCH_TIMEOUT_MS = 5000;
export const MAX_DOCUMENT_BYTES = 64 * 1024;

export type Resolve = (hostname: string) => Promise<readonly LookupAddress[]>;
export type Transport = (
  options: RequestOptions,
  onResponse: (res: IncomingMessage) => void,
) => ClientRequest;

export interface FetchOptions {
  resolve?: Resolve;
  transport?: Transport;
  timeoutMs?: number;
}

/** Why a client metadata document was not fetched; the message never holds the address. */
export class FetchRefusedError extends Error {
  override name = 'FetchRefusedError';
}

const systemResolve: Resolve = (hostname) => lookup(hostname, { all: true });

/**
 * A JSON document from an https address on a public host, fetched once: no redirects, at most
 * 64 KiB, within 5 s including the address lookup. The connection goes to the address checked.
 */
export async function fetchJson(raw: string, opts: FetchOptions = {}): Promise<unknown> {
  const url = checkUrl(raw);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? FETCH_TIMEOUT_MS);
  const timedOut = new Promise<never>((_, reject) =>
    controller.signal.addEventListener('abort', () => reject(refused('took too long')), {
      once: true,
    }),
  );
  try {
    const address = await Promise.race([
      publicAddress(url, opts.resolve ?? systemResolve),
      timedOut,
    ]);
    return await Promise.race([
      get(url, address, opts.transport ?? request, controller.signal),
      timedOut,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

const refused = (reason: string) => new FetchRefusedError(`The client metadata ${reason}`);

function checkUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw refused('address is not a URL');
  }
  if (url.protocol !== 'https:' || url.port !== '' || url.username || url.password) {
    throw refused('address must be https on port 443');
  }
  return url;
}

const bareHost = (url: URL) => url.hostname.replace(/^\[(.*)\]$/, '$1');

async function publicAddress(url: URL, resolve: Resolve): Promise<LookupAddress> {
  let addresses: readonly LookupAddress[];
  try {
    addresses = await resolve(bareHost(url));
  } catch {
    throw refused('host does not resolve');
  }
  const first = addresses[0];
  // One private address is enough to refuse: a later lookup could pick it.
  if (!first || !addresses.every((a) => isPublicAddress(a.address))) {
    throw refused('host is not public');
  }
  return first;
}

/** A lookup that answers with the checked address only, so the socket can't go elsewhere. */
function pinned({ address, family }: LookupAddress): LookupFunction {
  return (_hostname, options, callback) => {
    if (options.all) callback(null, [{ address, family }]);
    else callback(null, address, family);
  };
}

function get(
  url: URL,
  address: LookupAddress,
  transport: Transport,
  signal: AbortSignal,
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const stop = (reason: string) => {
      reject(refused(reason));
      req.destroy();
    };
    const req = transport(
      {
        hostname: bareHost(url),
        port: 443,
        path: url.pathname + url.search,
        method: 'GET',
        headers: { Accept: 'application/json' },
        lookup: pinned(address),
        agent: false,
        signal,
      },
      (res) => {
        if (res.statusCode !== 200) return stop(`answered ${res.statusCode}`);
        const type = (res.headers['content-type'] ?? '').split(';', 1)[0]?.trim().toLowerCase();
        if (type !== 'application/json') return stop('is not JSON');
        if (Number(res.headers['content-length'] ?? 0) > MAX_DOCUMENT_BYTES) {
          return stop('is too large');
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_DOCUMENT_BYTES) stop('is too large');
          else chunks.push(chunk);
        });
        res.on('end', () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
          } catch {
            reject(refused('is not JSON'));
          }
        });
        res.on('error', () => reject(refused('could not be read')));
      },
    );
    req.on('error', () => reject(refused('could not be read')));
    signal.addEventListener('abort', () => req.destroy(), { once: true });
    req.end();
  });
}

const IPV4_REFUSED: readonly (readonly [string, number])[] = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  // Multicast, reserved and broadcast
  ['224.0.0.0', 3],
];

function ipv4Number(address: string): number {
  return address.split('.').reduce((n, part) => n * 256 + Number(part), 0);
}

function inV4(value: number, [base, bits]: readonly [string, number]): boolean {
  const shift = 32 - bits;
  return Math.floor(value / 2 ** shift) === Math.floor(ipv4Number(base) / 2 ** shift);
}

const publicV4 = (value: number) => !IPV4_REFUSED.some((range) => inV4(value, range));

function ipv6Number(address: string): bigint {
  let text = address.toLowerCase();
  const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(text);
  if (dotted?.[1]) {
    const v4 = ipv4Number(dotted[1]);
    text = `${text.slice(0, dotted.index)}${Math.floor(v4 / 65536).toString(16)}:${(v4 % 65536).toString(16)}`;
  }
  const [head = '', tail] = text.split('::');
  const words = (part: string) => (part ? part.split(':') : []);
  const fill = tail === undefined ? 0 : 8 - words(head).length - words(tail).length;
  return [...words(head), ...Array<string>(fill).fill('0'), ...words(tail ?? '')].reduce(
    (n, word) => (n << 16n) | BigInt(parseInt(word, 16)),
    0n,
  );
}

const inV6 = (value: bigint, base: string, bits: number) =>
  value >> BigInt(128 - bits) === ipv6Number(base) >> BigInt(128 - bits);
const embeddedV4 = (value: bigint, shift: bigint) => Number((value >> shift) & 0xffffffffn);

/** Whether an address is one the internet routes to: not loopback, private, link-local or reserved. */
export function isPublicAddress(address: string): boolean {
  if (isIPv4(address)) return publicV4(ipv4Number(address));
  // A zone id only goes with link-local addresses
  if (!isIPv6(address) || address.includes('%')) return false;
  const value = ipv6Number(address);
  if (inV6(value, '::ffff:0:0', 96) || inV6(value, '64:ff9b::', 96)) {
    return publicV4(embeddedV4(value, 0n));
  }
  if (inV6(value, '2002::', 16)) return publicV4(embeddedV4(value, 80n));
  // Global unicast only; Teredo and documentation addresses inside it are refused too
  return inV6(value, '2000::', 3) && !inV6(value, '2001::', 32) && !inV6(value, '2001:db8::', 32);
}
