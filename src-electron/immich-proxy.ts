import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const IMMICH_PROXY_PREFIX = '/_immich_proxy';
export const INTERNAL_IMMICH_COMPANION_ORIGIN = 'https://immich.invalid';

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

async function atomicWritePrivateFile(filePath: string, content: string): Promise<void> {
  const dir = path.dirname(filePath);
  await mkdir(dir, { mode: 0o700, recursive: true });
  const tempPath = `${filePath}.tmp-${process.pid}-${Date.now()}-${randomBytes(6).toString('hex')}`;
  try {
    await writeFile(tempPath, content, { encoding: 'utf8', mode: 0o600 });
    await rename(tempPath, filePath);
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

const BLOCKED_METADATA_HOSTS = new Set([
  '0.0.0.0',
  '100.100.100.200',
  '169.254.169.254',
  '169.254.170.2',
  '::',
  '[::]',
  '[::ffff:169.254.169.254]',
  '[::ffff:a9fe:a9fe]',
  '[::ffff:a9fe:aa02]',
  '[fd00:ec2::254]',
  'fd00:ec2::254',
  'immich.invalid',
  'instance-data',
  'metadata',
  'metadata.google.internal',
]);

const ALLOWED_METHODS = new Set(['DELETE', 'GET', 'HEAD', 'PATCH', 'POST', 'PUT']);
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECT_HOPS = 3;

export const CREDENTIAL_REQUEST_HEADERS = [
  'x-api-key',
  'authorization',
  'cookie',
] as const;

const FORWARDED_REQUEST_HEADERS = [
  'accept',
  'accept-language',
  'cache-control',
  'content-type',
  'if-modified-since',
  'if-none-match',
  'if-range',
  'range',
] as const;

const CREDENTIAL_QUERY_KEYS = new Set([
  'access_token',
  'api_key',
  'apikey',
  'auth',
  'authorization',
  'cookie',
  'jwt',
  'key',
  'p',
  'password',
  's',
  'secret',
  'session',
  'session_id',
  't',
  'token',
  'x-api-key',
  'x_api_key',
]);

const STRIPPED_RESPONSE_HEADERS = new Set([
  'clear-site-data',
  'connection',
  'content-security-policy',
  'content-security-policy-report-only',
  'keep-alive',
  'location',
  'proxy-authenticate',
  'proxy-authorization',
  'set-cookie',
  'set-cookie2',
  'strict-transport-security',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'x-frame-options',
]);

export type ImmichReconnectReason =
  | 'legacy-plaintext-purged'
  | 'encryption-unavailable'
  | 'session-only-reconnect';

export interface ImmichReconnectHint {
  readonly serverUrl: string;
  readonly reason: ImmichReconnectReason;
}

export interface ImmichSecretCipher {
  readonly isAvailable: () => boolean;
  readonly encrypt: (plaintext: string) => string;
  readonly decrypt: (ciphertext: string) => string;
}

export interface ImmichConnectionProfile {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly apiKey: string;
  readonly serverVersion: string | null;
  readonly userId: string | null;
  readonly userName: string | null;
  readonly userEmail: string | null;
  readonly connectedAt: string;
  readonly sessionOnly: boolean;
}

export interface ImmichPublicConnectionProfile {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly serverVersion: string | null;
  readonly userId: string | null;
  readonly userName: string | null;
  readonly userEmail: string | null;
  readonly connectedAt: string;
  readonly sessionOnly: boolean;
}

export interface VerifiedImmichConnection {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly serverVersion: string | null;
  readonly userId: string | null;
  readonly userName: string | null;
  readonly userEmail: string | null;
}

export interface ImmichProxyHandlerOptions {
  readonly allowlist: ImmichServerOriginAllowlist;
  readonly fetchImpl?: typeof fetch;
  readonly getApiKeyForOrigin?: (origin: string) => string | null | undefined;
  readonly getActiveServerBasePath?: (origin: string) => string | null;
  readonly rendererOrigin: string;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}

export interface ParsedImmichProxyTarget {
  readonly targetOrigin: string;
  readonly targetUrl: URL;
  readonly canonicalPathSegments: readonly string[];
  readonly canonicalPathname: string;
}

export class ImmichProxyValidationError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'ImmichProxyValidationError';
    this.statusCode = statusCode;
  }
}

export function validateImmichApiKey(rawApiKey: string): string {
  if (typeof rawApiKey !== 'string') {
    throw new ImmichProxyValidationError('Immich API key must be a string.');
  }
  const trimmed = rawApiKey.trim();
  if (!trimmed || trimmed.length > 1024 || hasControlChars(trimmed)) {
    throw new ImmichProxyValidationError('Immich API key is empty or contains invalid characters.');
  }
  return trimmed;
}

