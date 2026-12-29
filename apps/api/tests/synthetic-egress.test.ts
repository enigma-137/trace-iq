import { createSocket, Socket as UdpSocket } from 'node:dgram';
import { createServer, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SyntheticStep } from '@traceiq/types';
import { SyntheticRunnerService } from '../src/modules/synthetic-monitoring/synthetic-runner.service';
import { SyntheticSsrfValidator } from '../src/modules/synthetic-monitoring/synthetic-ssrf-validator';

/**
 * A "public" site that tries to send the browser to an "internal" server. Both run on
 * loopback, so the validator is stubbed to accept only the public site; everything else
 * goes through its real checks. The internal server must never be contacted.
 */
describe('synthetic browser egress', () => {
  let site: Server;
  let internal: Server;
  let udp: UdpSocket;
  let siteUrl: string;
  let internalHost: string;
  let hits: string[];
  const runner = new SyntheticRunnerService();
  const listen = (server: Server) => new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const portOf = (server: Server) => (server.address() as AddressInfo).port;

  beforeAll(async () => {
    internal = createServer((req, res) => {
      hits.push(`http ${req.url}`);
      res.end('<h1>internal secret</h1>');
    });
    internal.on('upgrade', (req, socket) => {
      hits.push(`ws ${req.url}`);
      socket.destroy();
    });
    udp = createSocket('udp4');
    udp.on('message', () => hits.push('udp'));
    await Promise.all([listen(internal), new Promise<void>((resolve) => udp.bind(0, '127.0.0.1', resolve))]);
    internalHost = `127.0.0.1:${portOf(internal)}`;

    site = createServer((req, res) => {
      const page = (script: string) => res.end(`<h1>public</h1><p id="out"></p><script>const done = (t) => out.textContent = t;${script}</script>`);
      if (req.url === '/redirect') return void res.writeHead(302, { Location: `http://${internalHost}/admin` }).end();
      if (req.url === '/metadata') return void res.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data' }).end();
      if (req.url === '/echo') return void req.pipe(res);
      res.setHeader('Content-Type', 'text/html');
      if (req.url === '/ws') return page(`const s = new WebSocket('ws://${internalHost}/ws'); s.onclose = () => done('closed');`);
      if (req.url === '/subresource') return page(`fetch('/redirect', { mode: 'no-cors' }).then(() => done('loaded'), () => done('refused'));`);
      if (req.url === '/own-ws') return page(`const s = new WebSocket('ws://' + location.host + '/'); s.onopen = () => done('open');`);
      if (req.url === '/post') return page(`fetch('/echo', { method: 'POST', body: 'sent body' }).then((r) => r.text()).then(done);`);
      if (req.url === '/webrtc') {
        return page(`const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:${udp.address().port}' }] });
          pc.createDataChannel('x'); pc.createOffer().then((o) => pc.setLocalDescription(o)); setTimeout(() => done('tried'), 1500);`);
      }
      return page('');
    });
    site.on('upgrade', (req, socket) => {
      // Enough of a handshake for the browser to report the socket as open.
      void import('node:crypto').then(({ createHash }) => {
        const accept = createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
        socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
      });
    });
    await listen(site);
    siteUrl = `http://127.0.0.1:${portOf(site)}`;
  });

  beforeEach(() => {
    hits = [];
    const validate = SyntheticSsrfValidator.validateUrlAsync.bind(SyntheticSsrfValidator);
    vi.spyOn(SyntheticSsrfValidator, 'validateUrlAsync').mockImplementation(async (url, options) => {
      const { host, origin } = new URL(url);
      return host === new URL(siteUrl).host ? { url, origin, resolvedIps: ['127.0.0.1'] } : validate(url, options);
    });
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(() => {
    udp.close();
    for (const server of [site, internal]) {
      server.closeAllConnections();
      server.close();
    }
  });

  const run = (path: string, steps: SyntheticStep[] = []) =>
    runner.execute({
      runId: 'srun_egress',
      projectId: 'proj_egress',
      baseUrl: siteUrl,
      browserType: 'chromium',
      viewportWidth: 1280,
      viewportHeight: 720,
      timeoutMs: 8000,
      steps: [{ type: 'navigate', url: `${siteUrl}${path}` }, ...steps],
      allowLocal: false
    });
  const outputs = (value: string): SyntheticStep[] => [
    { type: 'wait_for', selector: '#out:not(:empty)' },
    { type: 'assert_text', selector: '#out', value }
  ];

  it.each([['/redirect', '127.0.0.1'], ['/metadata', '169.254.169.254']])(
    'fails the run when %s redirects to a private address',
    async (path, address) => {
      const result = await run(path);
      expect(result.status).toBe('failed');
      expect(result.failureReason).toContain('SSRF Protection');
      expect(result.failureReason).toContain(address);
      expect(hits).toEqual([]);
    },
    30000
  );

  it.each([['/ws', 'closed'], ['/subresource', 'refused'], ['/webrtc', 'tried']])(
    'keeps %s away from the internal server',
    async (path, outcome) => {
      const result = await run(path, outputs(outcome));
      expect(result.failureReason).toBeNull();
      expect(hits).toEqual([]);
    },
    30000
  );

  it.each([['/own-ws', 'open'], ['/post', 'sent body']])(
    'still lets the site use %s',
    async (path, outcome) => {
      const result = await run(path, outputs(outcome));
      expect(result.failureReason).toBeNull();
    },
    30000
  );
});
