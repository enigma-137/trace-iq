import { createServer, IncomingMessage, request as httpRequest, Server, ServerResponse } from 'node:http';
import * as net from 'node:net';
import type { Duplex } from 'node:stream';
import { SyntheticSsrfValidator } from './synthetic-ssrf-validator';

const CONNECT_TIMEOUT_MS = 15_000;

/**
 * Loopback proxy that carries all of a synthetic browser's traffic for one run.
 *
 * Playwright's `page.route` is only called for the first URL of a redirect chain and never
 * for WebSockets, so it cannot stop a public page from sending the browser to a private
 * address. Every connection the browser opens passes through here instead. The address that
 * was checked is the address that is dialled, so a DNS answer cannot change in between.
 */
export class SyntheticEgressProxy {
  private readonly server: Server;
  private readonly sockets = new Set<Duplex>();
  private closed = false;
  /** Why connections were refused, oldest first. */
  readonly blocked: string[] = [];

  private constructor(private readonly allowLocal?: boolean) {
    this.server = createServer((req, res) => void this.forwardHttp(req, res));
    this.server.on('connect', (req: IncomingMessage, socket: Duplex, head: Buffer) => void this.tunnel(req, socket, head));
    // Chromium tunnels WebSockets with CONNECT; nothing should upgrade in the clear.
    this.server.on('upgrade', (_req: IncomingMessage, socket: Duplex) => socket.destroy());
    this.server.on('connection', (socket) => this.track(socket));
  }

  static async start(options: { allowLocal?: boolean }): Promise<SyntheticEgressProxy> {
    const proxy = new SyntheticEgressProxy(options.allowLocal);
    await new Promise<void>((resolve, reject) => {
      proxy.server.once('error', reject);
      proxy.server.listen(0, '127.0.0.1', resolve);
    });
    return proxy;
  }

  get url(): string {
    return `http://127.0.0.1:${(this.server.address() as net.AddressInfo).port}`;
  }

  async close(): Promise<void> {
    this.closed = true;
    const done = new Promise<void>((resolve) => this.server.close(() => resolve()));
    for (const socket of this.sockets) socket.destroy();
    await done;
  }

  private track(socket: Duplex): void {
    this.sockets.add(socket);
    socket.on('error', () => socket.destroy());
    socket.on('close', () => this.sockets.delete(socket));
  }

  /** Checks the target and returns connection options pinned to the checked addresses. */
  private async authorize(target: URL) {
    try {
      const { resolvedIps } = await SyntheticSsrfValidator.validateUrlAsync(target.href, { allowLocal: this.allowLocal });
      const addresses = resolvedIps.map((address) => ({ address, family: net.isIP(address) }));
      const lookup: net.LookupFunction = (_hostname, options, callback) => {
        if (options.all) callback(null, addresses);
        else callback(null, addresses[0].address, addresses[0].family);
      };
      return {
        host: target.hostname.replace(/^\[|\]$/g, ''),
        port: Number(target.port || 80),
        // No addresses means local targets are allowed and nothing was resolved.
        ...(addresses.length > 0 ? { lookup } : {})
      };
    } catch (err: any) {
      if (this.blocked.length < 50) this.blocked.push(err.message);
      throw err;
    }
  }

  private async forwardHttp(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      const target = new URL(req.url ?? '');
      const connection = await this.authorize(target);
      if (this.closed || req.socket.destroyed) return;

      const headers = { ...req.headers };
      delete headers['proxy-connection'];
      delete headers['proxy-authorization'];

      const upstream = httpRequest({
        ...connection,
        method: req.method,
        path: `${target.pathname}${target.search}`,
        headers,
        agent: false
      });
      upstream.on('socket', (socket) => this.track(socket));
      upstream.on('error', () => req.socket.destroy());
      upstream.on('response', (response) => {
        response.on('error', () => req.socket.destroy());
        try {
          res.writeHead(response.statusCode ?? 502, response.statusMessage, response.rawHeaders);
          response.pipe(res);
        } catch {
          req.socket.destroy();
        }
      });
      res.on('close', () => upstream.destroy());
      req.pipe(upstream);
    } catch {
      // Closing without an answer makes the page load fail, instead of showing an error page
      // that a monitor step could mistake for the site.
      req.socket.destroy();
    }
  }

  private async tunnel(req: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
    try {
      const connection = await this.authorize(new URL(`http://${req.url}`));
      if (this.closed || socket.destroyed) return;

      const upstream = net.connect(connection);
      this.track(upstream);
      upstream.setTimeout(CONNECT_TIMEOUT_MS, () => upstream.destroy());
      upstream.once('connect', () => {
        upstream.setTimeout(0);
        socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head.length > 0) upstream.write(head);
        upstream.pipe(socket);
        socket.pipe(upstream);
      });
      upstream.on('close', () => socket.destroy());
      socket.on('close', () => upstream.destroy());
    } catch {
      socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n');
    }
  }
}