export function validateImmichServerOrigin(rawUrl: string): string {
  if (typeof rawUrl !== 'string') {
    throw new ImmichProxyValidationError('Immich server URL must be a string.');
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048 || hasControlChars(trimmed)) {
    throw new ImmichProxyValidationError(
      'Immich server URL is empty or contains invalid characters.',
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ImmichProxyValidationError(
      'Immich server URL must be a valid absolute HTTP(S) URL.',
    );
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ImmichProxyValidationError(
      'Only http:// and https:// Immich server URLs are allowed.',
    );
  }

  if (parsed.username || parsed.password) {
    throw new ImmichProxyValidationError('Immich server URL must not embed credentials.');
  }

  if (isBlockedHostname(parsed.hostname)) {
    throw new ImmichProxyValidationError(
      `Immich server host "${parsed.hostname}" is blocked by security policy.`,
      403,
    );
  }

  if (isImmichProxyPathname(parsed.pathname)) {
    throw new ImmichProxyValidationError(
      'Immich server URL cannot target the local proxy path.',
    );
  }

  return parsed.origin;
}

export function parseCanonicalPathSegments(rawPathname: string): readonly string[] {
  if (typeof rawPathname !== 'string' || hasControlChars(rawPathname)) {
    throw new ImmichProxyValidationError('Proxy target path contains control characters.', 400);
  }
  if (rawPathname.includes('\\')) {
    throw new ImmichProxyValidationError('Proxy target path contains forbidden characters.', 400);
  }

  const trimmedStart = rawPathname.startsWith('/') ? rawPathname.slice(1) : rawPathname;
  if (trimmedStart === '') {
    return [];
  }

  const rawSegments = trimmedStart.split('/');
  const canonical: string[] = [];

  for (let i = 0; i < rawSegments.length; i += 1) {
    const rawSegment = rawSegments[i] ?? '';
    if (rawSegment === '') {
      if (i === rawSegments.length - 1) {
        continue;
      }
      throw new ImmichProxyValidationError('Proxy target path contains empty segments.', 400);
    }

    if (/%2f|%5c/iu.test(rawSegment)) {
      throw new ImmichProxyValidationError(
        'Proxy target path segment contains encoded path separators.',
        400,
      );
    }

    let decoded: string;
    try {
      decoded = decodeURIComponent(rawSegment);
    } catch {
      throw new ImmichProxyValidationError(
        'Proxy target path segment has invalid percent-encoding.',
        400,
      );
    }

    if (decoded.includes('\0') || hasControlChars(decoded)) {
      throw new ImmichProxyValidationError(
        'Proxy target path segment contains control characters.',
        400,
      );
    }

    if (decoded.includes('/') || decoded.includes('\\')) {
      throw new ImmichProxyValidationError(
        'Proxy target path segment contains forbidden path separators.',
        400,
      );
    }

    if (decoded === '.' || decoded === '..') {
      throw new ImmichProxyValidationError(
        'Proxy target path must not contain dot traversal segments.',
        400,
      );
    }

    canonical.push(decoded);
  }

  return canonical;
}

function buildCanonicalPathname(segments: readonly string[]): string {
  if (segments.length === 0) {
    return '/';
  }
  return `/${segments.map((segment) => encodeURIComponent(segment)).join('/')}`;
}

export function normalizeImmichServerUrl(rawUrl: string): string {
  const origin = validateImmichServerOrigin(rawUrl);
  const parsed = new URL(rawUrl.trim());
  if (parsed.search || parsed.hash) {
    throw new ImmichProxyValidationError(
      'Immich server URL must not contain query parameters or hash fragments.',
    );
  }
  const canonicalSegments = parseCanonicalPathSegments(parsed.pathname);
  const trimmedSegments =
    canonicalSegments.length > 0 &&
    canonicalSegments[canonicalSegments.length - 1]?.toLowerCase() === 'api'
      ? canonicalSegments.slice(0, -1)
      : canonicalSegments;
  const subpath = trimmedSegments.length > 0 ? buildCanonicalPathname(trimmedSegments) : '';
  return `${origin}${subpath}`;
}

export function toPublicConnectionProfile(
  profile: ImmichConnectionProfile,
): ImmichPublicConnectionProfile {
  return {
    serverUrl: profile.serverUrl,
    serverOrigin: profile.serverOrigin,
    serverVersion: profile.serverVersion,
    userId: profile.userId,
    userName: profile.userName,
    userEmail: profile.userEmail,
    connectedAt: profile.connectedAt,
    sessionOnly: profile.sessionOnly,
  };
}

export class ImmichServerOriginAllowlist {
  private readonly origins = new Set<string>();
  private readonly storageFilePath: null | string;

  constructor(storageFilePath: null | string = null, initialUrls: readonly string[] = []) {
    this.storageFilePath = storageFilePath;
    for (const rawUrl of initialUrls) {
      try {
        this.origins.add(validateImmichServerOrigin(rawUrl));
      } catch {
        // Ignore invalid initial entries.
      }
    }
  }

  async allowOrigin(rawUrl: string): Promise<string> {
    const canonical = validateImmichServerOrigin(rawUrl);
    if (!this.origins.has(canonical)) {
      this.origins.add(canonical);
      await this.persist();
    }
    return canonical;
  }

  isAllowed(origin: string): boolean {
    try {
      const canonical = validateImmichServerOrigin(origin);
      return this.origins.has(canonical);
    } catch {
      return false;
    }
  }

  list(): readonly string[] {
    return [...this.origins].sort();
  }

  async load(): Promise<void> {
    if (!this.storageFilePath) {
      return;
    }
    try {
      const raw = await readFile(this.storageFilePath, 'utf8');
      const parsed = JSON.parse(raw) as { origins?: unknown };
      if (!Array.isArray(parsed?.origins)) {
        return;
      }
      this.origins.clear();
      for (const item of parsed.origins) {
        if (typeof item !== 'string') {
          continue;
        }
        try {
          this.origins.add(validateImmichServerOrigin(item));
        } catch {
          // Skip invalid or retired origins.
        }
      }
    } catch {
      // Allowlist file does not exist yet on fresh install.
    }
  }

  async syncOrigins(rawUrls: readonly string[]): Promise<readonly string[]> {
    const next = new Set<string>();
    for (const item of rawUrls) {
      if (typeof item !== 'string' || !item.trim()) {
        continue;
      }
      next.add(validateImmichServerOrigin(item));
    }
    this.origins.clear();
    for (const origin of next) {
      this.origins.add(origin);
    }
    await this.persist();
    return this.list();
  }

  async clear(): Promise<void> {
    this.origins.clear();
    await this.persist();
  }

  private async persist(): Promise<void> {
    if (!this.storageFilePath) {
      return;
    }
    await atomicWritePrivateFile(
      this.storageFilePath,
      `${JSON.stringify({ origins: this.list() }, null, 2)}\n`,
    );
  }
}

interface StoredConnectionFilePayload {
  readonly serverUrl?: unknown;
  readonly apiKey?: unknown;
  readonly apiKeyEncrypted?: unknown;
  readonly serverVersion?: unknown;
  readonly userId?: unknown;
  readonly userName?: unknown;
  readonly userEmail?: unknown;
  readonly connectedAt?: unknown;
}

export class ImmichConnectionStore {
  private profile: ImmichConnectionProfile | null = null;
  private reconnectHint: ImmichReconnectHint | null = null;

  constructor(
    private readonly storageFilePath: string | null,
    private readonly allowlist: ImmichServerOriginAllowlist,
    private readonly cipher?: ImmichSecretCipher,
  ) {}

  get(): ImmichConnectionProfile | null {
    return this.profile;
  }

  getPublicProfile(): ImmichPublicConnectionProfile | null {
    return this.profile ? toPublicConnectionProfile(this.profile) : null;
  }

  getReconnectHint(): ImmichReconnectHint | null {
    return this.reconnectHint;
  }

  getApiKeyForOrigin(origin: string): string | null {
    if (!this.profile) {
      return null;
    }
    try {
      const canonical = validateImmichServerOrigin(origin);
      return canonical === this.profile.serverOrigin ? this.profile.apiKey : null;
    } catch {
      return null;
    }
  }

  getBasePathnameForOrigin(origin: string): string | null {
    if (!this.profile) {
      return null;
    }
    try {
      const canonical = validateImmichServerOrigin(origin);
      if (canonical !== this.profile.serverOrigin) {
        return null;
      }
      return new URL(this.profile.serverUrl).pathname;
    } catch {
      return null;
    }
  }

  private async writeDiskPayload(payload: Record<string, unknown>): Promise<void> {
    if (!this.storageFilePath) {
      return;
    }
    await atomicWritePrivateFile(
      this.storageFilePath,
      `${JSON.stringify(payload, null, 2)}\n`,
    );
  }

  async load(): Promise<ImmichConnectionProfile | null> {
    if (!this.storageFilePath) {
      await this.allowlist.syncOrigins(this.profile ? [this.profile.serverOrigin] : []);
      return this.profile;
    }

    let raw: string;
    try {
      raw = await readFile(this.storageFilePath, 'utf8');
    } catch {
      this.profile = null;
      this.reconnectHint = null;
      await this.allowlist.syncOrigins([]);
      return null;
    }

    try {
      const parsed = JSON.parse(raw) as StoredConnectionFilePayload;
      const serverUrl = normalizeImmichServerUrl(
        typeof parsed?.serverUrl === 'string' ? parsed.serverUrl : '',
      );
      const serverOrigin = new URL(serverUrl).origin;

      const hasLegacyPlaintext =
        typeof parsed?.apiKey === 'string' && parsed.apiKey.trim().length > 0;
      const hasLegacyKeyField = 'apiKey' in parsed;
      const hasEncryptedField =
        typeof parsed?.apiKeyEncrypted === 'string' && parsed.apiKeyEncrypted.trim().length > 0;

      const serverVersion =
        typeof parsed.serverVersion === 'string' && parsed.serverVersion.trim()
          ? parsed.serverVersion.trim()
          : null;
      const userId =
        typeof parsed.userId === 'string' && parsed.userId.trim() ? parsed.userId.trim() : null;
      const userName =
        typeof parsed.userName === 'string' && parsed.userName.trim()
          ? parsed.userName.trim()
          : null;
      const userEmail =
        typeof parsed.userEmail === 'string' && parsed.userEmail.trim()
          ? parsed.userEmail.trim()
          : null;
      const connectedAt =
        typeof parsed.connectedAt === 'string' && parsed.connectedAt.trim()
          ? parsed.connectedAt.trim()
          : new Date().toISOString();

      let apiKey: string | null = null;
      if (hasEncryptedField && this.cipher?.isAvailable()) {
        try {
          apiKey = validateImmichApiKey(
            this.cipher.decrypt((parsed.apiKeyEncrypted as string).trim()),
          );
        } catch {
          apiKey = null;
        }
      }

      if (apiKey) {
        if (hasLegacyPlaintext || hasLegacyKeyField) {
          await this.writeDiskPayload({
            serverUrl,
            apiKeyEncrypted: (parsed.apiKeyEncrypted as string).trim(),
            serverVersion,
            userId,
            userName,
            userEmail,
            connectedAt,
          });
        }
        this.profile = {
          serverUrl,
          serverOrigin,
          apiKey,
          serverVersion,
          userId,
          userName,
          userEmail,
          connectedAt,
          sessionOnly: false,
        };
        this.reconnectHint = null;
        await this.allowlist.syncOrigins([serverOrigin]);
        return this.profile;
      }

      // Never accept plaintext apiKey from disk; purge any legacy plaintext credential and require reconnect.
      this.profile = null;
      if (hasLegacyPlaintext || hasLegacyKeyField) {
        await this.writeDiskPayload({
          serverUrl,
          serverVersion,
          userId,
          userName,
          userEmail,
          connectedAt,
        });
        this.reconnectHint = {
          serverUrl,
          reason: 'legacy-plaintext-purged',
        };
      } else if (hasEncryptedField) {
        this.reconnectHint = {
          serverUrl,
          reason: 'encryption-unavailable',
        };
      } else {
        this.reconnectHint = {
          serverUrl,
          reason: 'session-only-reconnect',
        };
      }

      await this.allowlist.syncOrigins([]);
      return null;
    } catch {
      if (raw.includes('apiKey')) {
        await rm(this.storageFilePath, { force: true }).catch(() => undefined);
      }
      this.profile = null;
      this.reconnectHint = null;
      await this.allowlist.syncOrigins([]);
      return null;
    }
  }

  async save(input: {
    readonly serverUrl: string;
    readonly apiKey: string;
    readonly serverVersion?: string | null;
    readonly userId?: string | null;
    readonly userName?: string | null;
    readonly userEmail?: string | null;
    readonly connectedAt?: string;
  }): Promise<ImmichConnectionProfile> {
    const serverUrl = normalizeImmichServerUrl(input.serverUrl);
    const serverOrigin = new URL(serverUrl).origin;
    const apiKey = validateImmichApiKey(input.apiKey);

    let encryptedApiKey: string | null = null;
    if (this.cipher?.isAvailable()) {
      try {
        const candidate = this.cipher.encrypt(apiKey);
        if (typeof candidate === 'string' && candidate.trim()) {
          encryptedApiKey = candidate.trim();
        }
      } catch {
        encryptedApiKey = null;
      }
    }
    const sessionOnly = encryptedApiKey === null;

    const next: ImmichConnectionProfile = {
      serverUrl,
      serverOrigin,
      apiKey,
      serverVersion:
        typeof input.serverVersion === 'string' && input.serverVersion.trim()
          ? input.serverVersion.trim()
          : null,
      userId:
        typeof input.userId === 'string' && input.userId.trim() ? input.userId.trim() : null,
      userName:
        typeof input.userName === 'string' && input.userName.trim()
          ? input.userName.trim()
          : null,
      userEmail:
        typeof input.userEmail === 'string' && input.userEmail.trim()
          ? input.userEmail.trim()
          : null,
      connectedAt: input.connectedAt ?? new Date().toISOString(),
      sessionOnly,
    };

    this.profile = next;
    this.reconnectHint = null;
    await this.allowlist.syncOrigins([serverOrigin]);

    if (this.storageFilePath) {
      // Never write apiKey in plaintext to disk. When OS encryption is unavailable,
      // persist only non-sensitive server metadata (overwriting any stale legacy plaintext key)
      // and keep the API key strictly in session-only process memory.
      await this.writeDiskPayload({
        serverUrl: next.serverUrl,
        ...(encryptedApiKey ? { apiKeyEncrypted: encryptedApiKey } : {}),
        serverVersion: next.serverVersion,
        userId: next.userId,
        userName: next.userName,
        userEmail: next.userEmail,
        connectedAt: next.connectedAt,
      });
    }

    return next;
  }

  async clear(): Promise<void> {
    this.profile = null;
    this.reconnectHint = null;
    await this.allowlist.clear();
    if (this.storageFilePath) {
      await rm(this.storageFilePath, { force: true });
    }
  }
}

export function encodeImmichProxyBaseUrl(rawServerUrl: string, proxyOrigin: string): string {
  const trimmed = rawServerUrl.trim();
  const normalizedProxyOrigin = new URL(proxyOrigin).origin;
  const existingPrefix = `${normalizedProxyOrigin}${IMMICH_PROXY_PREFIX}/`;
  if (trimmed.startsWith(existingPrefix)) {
    return trimmed.replace(/\/+$/u, '');
  }

  const normalizedServerUrl = normalizeImmichServerUrl(trimmed);
  const parsed = new URL(normalizedServerUrl);
  const scheme = parsed.protocol === 'https:' ? 'https' : 'http';
  const hostSegment = parsed.hostname.includes(':')
    ? encodeURIComponent(parsed.host)
    : parsed.host;
  const cleanSubpath = parsed.pathname.replace(/\/+$/u, '');
  const subpath = cleanSubpath === '/' ? '' : cleanSubpath;

  return `${normalizedProxyOrigin}${IMMICH_PROXY_PREFIX}/${scheme}/${hostSegment}${subpath}`;
}

export function isImmichProxyPathname(pathname: string): boolean {
  return pathname === IMMICH_PROXY_PREFIX || pathname.startsWith(`${IMMICH_PROXY_PREFIX}/`);
}

export function parseImmichProxyRequestUrl(requestUrl: URL): ParsedImmichProxyTarget {
  const rawHref = requestUrl.href;
  if (hasControlChars(rawHref)) {
    throw new ImmichProxyValidationError('Proxy request URL contains control characters.');
  }

  const prefixWithSlash = `${IMMICH_PROXY_PREFIX}/`;
  if (!requestUrl.pathname.startsWith(prefixWithSlash)) {
    throw new ImmichProxyValidationError('Invalid Immich proxy path prefix.');
  }

  const remainder = requestUrl.pathname.slice(prefixWithSlash.length);
  const segments = remainder.split('/');
  const schemeSegment = segments[0] ?? '';
  const rawHostSegment = segments[1] ?? '';

  if (schemeSegment !== 'http' && schemeSegment !== 'https') {
    throw new ImmichProxyValidationError('Proxy scheme segment must be http or https.');
  }
  if (!rawHostSegment) {
    throw new ImmichProxyValidationError('Proxy target host segment is missing.');
  }

  let decodedHost: string;
  try {
    decodedHost = decodeURIComponent(rawHostSegment);
  } catch {
    throw new ImmichProxyValidationError(
      'Proxy target host segment has invalid percent-encoding.',
    );
  }

  if (!decodedHost || hasControlChars(decodedHost) || /[\\/?#@\s]/u.test(decodedHost)) {
    throw new ImmichProxyValidationError(
      'Proxy target host segment contains forbidden characters.',
    );
  }

  let candidateBase: URL;
  try {
    candidateBase = new URL(`${schemeSegment}://${decodedHost}`);
  } catch {
    throw new ImmichProxyValidationError('Proxy target host is not a valid origin.');
  }

  if (
    candidateBase.host.toLowerCase() !== decodedHost.toLowerCase() ||
    candidateBase.pathname !== '/'
  ) {
    throw new ImmichProxyValidationError(
      'Proxy target host failed canonical host verification.',
    );
  }

  const targetOrigin = validateImmichServerOrigin(candidateBase.origin);
  const restSegments = segments.slice(2);
  const rawRestPath = restSegments.length > 0 ? `/${restSegments.join('/')}` : '/';
  const canonicalPathSegments = parseCanonicalPathSegments(rawRestPath);
  const canonicalPathname = buildCanonicalPathname(canonicalPathSegments);

  const targetUrl = new URL(targetOrigin);
  targetUrl.pathname = canonicalPathname;
  targetUrl.search = requestUrl.search;

  if (targetUrl.origin !== targetOrigin) {
    throw new ImmichProxyValidationError('Resolved target URL escaped target origin.');
  }

  return { targetOrigin, targetUrl, canonicalPathSegments, canonicalPathname };
}

/**
 * Enforces configured server subpath binding and blocks unattended photo uploads
 * or bulk asset deletions directly inside the main-process proxy.
 */
export function enforceImmichSafetyPolicy(
  method: string,
  pathname: string,
  configuredBasePathname = '/',
): Response | null {
  const normalizedMethod = method.toUpperCase();

  let segments: readonly string[];
  let baseSegments: readonly string[];
  try {
    segments = parseCanonicalPathSegments(pathname);
    baseSegments = parseCanonicalPathSegments(configuredBasePathname);
  } catch (error) {
    const status = error instanceof ImmichProxyValidationError ? error.statusCode : 400;
    const message = error instanceof Error ? error.message : 'Invalid Immich target path.';
    return Response.json({ error: message }, { status });
  }

  if (baseSegments.length > 0) {
    const matchesBasePath =
      segments.length >= baseSegments.length &&
      baseSegments.every((seg, idx) => segments[idx] === seg);
    if (!matchesBasePath) {
      return Response.json(
        {
          error:
            'Immich companion only permits requests under your configured Immich server path.',
        },
        { status: 403 },
      );
    }
  }

  const relativeSegments = segments.slice(baseSegments.length);
  const seg0Lower = relativeSegments[0]?.toLowerCase() ?? '';
  const seg1Lower = relativeSegments[1]?.toLowerCase() ?? '';

  if (
    (normalizedMethod === 'POST' || normalizedMethod === 'PUT') &&
    relativeSegments.length === 2 &&
    seg0Lower === 'api' &&
    seg1Lower === 'assets'
  ) {
    return Response.json(
      {
        error:
          'Photo upload (/api/assets) is disabled in Immich Companion. Upload photos via your Immich web dashboard or mobile client.',
      },
      { status: 403 },
    );
  }

  if (
    normalizedMethod === 'DELETE' &&
    relativeSegments.length === 2 &&
    seg0Lower === 'api' &&
    seg1Lower === 'assets'
  ) {
    return Response.json(
      {
        error:
          'Bulk asset deletion (/api/assets) is disabled in Immich Companion. Manage deletions in your Immich web dashboard.',
      },
      { status: 403 },
    );
  }

  return null;
}

function stripCrossOriginQueryCredentials(
  sourceUrl: URL,
  targetUrl: URL,
  activeApiKey?: string | null,
): void {
  const sourceCredentialValues = new Set<string>();
  if (activeApiKey && activeApiKey.trim()) {
    sourceCredentialValues.add(activeApiKey.trim());
  }
  for (const [key, value] of sourceUrl.searchParams.entries()) {
    if (CREDENTIAL_QUERY_KEYS.has(key.toLowerCase()) && value) {
      sourceCredentialValues.add(value);
    }
  }

  const keysToDelete: string[] = [];
  for (const [key, value] of targetUrl.searchParams.entries()) {
    const lower = key.toLowerCase();
    if (CREDENTIAL_QUERY_KEYS.has(lower) || (value && sourceCredentialValues.has(value))) {
      keysToDelete.push(key);
    }
  }
  for (const key of keysToDelete) {
    targetUrl.searchParams.delete(key);
  }
}

export async function handleImmichProxyRequest(
  request: Request,
  options: ImmichProxyHandlerOptions,
): Promise<Response> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const secFetchSite = request.headers.get('sec-fetch-site');
  const requestOrigin = request.headers.get('origin');

  if (
    secFetchSite === 'cross-site' ||
    (requestOrigin !== null && requestOrigin !== options.rendererOrigin)
  ) {
    return Response.json(
      { error: 'Cross-origin access to Immich companion proxy is forbidden.' },
      { status: 403 },
    );
  }

  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') {
    return new Response(null, { status: 204 });
  }
  if (!ALLOWED_METHODS.has(method)) {
    return Response.json({ error: `Unsupported HTTP method: ${method}` }, { status: 405 });
  }

  let parsedTarget: ParsedImmichProxyTarget;
  try {
    parsedTarget = parseImmichProxyRequestUrl(new URL(request.url));
  } catch (error) {
    const status = error instanceof ImmichProxyValidationError ? error.statusCode : 400;
    const message = error instanceof Error ? error.message : 'Invalid Immich proxy URL.';
    return Response.json({ error: message }, { status });
  }

  if (!options.allowlist.isAllowed(parsedTarget.targetOrigin)) {
    return Response.json(
      { error: 'Target Immich server origin is not authorized.' },
      { status: 403 },
    );
  }

  // Enforce selected-server origin binding: only inject main-process API key for the active origin.
  const storedApiKey = options.getApiKeyForOrigin?.(parsedTarget.targetOrigin) ?? null;
  if (!storedApiKey || hasControlChars(storedApiKey)) {
    return Response.json(
      {
        error:
          'No active Immich server credentials are available for this origin. Connect to your Immich server first.',
      },
      { status: 401 },
    );
  }

  const configuredBasePathname = options.getActiveServerBasePath
    ? options.getActiveServerBasePath(parsedTarget.targetOrigin)
    : '/';
  if (configuredBasePathname === null) {
    return Response.json(
      { error: 'Target Immich server origin does not match the active server configuration.' },
      { status: 403 },
    );
  }

  const safetyViolation = enforceImmichSafetyPolicy(
    method,
    parsedTarget.canonicalPathname,
    configuredBasePathname,
  );
  if (safetyViolation) {
    return safetyViolation;
  }

  const forwardedHeaders = new Headers();
  for (const headerName of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(headerName);
    if (value && !hasControlChars(value)) {
      forwardedHeaders.set(headerName, value);
    }
  }

  // Attach configured Immich API key solely in main process for the selected server origin.
  // Renderer-supplied x-api-key, Authorization, and Cookie headers are never forwarded.
  forwardedHeaders.set('x-api-key', storedApiKey);

  // Request unencoded upstream bytes so Content-Length and Content-Range remain exact.
  forwardedHeaders.set('accept-encoding', 'identity');

  const signals: AbortSignal[] = [request.signal];
  if (options.signal) {
    signals.push(options.signal);
  }
  if (options.timeoutMs && options.timeoutMs > 0) {
    signals.push(AbortSignal.timeout(options.timeoutMs));
  }
  const combinedSignal = signals.length === 1 ? signals[0] : AbortSignal.any(signals);

  const hasBody = method !== 'GET' && method !== 'HEAD';
  const bufferedBody = hasBody && request.body ? await request.arrayBuffer() : undefined;

  let currentUrl = parsedTarget.targetUrl;
  let currentMethod = method;
  let currentBody = bufferedBody;
  let upstream: Response | undefined;

  try {
    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
      upstream = await fetchImpl(currentUrl, {
        headers: forwardedHeaders,
        method: currentMethod,
        ...(currentBody !== undefined && currentMethod !== 'GET' && currentMethod !== 'HEAD'
          ? { body: currentBody }
          : {}),
        redirect: 'manual',
        signal: combinedSignal,
      });

      if (!REDIRECT_STATUSES.has(upstream.status)) {
        break;
      }

      const locationHeader = upstream.headers.get('location');
      void upstream.body?.cancel().catch(() => undefined);

      if (!locationHeader || hop === MAX_REDIRECT_HOPS) {
        return Response.json(
          { error: 'Upstream Immich server returned an invalid or excessive redirect.' },
          { status: 502 },
        );
      }

      let nextUrl: URL;
      try {
        nextUrl = new URL(locationHeader, currentUrl);
        validateImmichServerOrigin(nextUrl.href);
        const canonicalNextSegments = parseCanonicalPathSegments(nextUrl.pathname);
        nextUrl.pathname = buildCanonicalPathname(canonicalNextSegments);
      } catch (error) {
        const status = error instanceof ImmichProxyValidationError ? error.statusCode : 403;
        return Response.json(
          { error: 'Upstream redirect target was blocked by security policy.' },
          { status },
        );
      }

      if (!options.allowlist.isAllowed(nextUrl.origin)) {
        return Response.json(
          { error: 'Upstream redirect to an unconfigured server origin is forbidden.' },
          { status: 403 },
        );
      }

      if (
        upstream.status === 303 ||
        ((upstream.status === 301 || upstream.status === 302) && currentMethod === 'POST')
      ) {
        currentMethod = 'GET';
        currentBody = undefined;
        forwardedHeaders.delete('content-type');
      }

      if (nextUrl.origin !== currentUrl.origin) {
        if (currentBody !== undefined || (currentMethod !== 'GET' && currentMethod !== 'HEAD')) {
          return Response.json(
            { error: 'Upstream cross-origin redirect with request body is forbidden.' },
            { status: 403 },
          );
        }
        for (const headerName of CREDENTIAL_REQUEST_HEADERS) {
          forwardedHeaders.delete(headerName);
        }
        stripCrossOriginQueryCredentials(currentUrl, nextUrl, storedApiKey);
      }

      const redirectBasePathname =
        nextUrl.origin === parsedTarget.targetOrigin ? configuredBasePathname : '/';
      const redirectSafetyViolation = enforceImmichSafetyPolicy(
        currentMethod,
        nextUrl.pathname,
        redirectBasePathname,
      );
      if (redirectSafetyViolation) {
        return redirectSafetyViolation;
      }

      currentUrl = nextUrl;
    }
  } catch (error) {
    if (combinedSignal?.aborted) {
      return new Response(null, { status: 499 });
    }
    return Response.json(
      {
        error:
          error instanceof Error
            ? `Unable to reach Immich server: ${error.message}`
            : 'Unable to reach Immich server.',
      },
      { status: 502 },
    );
  }

  if (!upstream) {
    return Response.json({ error: 'No response from Immich server.' }, { status: 502 });
  }

  const hadContentEncoding = upstream.headers.has('content-encoding');
  const responseHeaders = new Headers();
  upstream.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (STRIPPED_RESPONSE_HEADERS.has(lower) || lower.startsWith('access-control-')) {
      return;
    }
    if (hadContentEncoding && (lower === 'content-encoding' || lower === 'content-length')) {
      return;
    }
    responseHeaders.set(key, value);
  });

  responseHeaders.set('x-content-type-options', 'nosniff');
  if (!isMediaContentType(responseHeaders.get('content-type'))) {
    responseHeaders.set('content-security-policy', "sandbox; default-src 'none'");
  }

  const statusWithoutBody =
    upstream.status === 204 || upstream.status === 205 || upstream.status === 304;

  return new Response(statusWithoutBody ? null : upstream.body, {
    headers: responseHeaders,
    status: upstream.status,
  });
}

