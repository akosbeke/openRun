import type { LookupAddress } from 'node:dns';
import { EventEmitter } from 'node:events';
import {
  createServer,
  request as httpRequest,
  type ClientRequest,
  type RequestOptions,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  FETCH_TIMEOUT_MS,
  FetchRefusedError,
  fetchJson,
  isPublicAddress,
  type Resolve,
  type Transport,
} from './safeFetch.js';

const PUBLIC = '93.184.216.34';
const URL_ = 'https://client.example.com/oauth/client.json';
const publicResolve: Resolve = () => Promise.resolve([{ address: PUBLIC, family: 4 }]);

describe('isPublicAddress', () => {
  it.each([
    '0.0.0.0',
    '10.1.2.3',
    '100.64.0.1',
    '100.127.255.255',
    '127.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.255',
    '192.0.0.1',
    '192.168.1.1',
    '198.18.0.1',
    '198.19.255.255',
    '224.0.0.1',
    '240.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '::127.0.0.1',
    'fc00::1',
    'fd00::1',
    'fe80::1',
    'fe80::1%en0',
    'ff02::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:10.0.0.1',
    '64:ff9b::a9fe:a9fe',
    '64:ff9b::169.254.169.254',
    '2001:db8::1',
    '2002:a00:1::1',
    'not-an-address',
    '',
  ])('refuses %s (loopback, private, link-local, unique-local, CGNAT or reserved)', (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each([
    '8.8.8.8',
    '1.1.1.1',
    '100.63.255.255',
    '100.128.0.0',
    '172.15.255.255',
    '172.32.0.0',
    '198.17.255.255',
    '198.20.0.0',
    '223.255.255.255',
    '2606:4700::1111',
    '2a00:1450:4001::1',
    '::ffff:8.8.8.8',
    '64:ff9b::808:808',
    '2002:808:808::1',
  ])('allows the public address %s', (address) => {
    expect(isPublicAddress(address)).toBe(true);
  });
});

describe('fetchJson', () => {
  let server: Server;
  let port: number;
  let handler: (res: ServerResponse) => void;

  beforeEach(async () => {
    handler = (res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    };
    server = createServer((_req, res) => handler(res));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });

  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  // Sends the request the real code built to the local plain-HTTP server instead of the internet.
  const seen: RequestOptions[] = [];
  const local: Transport = (options, onResponse) => {
    seen.push(options);
    return httpRequest({ ...options, hostname: '127.0.0.1', port, lookup: undefined }, onResponse);
  };
  beforeEach(() => {
    seen.length = 0;
  });

  const refusal = (promise: Promise<unknown>) =>
    promise.then(
      () => undefined,
      (e: unknown) => {
        expect(e).toBeInstanceOf(FetchRefusedError);
        return (e as FetchRefusedError).message;
      },
    );

  it('reads a JSON document from a public https address', async () => {
    await expect(fetchJson(URL_, { resolve: publicResolve, transport: local })).resolves.toEqual({
      ok: true,
    });
    expect(seen[0]).toMatchObject({
      hostname: 'client.example.com',
      port: 443,
      path: '/oauth/client.json',
      method: 'GET',
    });
  });

  it.each([
    ['http://client.example.com/c.json'],
    ['https://client.example.com:8443/c.json'],
    ['https://user:pw@client.example.com/c.json'],
    ['not a url'],
  ])('refuses %s without looking it up', async (url) => {
    const resolve = vi.fn(publicResolve);
    expect(await refusal(fetchJson(url, { resolve, transport: local }))).toBeDefined();
    expect(resolve).not.toHaveBeenCalled();
    expect(seen).toHaveLength(0);
  });

  it('allows port 443 written out', async () => {
    await expect(
      fetchJson('https://client.example.com:443/c.json', {
        resolve: publicResolve,
        transport: local,
      }),
    ).resolves.toEqual({ ok: true });
  });

  it('refuses a host when any one of its addresses is not public', async () => {
    const resolve: Resolve = () =>
      Promise.resolve([
        { address: PUBLIC, family: 4 },
        { address: '169.254.169.254', family: 4 },
      ]);
    expect(await refusal(fetchJson(URL_, { resolve, transport: local }))).toBeDefined();
    expect(seen).toHaveLength(0);
  });

  it('refuses a host that does not resolve', async () => {
    const resolve: Resolve = () =>
      Promise.reject(Object.assign(new Error('x'), { code: 'ENOTFOUND' }));
    expect(await refusal(fetchJson(URL_, { resolve, transport: local }))).toBeDefined();
  });

  it('connects to the checked address, not a second lookup', async () => {
    const answers: LookupAddress[][] = [
      [{ address: PUBLIC, family: 4 }],
      [{ address: '127.0.0.1', family: 4 }],
    ];
    const resolve = vi.fn<Resolve>(() => Promise.resolve(answers.shift() ?? []));
    await fetchJson(URL_, { resolve, transport: local });
    expect(resolve).toHaveBeenCalledTimes(1);
    const lookup = seen[0]?.lookup;
    expect(lookup).toBeTypeOf('function');
    const all = await new Promise((done) =>
      lookup?.('client.example.com', { all: true }, (_e, addresses) => done(addresses)),
    );
    expect(all).toEqual([{ address: PUBLIC, family: 4 }]);
    const one = await new Promise((done) =>
      lookup?.('client.example.com', {}, (_e, address, family) => done([address, family])),
    );
    expect(one).toEqual([PUBLIC, 4]);
    expect(resolve).toHaveBeenCalledTimes(1);
  });

  it('does not follow redirects', async () => {
    let hits = 0;
    handler = (res) => {
      hits++;
      res.writeHead(302, { Location: 'https://client.example.com/other.json' });
      res.end();
    };
    expect(await refusal(fetchJson(URL_, { resolve: publicResolve, transport: local }))).toBe(
      'The client metadata answered 302',
    );
    expect(hits).toBe(1);
  });

  it('refuses an answer that is not JSON', async () => {
    handler = (res) => {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('{"ok":true}');
    };
    expect(await refusal(fetchJson(URL_, { resolve: publicResolve, transport: local }))).toBe(
      'The client metadata is not JSON',
    );
    handler = (res) => {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end('{"ok":');
    };
    expect(await refusal(fetchJson(URL_, { resolve: publicResolve, transport: local }))).toBe(
      'The client metadata is not JSON',
    );
  });

  it('stops at 64 KiB', async () => {
    const body = `{"pad":"${'x'.repeat(64 * 1024)}"}`;
    handler = (res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(body);
    };
    expect(await refusal(fetchJson(URL_, { resolve: publicResolve, transport: local }))).toBe(
      'The client metadata is too large',
    );
    // Without a length up front, the count stops the read.
    let written = 0;
    handler = (res) => {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Transfer-Encoding': 'chunked' });
      res.write('{"pad":"');
      const timer = setInterval(() => {
        if (res.destroyed) return clearInterval(timer);
        written += 16 * 1024;
        res.write('x'.repeat(16 * 1024));
      }, 1);
    };
    expect(await refusal(fetchJson(URL_, { resolve: publicResolve, transport: local }))).toBe(
      'The client metadata is too large',
    );
    expect(written).toBeLessThan(1024 * 1024);
  });

  it('accepts a document just under 64 KiB', async () => {
    const pad = 64 * 1024 - '{"pad":""}'.length;
    handler = (res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(`{"pad":"${'x'.repeat(pad)}"}`);
    };
    await expect(
      fetchJson(URL_, { resolve: publicResolve, transport: local }),
    ).resolves.toHaveProperty('pad');
  });

  it('refuses an answer other than 200', async () => {
    handler = (res) => {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end('{}');
    };
    expect(await refusal(fetchJson(URL_, { resolve: publicResolve, transport: local }))).toBe(
      'The client metadata answered 404',
    );
  });

  describe('time limit', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    class SilentRequest extends EventEmitter {
      destroyed = false;
      end() {}
      destroy() {
        this.destroyed = true;
      }
    }

    it('times out after 5 s', async () => {
      expect(FETCH_TIMEOUT_MS).toBe(5000);
      vi.useFakeTimers();
      const req = new SilentRequest();
      const transport: Transport = () => req as unknown as ClientRequest;
      const result = refusal(fetchJson(URL_, { resolve: publicResolve, transport }));
      let settled = false;
      void result.then(() => (settled = true));
      await vi.advanceTimersByTimeAsync(4999);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(await result).toBe('The client metadata took too long');
      expect(req.destroyed).toBe(true);
    });

    it('counts the address lookup in the 5 s', async () => {
      vi.useFakeTimers();
      const resolve: Resolve = () => new Promise(() => {});
      const result = refusal(fetchJson(URL_, { resolve, transport: local }));
      await vi.advanceTimersByTimeAsync(5000);
      expect(await result).toBe('The client metadata took too long');
      expect(seen).toHaveLength(0);
    });

    it('stops a body that trickles past 5 s', async () => {
      handler = (res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.write('{');
      };
      expect(
        await refusal(
          fetchJson(URL_, { resolve: publicResolve, transport: local, timeoutMs: 100 }),
        ),
      ).toBe('The client metadata took too long');
    });
  });
});
