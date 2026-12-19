import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import {
  encodeImmichProxyBaseUrl,
  handleImmichProxyRequest,
  ImmichServerOriginAllowlist,
  INTERNAL_IMMICH_COMPANION_ORIGIN,
  parseImmichProxyRequestUrl,
  validateImmichServerOrigin,
} from '../../src-electron/immich-proxy';

describe('Immich scoped main-process proxy security boundaries', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('rejects non-HTTP(S) schemes, cloud metadata endpoints, link-local hosts, embedded credentials, and control chars', () => {
    expect(validateImmichServerOrigin('http://127.0.0.1:2283/api')).toBe('http://127.0.0.1:2283');
    expect(validateImmichServerOrigin('http://192.168.1.50:2283')).toBe('http://192.168.1.50:2283');
    expect(validateImmichServerOrigin('https://photos.example.com:8443')).toBe(
      'https://photos.example.com:8443',
    );
    expect(validateImmichServerOrigin('http://[::1]:2283')).toBe('http://[::1]:2283');

    expect(() => validateImmichServerOrigin('file:///C:/Windows/win.ini')).toThrow();
    expect(() => validateImmichServerOrigin('ftp://127.0.0.1:21')).toThrow();
    expect(() => validateImmichServerOrigin('http://169.254.169.254/latest/meta-data')).toThrow(
      /blocked/i,
    );
    expect(() => validateImmichServerOrigin('http://[fd00:ec2::254]/latest')).toThrow(/blocked/i);
    expect(() =>
      validateImmichServerOrigin('http://metadata.google.internal/computeMetadata/v1/'),
    ).toThrow(/blocked/i);
    expect(() => validateImmichServerOrigin('http://[fe80::1]:2283')).toThrow(/blocked/i);
    expect(() => validateImmichServerOrigin('http://user:pass@127.0.0.1:2283')).toThrow(
      /credentials/i,
    );
    expect(() => validateImmichServerOrigin('http://127.0.0.1:2283/\u0000evil')).toThrow();
    expect(() => validateImmichServerOrigin('https://immich.invalid/')).toThrow(/blocked/i);

    const ipv6Encoded = encodeImmichProxyBaseUrl(
      'http://[::1]:2283',
      INTERNAL_IMMICH_COMPANION_ORIGIN,
    );
    const parsed = parseImmichProxyRequestUrl(new URL(`${ipv6Encoded}/api/albums?shared=false`));
    expect(parsed.targetOrigin).toBe('http://[::1]:2283');
    expect(parsed.targetUrl.href).toBe('http://[::1]:2283/api/albums?shared=false');
  });

  it('rejects arbitrary unconfigured hosts and cross-site requests with 403 (0 requests forwarded)', async () => {
    let unconfiguredHits = 0;
    const unconfiguredServer = http.createServer((_req, res) => {
      unconfiguredHits += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ leaked: true }));
    });
    await new Promise<void>((resolve) =>
      unconfiguredServer.listen(0, '127.0.0.1', () => resolve()),
    );
    cleanups.push(
      () => new Promise<void>((resolve) => unconfiguredServer.close(() => resolve())),
    );
    const unconfiguredPort = (unconfiguredServer.address() as { port: number }).port;
    const unconfiguredOrigin = `http://127.0.0.1:${unconfiguredPort}`;

    // Allowlist contains a completely different origin
    const allowlist = new ImmichServerOriginAllowlist(null, ['http://127.0.0.1:2283']);
    const unconfiguredProxyUrl = `${encodeImmichProxyBaseUrl(
      unconfiguredOrigin,
      INTERNAL_IMMICH_COMPANION_ORIGIN,
    )}/api/albums`;

    const unconfiguredRes = await handleImmichProxyRequest(new Request(unconfiguredProxyUrl), {
      allowlist,
      rendererOrigin: INTERNAL_IMMICH_COMPANION_ORIGIN,
    });
    expect(unconfiguredRes.status).toBe(403);
    expect(unconfiguredHits).toBe(0);

    // Cross-site request to an allowlisted origin must also return 403
    const crossSiteRes = await handleImmichProxyRequest(
      new Request(`${INTERNAL_IMMICH_COMPANION_ORIGIN}/_immich_proxy/http/127.0.0.1:2283/api/albums`, {
        headers: {
          origin: 'https://evil.example',
          'sec-fetch-site': 'cross-site',
        },
      }),
      {
        allowlist,
        rendererOrigin: INTERNAL_IMMICH_COMPANION_ORIGIN,
      },
    );
    expect(crossSiteRes.status).toBe(403);
  });

  it('blocks SSRF redirects to cloud metadata or unconfigured origins with 403', async () => {
    const sourceServer = http.createServer((req, res) => {
      if (req.url === '/redirect-metadata') {
        res.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data/' });
        res.end();
        return;
      }
      if (req.url === '/redirect-unconfigured') {
        res.writeHead(302, { Location: 'http://127.0.0.1:65432/secret' });
        res.end();
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => sourceServer.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => sourceServer.close(() => resolve())));
    const sourcePort = (sourceServer.address() as { port: number }).port;
    const sourceOrigin = `http://127.0.0.1:${sourcePort}`;

    const allowlist = new ImmichServerOriginAllowlist(null, [sourceOrigin]);
    const proxyBase = encodeImmichProxyBaseUrl(sourceOrigin, INTERNAL_IMMICH_COMPANION_ORIGIN);

    const metaRes = await handleImmichProxyRequest(new Request(`${proxyBase}/redirect-metadata`), {
      allowlist,
      rendererOrigin: INTERNAL_IMMICH_COMPANION_ORIGIN,
    });
    expect(metaRes.status).toBe(403);

    const unconfiguredRedirectRes = await handleImmichProxyRequest(
      new Request(`${proxyBase}/redirect-unconfigured`),
      {
        allowlist,
        rendererOrigin: INTERNAL_IMMICH_COMPANION_ORIGIN,
      },
    );
    expect(unconfiguredRedirectRes.status).toBe(403);
  });

  it('strips x-api-key, authorization, and cookie on bodyless cross-origin redirects', async () => {
    let seenHeaders: Record<string, string | undefined> = {};

    const targetServer = http.createServer((req, res) => {
      seenHeaders = {
        'x-api-key': req.headers['x-api-key'] as string | undefined,
        authorization: req.headers.authorization,
        cookie: req.headers.cookie,
      };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise<void>((resolve) => targetServer.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => targetServer.close(() => resolve())));
    const targetPort = (targetServer.address() as { port: number }).port;
    const targetOrigin = `http://127.0.0.1:${targetPort}`;

    const sourceServer = http.createServer((_req, res) => {
      res.writeHead(302, { Location: `${targetOrigin}/api/server/ping` });
      res.end();
    });
    await new Promise<void>((resolve) => sourceServer.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => sourceServer.close(() => resolve())));
    const sourcePort = (sourceServer.address() as { port: number }).port;
    const sourceOrigin = `http://127.0.0.1:${sourcePort}`;

    const allowlist = new ImmichServerOriginAllowlist(null, [sourceOrigin, targetOrigin]);
    const proxyBase = encodeImmichProxyBaseUrl(sourceOrigin, INTERNAL_IMMICH_COMPANION_ORIGIN);

    const res = await handleImmichProxyRequest(
      new Request(`${proxyBase}/api/redirect-get`, {
        method: 'GET',
        headers: {
          authorization: 'Bearer sensitive-jwt',
          cookie: 'immich_access_token=sensitive-cookie',
        },
      }),
      {
        allowlist,
        getApiKeyForOrigin: (origin) => (origin === sourceOrigin ? 'secret-immich-api-key' : null),
        rendererOrigin: INTERNAL_IMMICH_COMPANION_ORIGIN,
      },
    );

    expect(res.status).toBe(200);
    expect(seenHeaders['x-api-key']).toBeUndefined();
    expect(seenHeaders.authorization).toBeUndefined();
    expect(seenHeaders.cookie).toBeUndefined();
  });

  it('fails closed (403, 0 bytes forwarded) on cross-origin 307 and 308 POST redirects carrying a request body, while stripping credentials on 303 POST->GET', async () => {
    let targetHitCount = 0;
    let targetBytesReceived = 0;
    let lastTargetMethod: string | undefined;
    let lastTargetHeaders: Record<string, string | undefined> = {};

    const targetServer = http.createServer((req, res) => {
      targetHitCount += 1;
      lastTargetMethod = req.method;
      lastTargetHeaders = {
        'x-api-key': req.headers['x-api-key'] as string | undefined,
        authorization: req.headers.authorization,
        cookie: req.headers.cookie,
      };
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        targetBytesReceived += Buffer.concat(chunks).length;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      });
    });
    await new Promise<void>((resolve) => targetServer.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => targetServer.close(() => resolve())));
    const targetPort = (targetServer.address() as { port: number }).port;
    const targetOrigin = `http://127.0.0.1:${targetPort}`;

    const sourceServer = http.createServer((req, res) => {
      if (req.url === '/redirect-307') {
        res.writeHead(307, { Location: `${targetOrigin}/api/albums` });
        res.end();
        return;
      }
      if (req.url === '/redirect-308') {
        res.writeHead(308, { Location: `${targetOrigin}/api/albums` });
        res.end();
        return;
      }
      if (req.url === '/redirect-303') {
        res.writeHead(303, { Location: `${targetOrigin}/api/server/ping` });
        res.end();
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => sourceServer.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => sourceServer.close(() => resolve())));
    const sourcePort = (sourceServer.address() as { port: number }).port;
    const sourceOrigin = `http://127.0.0.1:${sourcePort}`;

    const allowlist = new ImmichServerOriginAllowlist(null, [sourceOrigin, targetOrigin]);
    const proxyBase = encodeImmichProxyBaseUrl(sourceOrigin, INTERNAL_IMMICH_COMPANION_ORIGIN);

    for (const pathSegment of ['/redirect-307', '/redirect-308']) {
      const res = await handleImmichProxyRequest(
        new Request(`${proxyBase}${pathSegment}`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: 'Bearer secret-token',
            cookie: 'session=secret',
            origin: INTERNAL_IMMICH_COMPANION_ORIGIN,
          },
          body: JSON.stringify({ albumName: 'Private Family Trip' }),
        }),
        {
          allowlist,
          getApiKeyForOrigin: (origin) => (origin === sourceOrigin ? 'secret-key-123' : null),
          rendererOrigin: INTERNAL_IMMICH_COMPANION_ORIGIN,
        },
      );
      expect(res.status).toBe(403);
      const body = (await res.json()) as { error: string };
      expect(body.error).toBe('Upstream cross-origin redirect with request body is forbidden.');
    }

    // Zero hits & zero bytes forwarded to target server across both 307 and 308
    expect(targetHitCount).toBe(0);
    expect(targetBytesReceived).toBe(0);

    // Cross-origin 303 converts POST -> bodyless GET and strips x-api-key, authorization, cookie
    const seeOtherRes = await handleImmichProxyRequest(
      new Request(`${proxyBase}/redirect-303`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer secret-token',
          cookie: 'session=secret',
          origin: INTERNAL_IMMICH_COMPANION_ORIGIN,
        },
        body: JSON.stringify({ albumName: 'Converted to GET' }),
      }),
      {
        allowlist,
        getApiKeyForOrigin: (origin) => (origin === sourceOrigin ? 'secret-key-123' : null),
        rendererOrigin: INTERNAL_IMMICH_COMPANION_ORIGIN,
      },
    );
    expect(seeOtherRes.status).toBe(200);
    expect(targetHitCount).toBe(1);
    expect(targetBytesReceived).toBe(0);
    expect(lastTargetMethod).toBe('GET');
    expect(lastTargetHeaders['x-api-key']).toBeUndefined();
    expect(lastTargetHeaders.authorization).toBeUndefined();
    expect(lastTargetHeaders.cookie).toBeUndefined();
  });
});