export async function verifyImmichServerConnection(options: {
  readonly serverUrl: string;
  readonly apiKey: string;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
}): Promise<VerifiedImmichConnection> {
  const serverUrl = normalizeImmichServerUrl(options.serverUrl);
  const serverOrigin = new URL(serverUrl).origin;
  const serverBasePathname = new URL(serverUrl).pathname;
  const apiKey = validateImmichApiKey(options.apiKey);

  const allowlist = new ImmichServerOriginAllowlist(null, [serverOrigin]);
  const proxyBase = encodeImmichProxyBaseUrl(serverUrl, INTERNAL_IMMICH_COMPANION_ORIGIN);
  const proxyOptions: ImmichProxyHandlerOptions = {
    allowlist,
    fetchImpl: options.fetchImpl,
    getApiKeyForOrigin: (origin) => (origin === serverOrigin ? apiKey : null),
    getActiveServerBasePath: (origin) => (origin === serverOrigin ? serverBasePathname : null),
    rendererOrigin: INTERNAL_IMMICH_COMPANION_ORIGIN,
    timeoutMs: options.timeoutMs ?? 15_000,
  };

  // 1. Verify server ping
  const pingRes = await handleImmichProxyRequest(
    new Request(`${proxyBase}/api/server/ping`, {
      headers: { accept: 'application/json' },
      method: 'GET',
    }),
    proxyOptions,
  );
  if (!pingRes.ok) {
    const detail = await readErrorSummary(pingRes);
    throw new ImmichProxyValidationError(
      `Immich server ping failed (HTTP ${pingRes.status})${detail ? `: ${detail}` : ''}.`,
      pingRes.status,
    );
  }
  const pingPayload = (await safeReadJson(pingRes)) as { res?: unknown } | null;
  if (pingPayload && pingPayload.res !== undefined && pingPayload.res !== 'pong') {
    throw new ImmichProxyValidationError(
      'Server responded to /api/server/ping with an unexpected payload; verify this is an Immich server.',
      502,
    );
  }

  // 2. Read Immich server version (best-effort; some reverse proxies restrict version)
  let serverVersion: string | null = null;
  const versionRes = await handleImmichProxyRequest(
    new Request(`${proxyBase}/api/server/version`, {
      headers: { accept: 'application/json' },
      method: 'GET',
    }),
    proxyOptions,
  );
  if (versionRes.ok) {
    const ver = (await safeReadJson(versionRes)) as {
      major?: unknown;
      minor?: unknown;
      patch?: unknown;
    } | null;
    if (
      ver &&
      typeof ver.major === 'number' &&
      typeof ver.minor === 'number' &&
      typeof ver.patch === 'number'
    ) {
      serverVersion = `v${ver.major}.${ver.minor}.${ver.patch}`;
    }
  }

  // 3. Verify API key and active Immich user
  const meRes = await handleImmichProxyRequest(
    new Request(`${proxyBase}/api/users/me`, {
      headers: { accept: 'application/json' },
      method: 'GET',
    }),
    proxyOptions,
  );
  if (!meRes.ok) {
    const detail = await readErrorSummary(meRes);
    const hint =
      meRes.status === 401 || meRes.status === 403
        ? 'Invalid Immich API key or missing user.read permission'
        : `Failed to verify Immich user (HTTP ${meRes.status})`;
    throw new ImmichProxyValidationError(
      `${hint}${detail ? `: ${detail}` : ''}.`,
      meRes.status,
    );
  }

  const mePayload = (await safeReadJson(meRes)) as {
    id?: unknown;
    name?: unknown;
    email?: unknown;
  } | null;
  if (!mePayload || typeof mePayload.id !== 'string' || !mePayload.id.trim()) {
    throw new ImmichProxyValidationError(
      'Server returned an invalid /api/users/me profile.',
      502,
    );
  }

  return {
    serverUrl,
    serverOrigin,
    serverVersion,
    userId: mePayload.id.trim(),
    userName: typeof mePayload.name === 'string' && mePayload.name.trim() ? mePayload.name.trim() : null,
    userEmail:
      typeof mePayload.email === 'string' && mePayload.email.trim() ? mePayload.email.trim() : null,
  };
}

