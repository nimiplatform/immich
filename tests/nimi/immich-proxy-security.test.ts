import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  encodeImmichProxyBaseUrl,
  enforceImmichSafetyPolicy,
  handleImmichProxyRequest,
  ImmichConnectionStore,
  ImmichServerOriginAllowlist,
  INTERNAL_IMMICH_COMPANION_ORIGIN,
  parseCanonicalPathSegments,
  parseImmichProxyRequestUrl,
  validateImmichServerOrigin,
  type ImmichSecretCipher,
} from '../../src-electron/immich-proxy';

describe('Immich scoped main-process proxy security boundaries', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('rejects non-HTTP(S) schemes, cloud metadata endpoints, link-local hosts, embedded credentials, control chars, and path traversal', () => {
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

    expect(() => parseCanonicalPathSegments('/%2e%2e/api/assets')).toThrow();
    expect(() => parseCanonicalPathSegments('/api/../admin')).toThrow();
    expect(() => parseCanonicalPathSegments('/api/assets%2f123')).toThrow();
    expect(() => parseCanonicalPathSegments('/api%5cassets')).toThrow();
    expect(() => parseCanonicalPathSegments('/api//albums')).toThrow();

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
      getApiKeyForOrigin: () => 'secret-key',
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
        getApiKeyForOrigin: () => 'secret-key',
        rendererOrigin: INTERNAL_IMMICH_COMPANION_ORIGIN,
      },
    );
    expect(crossSiteRes.status).toBe(403);
  });

  it('blocks SSRF redirects to cloud metadata, unconfigured origins, or embedded-credential URLs with 403', async () => {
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
      if (req.url === '/redirect-embedded-creds') {
        res.writeHead(302, { Location: `http://user:pass@127.0.0.1:${sourcePort}/api/albums` });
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
    const activeKey = (origin: string) => (origin === sourceOrigin ? 'secret-immich-key' : null);

    const metaRes = await handleImmichProxyRequest(new Request(`${proxyBase}/redirect-metadata`), {
      allowlist,
      getApiKeyForOrigin: activeKey,
      rendererOrigin: INTERNAL_IMMICH_COMPANION_ORIGIN,
    });
    expect(metaRes.status).toBe(403);

    const unconfiguredRedirectRes = await handleImmichProxyRequest(
      new Request(`${proxyBase}/redirect-unconfigured`),
      {
        allowlist,
        getApiKeyForOrigin: activeKey,
        rendererOrigin: INTERNAL_IMMICH_COMPANION_ORIGIN,
      },
    );
    expect(unconfiguredRedirectRes.status).toBe(403);

    const embeddedCredsRes = await handleImmichProxyRequest(
      new Request(`${proxyBase}/redirect-embedded-creds`),
      {
        allowlist,
        getApiKeyForOrigin: activeKey,
        rendererOrigin: INTERNAL_IMMICH_COMPANION_ORIGIN,
      },
    );
    expect(embeddedCredsRes.status).toBe(400);
  });

  it('strips x-api-key, authorization, cookie, and credential query params on bodyless cross-origin redirects', async () => {
    let seenHeaders: Record<string, string | undefined> = {};
    let seenTargetUrl = '';
    let sourceSeenHeaders: Record<string, string | undefined> = {};

    const targetServer = http.createServer((req, res) => {
      seenTargetUrl = req.url ?? '';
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

    const sourceServer = http.createServer((req, res) => {
      sourceSeenHeaders = {
        'x-api-key': req.headers['x-api-key'] as string | undefined,
        authorization: req.headers.authorization,
        cookie: req.headers.cookie,
      };
      res.writeHead(302, {
        Location: `${targetOrigin}/api/server/ping?size=thumbnail&api_key=leaked-key&apikey=leaked-2&x-api-key=leaked-3&token=leaked-tok&access_token=leaked-at&key=leaked-share&echo=secret-immich-api-key&page=2`,
      });
      res.end();
    });
    await new Promise<void>((resolve) => sourceServer.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => sourceServer.close(() => resolve())));
    const sourcePort = (sourceServer.address() as { port: number }).port;
    const sourceOrigin = `http://127.0.0.1:${sourcePort}`;

    const allowlist = new ImmichServerOriginAllowlist(null, [sourceOrigin, targetOrigin]);
    const proxyBase = encodeImmichProxyBaseUrl(sourceOrigin, INTERNAL_IMMICH_COMPANION_ORIGIN);

    const res = await handleImmichProxyRequest(
      new Request(`${proxyBase}/api/redirect-get?size=thumbnail&token=initial-tok`, {
        method: 'GET',
        headers: {
          'x-api-key': 'client-forged-key',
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
    // Hop 0 only receives main-process x-api-key; client-supplied Authorization/Cookie are never forwarded
    expect(sourceSeenHeaders['x-api-key']).toBe('secret-immich-api-key');
    expect(sourceSeenHeaders.authorization).toBeUndefined();
    expect(sourceSeenHeaders.cookie).toBeUndefined();

    // Cross-origin hop strips ALL credential headers and ALL credential query parameters
    expect(seenHeaders['x-api-key']).toBeUndefined();
    expect(seenHeaders.authorization).toBeUndefined();
    expect(seenHeaders.cookie).toBeUndefined();

    const parsedTarget = new URL(seenTargetUrl, targetOrigin);
    expect(parsedTarget.searchParams.get('size')).toBe('thumbnail');
    expect(parsedTarget.searchParams.get('page')).toBe('2');
    for (const forbidden of ['api_key', 'apikey', 'x-api-key', 'token', 'access_token', 'key', 'echo']) {
      expect(parsedTarget.searchParams.has(forbidden)).toBe(false);
    }
    expect(seenTargetUrl).not.toContain('secret-immich-api-key');
  });

  it('fails closed (403, 0 bytes forwarded) on cross-origin 307 and 308 POST redirects carrying a request body, while stripping credentials on 303 POST->GET', async () => {
    let targetHitCount = 0;
    let targetBytesReceived = 0;
    let lastTargetMethod: string | undefined;
    let lastTargetUrl = '';
    let lastTargetHeaders: Record<string, string | undefined> = {};

    const targetServer = http.createServer((req, res) => {
      targetHitCount += 1;
      lastTargetMethod = req.method;
      lastTargetUrl = req.url ?? '';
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
        res.writeHead(303, { Location: `${targetOrigin}/api/server/ping?api_key=leak&ok=1` });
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

    // Cross-origin 303 converts POST -> bodyless GET and strips x-api-key, authorization, cookie, and credential query params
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
    expect(lastTargetUrl).toBe('/api/server/ping?ok=1');
  });

  it('enforces selected-server origin/subpath binding, fails closed when disconnected, and blocks unattended photo uploads/bulk deletes', async () => {
    let upstreamHits = 0;
    const server = http.createServer((_req, res) => {
      upstreamHits += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
    const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

    const allowlist = new ImmichServerOriginAllowlist(null, [origin]);
    const proxyBase = encodeImmichProxyBaseUrl(origin, INTERNAL_IMMICH_COMPANION_ORIGIN);

    // 1. Disconnected (getApiKeyForOrigin returns null or omitted) fails closed with 401 (0 hits)
    const noKeyRes = await handleImmichProxyRequest(
      new Request(`${proxyBase}/api/albums`, {
        headers: { 'x-api-key': 'attacker-forged-key', authorization: 'Bearer forged', cookie: 'a=b' },
      }),
      {
        allowlist,
        getApiKeyForOrigin: () => null,
        rendererOrigin: INTERNAL_IMMICH_COMPANION_ORIGIN,
      },
    );
    expect(noKeyRes.status).toBe(401);

    const omittedGetterRes = await handleImmichProxyRequest(new Request(`${proxyBase}/api/albums`), {
      allowlist,
      rendererOrigin: INTERNAL_IMMICH_COMPANION_ORIGIN,
    });
    expect(omittedGetterRes.status).toBe(401);

    // 2. Subpath binding: configured base /immich rejects /other/api/albums with 403 (0 hits)
    const subpathEscapeRes = await handleImmichProxyRequest(
      new Request(`${proxyBase}/other/api/albums`),
      {
        allowlist,
        getApiKeyForOrigin: (o) => (o === origin ? 'trusted-key' : null),
        getActiveServerBasePath: (o) => (o === origin ? '/immich' : null),
        rendererOrigin: INTERNAL_IMMICH_COMPANION_ORIGIN,
      },
    );
    expect(subpathEscapeRes.status).toBe(403);

    // 3. Unattended photo upload (POST/PUT /api/assets) and bulk delete (DELETE /api/assets) blocked with 403 (0 hits)
    const uploadPostRes = await handleImmichProxyRequest(
      new Request(`${proxyBase}/api/assets`, {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream', origin: INTERNAL_IMMICH_COMPANION_ORIGIN },
        body: 'fake-jpeg-bytes',
      }),
      {
        allowlist,
        getApiKeyForOrigin: (o) => (o === origin ? 'trusted-key' : null),
        rendererOrigin: INTERNAL_IMMICH_COMPANION_ORIGIN,
      },
    );
    expect(uploadPostRes.status).toBe(403);

    const encodedUploadRes = await handleImmichProxyRequest(
      new Request(`${proxyBase}/%61pi/%61ssets`, {
        method: 'POST',
        headers: { origin: INTERNAL_IMMICH_COMPANION_ORIGIN },
        body: 'encoded-upload-attempt',
      }),
      {
        allowlist,
        getApiKeyForOrigin: (o) => (o === origin ? 'trusted-key' : null),
        rendererOrigin: INTERNAL_IMMICH_COMPANION_ORIGIN,
      },
    );
    expect(encodedUploadRes.status).toBe(403);

    const deleteAssetsRes = await handleImmichProxyRequest(
      new Request(`${proxyBase}/api/assets`, {
        method: 'DELETE',
        headers: { origin: INTERNAL_IMMICH_COMPANION_ORIGIN },
      }),
      {
        allowlist,
        getApiKeyForOrigin: (o) => (o === origin ? 'trusted-key' : null),
        rendererOrigin: INTERNAL_IMMICH_COMPANION_ORIGIN,
      },
    );
    expect(deleteAssetsRes.status).toBe(403);
    expect(enforceImmichSafetyPolicy('PUT', '/immich/api/assets', '/immich')?.status).toBe(403);
    expect(upstreamHits).toBe(0);

    // 4. Valid request under configured subpath /immich succeeds
    const validSubpathRes = await handleImmichProxyRequest(
      new Request(`${proxyBase}/immich/api/albums`),
      {
        allowlist,
        getApiKeyForOrigin: (o) => (o === origin ? 'trusted-key' : null),
        getActiveServerBasePath: (o) => (o === origin ? '/immich' : null),
        rendererOrigin: INTERNAL_IMMICH_COMPANION_ORIGIN,
      },
    );
    expect(validSubpathRes.status).toBe(200);
    expect(upstreamHits).toBe(1);
  });

  it('fails closed to session-only memory when safeStorage is unavailable (zero plaintext disk write) and purges legacy plaintext credentials on load/migration', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'immich-safe-storage-test-'));
    cleanups.push(() => rm(tempDir, { force: true, recursive: true }));

    const companionDir = path.join(tempDir, 'immich-companion');
    const allowlistPath = path.join(companionDir, 'proxy-allowlist.json');
    const connectionPath = path.join(companionDir, 'connection.json');

    const unavailableCipher: ImmichSecretCipher = {
      isAvailable: () => false,
      encrypt: () => {
        throw new Error('safeStorage unavailable');
      },
      decrypt: () => {
        throw new Error('safeStorage unavailable');
      },
    };

    const availableCipher: ImmichSecretCipher = {
      isAvailable: () => true,
      encrypt: (plain) => `enc:${Buffer.from(plain, 'utf8').toString('base64')}`,
      decrypt: (cipherText) => {
        if (!cipherText.startsWith('enc:')) throw new Error('corrupt');
        return Buffer.from(cipherText.slice(4), 'base64').toString('utf8');
      },
    };

    // 1. Pre-seed legacy plaintext connection.json, then save() while safeStorage is unavailable
    await mkdir(companionDir, { recursive: true });
    await writeFile(
      connectionPath,
      JSON.stringify({
        serverUrl: 'http://127.0.0.1:2283',
        apiKey: 'stale-legacy-plaintext-key-must-be-purged',
      }),
      'utf8',
    );

    const allowlist = new ImmichServerOriginAllowlist(allowlistPath);
    const store = new ImmichConnectionStore(connectionPath, allowlist, unavailableCipher);
    const saved = await store.save({
      serverUrl: 'http://127.0.0.1:2283',
      apiKey: 'session-only-secret-api-key-999',
      serverVersion: 'v1.132.3',
      userName: 'Alice',
    });

    // Credential stays strictly in session-only process memory
    expect(saved.sessionOnly).toBe(true);
    expect(store.getPublicProfile()?.sessionOnly).toBe(true);
    expect(store.getApiKeyForOrigin('http://127.0.0.1:2283')).toBe(
      'session-only-secret-api-key-999',
    );

    // Disk file MUST NOT contain the new key, old legacy key, or any apiKey/apiKeyEncrypted field
    const diskAfterSave = await readFile(connectionPath, 'utf8');
    expect(diskAfterSave).not.toContain('session-only-secret-api-key-999');
    expect(diskAfterSave).not.toContain('stale-legacy-plaintext-key-must-be-purged');
    const parsedAfterSave = JSON.parse(diskAfterSave) as Record<string, unknown>;
    expect('apiKey' in parsedAfterSave).toBe(false);
    expect('apiKeyEncrypted' in parsedAfterSave).toBe(false);
    expect(parsedAfterSave.serverUrl).toBe('http://127.0.0.1:2283');

    // Reloading on next launch requires reconnect, clears allowlist, and reports session-only-reconnect
    const nextAllowlist = new ImmichServerOriginAllowlist(allowlistPath);
    await nextAllowlist.load();
    expect(nextAllowlist.isAllowed('http://127.0.0.1:2283')).toBe(true);
    const nextStore = new ImmichConnectionStore(connectionPath, nextAllowlist, unavailableCipher);
    expect(await nextStore.load()).toBeNull();
    expect(nextStore.get()).toBeNull();
    expect(nextAllowlist.isAllowed('http://127.0.0.1:2283')).toBe(false);
    expect(nextStore.getReconnectHint()).toEqual({
      serverUrl: 'http://127.0.0.1:2283',
      reason: 'session-only-reconnect',
    });

    // 2. Legacy plaintext apiKey on disk is REFUSED & PURGED on load() even when safeStorage is available
    await writeFile(
      connectionPath,
      JSON.stringify({
        serverUrl: 'http://127.0.0.1:2283',
        apiKey: 'legacy-plaintext-on-disk-secret',
        userName: 'Alice',
      }),
      'utf8',
    );
    await writeFile(
      allowlistPath,
      JSON.stringify({ origins: ['http://127.0.0.1:2283'] }),
      'utf8',
    );

    const legacyAllowlist = new ImmichServerOriginAllowlist(allowlistPath);
    await legacyAllowlist.load();
    const legacyStore = new ImmichConnectionStore(connectionPath, legacyAllowlist, availableCipher);
    expect(await legacyStore.load()).toBeNull();
    expect(legacyStore.get()).toBeNull();
    expect(legacyAllowlist.isAllowed('http://127.0.0.1:2283')).toBe(false);
    expect(legacyStore.getReconnectHint()).toEqual({
      serverUrl: 'http://127.0.0.1:2283',
      reason: 'legacy-plaintext-purged',
    });

    const purgedDisk = await readFile(connectionPath, 'utf8');
    expect(purgedDisk).not.toContain('legacy-plaintext-on-disk-secret');
    expect('apiKey' in (JSON.parse(purgedDisk) as Record<string, unknown>)).toBe(false);
    const persistedAllowlist = JSON.parse(await readFile(allowlistPath, 'utf8')) as {
      origins: string[];
    };
    expect(persistedAllowlist.origins).toEqual([]);

    // 3. Encrypted credential when OS encryption is temporarily locked preserves encrypted blob, refuses load, clears allowlist
    const encStore = new ImmichConnectionStore(connectionPath, legacyAllowlist, availableCipher);
    await encStore.save({
      serverUrl: 'http://127.0.0.1:2283',
      apiKey: 'encrypted-secret-value',
    });
    const encryptedDiskBefore = await readFile(connectionPath, 'utf8');
    expect(encryptedDiskBefore).not.toContain('encrypted-secret-value');
    expect(encryptedDiskBefore).toContain('apiKeyEncrypted');

    const lockedAllowlist = new ImmichServerOriginAllowlist(allowlistPath);
    await lockedAllowlist.load();
    const lockedStore = new ImmichConnectionStore(
      connectionPath,
      lockedAllowlist,
      unavailableCipher,
    );
    expect(await lockedStore.load()).toBeNull();
    expect(lockedAllowlist.isAllowed('http://127.0.0.1:2283')).toBe(false);
    expect(lockedStore.getReconnectHint()).toEqual({
      serverUrl: 'http://127.0.0.1:2283',
      reason: 'encryption-unavailable',
    });
    expect(await readFile(connectionPath, 'utf8')).toBe(encryptedDiskBefore);

    // 4. Corrupted connection.json containing legacy apiKey is deleted and stale allowlist is cleared
    await writeFile(
      allowlistPath,
      JSON.stringify({ origins: ['http://127.0.0.1:2283'] }),
      'utf8',
    );
    await writeFile(connectionPath, '{ "apiKey": "corrupt-legacy-secret", broken', 'utf8');

    const corruptAllowlist = new ImmichServerOriginAllowlist(allowlistPath);
    await corruptAllowlist.load();
    const corruptStore = new ImmichConnectionStore(connectionPath, corruptAllowlist, availableCipher);
    expect(await corruptStore.load()).toBeNull();
    expect(corruptAllowlist.isAllowed('http://127.0.0.1:2283')).toBe(false);
    await expect(access(connectionPath)).rejects.toThrow();
  });

  it('clears previous origin allowlist and tokens immediately on server switch and disconnect', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'immich-switch-cleanup-'));
    cleanups.push(() => rm(tempDir, { force: true, recursive: true }));

    let serverAHits = 0;
    let serverASeenKey: string | undefined;
    const serverA = http.createServer((req, res) => {
      serverAHits += 1;
      serverASeenKey = req.headers['x-api-key'] as string | undefined;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ server: 'A' }));
    });
    await new Promise<void>((resolve) => serverA.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => serverA.close(() => resolve())));
    const originA = `http://127.0.0.1:${(serverA.address() as { port: number }).port}`;

    let serverBHits = 0;
    let serverBSeenKey: string | undefined;
    const serverB = http.createServer((req, res) => {
      serverBHits += 1;
      serverBSeenKey = req.headers['x-api-key'] as string | undefined;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ server: 'B' }));
    });
    await new Promise<void>((resolve) => serverB.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => serverB.close(() => resolve())));
    const originB = `http://127.0.0.1:${(serverB.address() as { port: number }).port}`;

    const mockCipher: ImmichSecretCipher = {
      isAvailable: () => true,
      encrypt: (p) => `enc:${Buffer.from(p, 'utf8').toString('base64')}`,
      decrypt: (c) => Buffer.from(c.replace(/^enc:/u, ''), 'base64').toString('utf8'),
    };

    const allowlistPath = path.join(tempDir, 'immich-companion', 'proxy-allowlist.json');
    const connectionPath = path.join(tempDir, 'immich-companion', 'connection.json');
    const allowlist = new ImmichServerOriginAllowlist(allowlistPath);
    const store = new ImmichConnectionStore(connectionPath, allowlist, mockCipher);

    const callProxy = (targetOrigin: string) =>
      handleImmichProxyRequest(
        new Request(
          `${encodeImmichProxyBaseUrl(targetOrigin, INTERNAL_IMMICH_COMPANION_ORIGIN)}/api/albums`,
        ),
        {
          allowlist,
          getApiKeyForOrigin: (o) => store.getApiKeyForOrigin(o),
          getActiveServerBasePath: (o) => store.getBasePathnameForOrigin(o),
          rendererOrigin: INTERNAL_IMMICH_COMPANION_ORIGIN,
        },
      );

    // 1. Connect to Server A
    await store.save({ serverUrl: originA, apiKey: 'key-for-server-A' });
    const resA = await callProxy(originA);
    expect(resA.status).toBe(200);
    expect(serverAHits).toBe(1);
    expect(serverASeenKey).toBe('key-for-server-A');
    expect((await callProxy(originB)).status).toBe(403);
    expect(serverBHits).toBe(0);

    // 2. Switch to Server B -> Server A origin & token are immediately revoked
    await store.save({ serverUrl: originB, apiKey: 'key-for-server-B' });
    expect(allowlist.isAllowed(originA)).toBe(false);
    expect(allowlist.isAllowed(originB)).toBe(true);
    expect(store.getApiKeyForOrigin(originA)).toBeNull();
    expect(store.getApiKeyForOrigin(originB)).toBe('key-for-server-B');

    const resAAfterSwitch = await callProxy(originA);
    expect(resAAfterSwitch.status).toBe(403);
    expect(serverAHits).toBe(1); // zero new hits to Server A

    const resB = await callProxy(originB);
    expect(resB.status).toBe(200);
    expect(serverBHits).toBe(1);
    expect(serverBSeenKey).toBe('key-for-server-B');

    const diskAfterSwitch = await readFile(connectionPath, 'utf8');
    expect(diskAfterSwitch).not.toContain('key-for-server-A');
    expect(diskAfterSwitch).not.toContain('key-for-server-B');
    const allowlistDiskAfterSwitch = JSON.parse(await readFile(allowlistPath, 'utf8')) as {
      origins: string[];
    };
    expect(allowlistDiskAfterSwitch.origins).toEqual([originB]);

    // 3. Disconnect -> clears allowlist, in-memory profile, and deletes connection.json
    await store.clear();
    expect(store.get()).toBeNull();
    expect(store.getApiKeyForOrigin(originB)).toBeNull();
    expect(allowlist.list()).toEqual([]);
    await expect(access(connectionPath)).rejects.toThrow();

    const resBAfterDisconnect = await callProxy(originB);
    expect(resBAfterDisconnect.status).toBe(403);
    expect(serverBHits).toBe(1); // zero new hits to Server B
  });
});