async function safeReadJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function readErrorSummary(response: Response): Promise<string> {
  try {
    const text = (await response.text()).trim();
    if (!text) return '';
    try {
      const parsed = JSON.parse(text) as { message?: unknown; error?: unknown };
      if (typeof parsed.message === 'string' && parsed.message.trim()) {
        return parsed.message.trim().slice(0, 160);
      }
      if (typeof parsed.error === 'string' && parsed.error.trim()) {
        return parsed.error.trim().slice(0, 160);
      }
    } catch {
      // Plain text error body
    }
    return text.slice(0, 160);
  } catch {
    return '';
  }
}

function isBlockedHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  if (!normalized) {
    return true;
  }
  if (BLOCKED_METADATA_HOSTS.has(normalized)) {
    return true;
  }
  if (normalized.endsWith('.invalid')) {
    return true;
  }
  if (normalized.startsWith('169.254.')) {
    return true;
  }
  if (
    normalized.startsWith('[fe80:') ||
    normalized.startsWith('fe80:') ||
    normalized.startsWith('[::ffff:a9fe:')
  ) {
    return true;
  }
  return false;
}

function isMediaContentType(contentType: null | string): boolean {
  if (!contentType) {
    return false;
  }
  const lower = contentType.trim().toLowerCase();
  return lower.startsWith('audio/') || lower.startsWith('image/') || lower.startsWith('video/');
}
