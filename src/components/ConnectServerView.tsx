import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  PlugZap,
  Server,
  ShieldCheck,
} from 'lucide-react';
import { ImmichLogo } from './ImmichLogo';
import type {
  ImmichHostConnectionInfo,
  ImmichHostVerifiedInfo,
  ImmichReconnectHint,
} from '@/nimi-elements';

interface ConnectServerViewProps {
  readonly initialServerUrl?: string;
  readonly reconnectHint?: ImmichReconnectHint | null;
  readonly onConnected: (connection: ImmichHostConnectionInfo) => void;
  readonly onCancelSwitch?: () => void;
}

function formatReconnectNotice(hint: ImmichReconnectHint): string {
  switch (hint.reason) {
    case 'legacy-plaintext-purged':
      return 'A previously stored unencrypted API key was removed for security. Re-enter your Immich API key to reconnect.';
    case 'encryption-unavailable':
      return 'Your saved Immich API key could not be decrypted because OS credential encryption is unavailable. Re-enter your API key to connect for this session.';
    case 'session-only-reconnect':
      return 'Your previous connection was session-only (API key was not saved to disk). Re-enter your Immich API key to reconnect.';
  }
}

export const ConnectServerView: React.FC<ConnectServerViewProps> = ({
  initialServerUrl = '',
  reconnectHint = null,
  onConnected,
  onCancelSwitch,
}) => {
  const [serverUrl, setServerUrl] = useState(initialServerUrl);
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [verified, setVerified] = useState<ImmichHostVerifiedInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  const hostBridge = window.immichNimiHost;
  const busy = testing || connecting;

  const extractError = (cause: unknown): string => {
    if (cause instanceof Error) {
      return cause.message.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/u, '');
    }
    return String(cause);
  };

  const handleTest = async () => {
    setError(null);
    setVerified(null);
    if (!hostBridge) {
      setError('Desktop companion bridge is unavailable outside the native Electron runtime.');
      return;
    }
    if (!serverUrl.trim() || !apiKey.trim()) {
      setError('Enter both your Immich server URL and API key.');
      return;
    }

    setTesting(true);
    try {
      const result = await hostBridge.testConnection({
        serverUrl: serverUrl.trim(),
        apiKey: apiKey.trim(),
      });
      setVerified(result);
    } catch (cause) {
      setError(extractError(cause));
    } finally {
      setTesting(false);
    }
  };

  const handleConnect = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!hostBridge) {
      setError('Desktop companion bridge is unavailable outside the native Electron runtime.');
      return;
    }
    if (!serverUrl.trim() || !apiKey.trim()) {
      setError('Enter both your Immich server URL and API key.');
      return;
    }

    setConnecting(true);
    try {
      const connection = await hostBridge.connect({
        serverUrl: serverUrl.trim(),
        apiKey: apiKey.trim(),
      });
      setApiKey('');
      onConnected(connection);
    } catch (cause) {
      setError(extractError(cause));
    } finally {
      setConnecting(false);
    }
  };

  return (
    <div
      className="min-h-screen w-full flex items-center justify-center p-6"
      style={{ backgroundColor: 'var(--im-bg)' }}
    >
      <div className="im-card w-full max-w-lg p-7 shadow-sm">
        <div className="flex items-center gap-3 mb-5">
          <ImmichLogo size={40} />
          <div>
            <h1 className="text-xl font-semibold tracking-tight m-0" style={{ color: 'var(--im-text)' }}>
              Connect to Your Immich Server
            </h1>
            <p className="text-sm m-0 mt-0.5" style={{ color: 'var(--im-text-muted)' }}>
              Self-hosted photo library companion over the official Immich REST API
            </p>
          </div>
        </div>

        <form onSubmit={handleConnect} className="space-y-4">
          {reconnectHint && (
            <div
              role="status"
              className="flex items-start gap-2.5 p-3 rounded-lg text-xs"
              style={{
                backgroundColor: 'var(--im-amber-soft)',
                color: 'var(--im-amber)',
                border: '1px solid color-mix(in srgb, var(--im-amber) 35%, transparent)',
              }}
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formatReconnectNotice(reconnectHint)}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="immich-server-url"
              className="flex items-center gap-1.5 text-sm font-medium mb-1.5"
              style={{ color: 'var(--im-text)' }}
            >
              <Server className="w-4 h-4" style={{ color: 'var(--im-accent)' }} />
              Server URL
            </label>
            <input
              id="immich-server-url"
              type="url"
              required
              autoFocus
              value={serverUrl}
              onChange={(e) => {
                setServerUrl(e.target.value);
                setVerified(null);
              }}
              placeholder="http://192.168.1.50:2283 or https://photos.example.com"
              className="im-input w-full px-3.5 py-2.5 text-sm"
              disabled={busy}
            />
            <p className="text-xs mt-1.5 m-0" style={{ color: 'var(--im-text-subtle)' }}>
              Supports local/LAN <code className="im-mono">http://</code> or remote{' '}
              <code className="im-mono">https://</code> Immich instances.
            </p>
          </div>

          <div>
            <label
              htmlFor="immich-api-key"
              className="flex items-center gap-1.5 text-sm font-medium mb-1.5"
              style={{ color: 'var(--im-text)' }}
            >
              <KeyRound className="w-4 h-4" style={{ color: 'var(--im-accent)' }} />
              Immich API Key
            </label>
            <div className="relative">
              <input
                id="immich-api-key"
                type={showKey ? 'text' : 'password'}
                required
                value={apiKey}
                onChange={(e) => {
                  setApiKey(e.target.value);
                  setVerified(null);
                }}
                placeholder="Paste your Immich API key"
                className="im-input w-full pl-3.5 pr-10 py-2.5 text-sm im-mono"
                autoComplete="off"
                spellCheck={false}
                disabled={busy}
              />
              <button
                type="button"
                onClick={() => setShowKey((prev) => !prev)}
                aria-label={showKey ? 'Hide API key' : 'Show API key'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md cursor-pointer border-0 bg-transparent"
                style={{ color: 'var(--im-text-subtle)' }}
              >
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <p className="text-xs mt-1.5 m-0" style={{ color: 'var(--im-text-subtle)' }}>
              Create one in your Immich web UI under <strong>Account Settings → API Keys</strong>.
            </p>
          </div>

          {verified && (
            <div
              className="flex items-start gap-2.5 p-3 rounded-lg text-sm"
              style={{
                backgroundColor: 'var(--im-green-soft)',
                color: 'var(--im-green)',
                border: '1px solid color-mix(in srgb, var(--im-green) 35%, transparent)',
              }}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="font-medium">
                  Server verified{verified.serverVersion ? ` (${verified.serverVersion})` : ''}
                </div>
                <div className="text-xs opacity-90 truncate">
                  Authenticated as {verified.userName || verified.userEmail || verified.userId} at{' '}
                  <span className="im-mono">{verified.serverOrigin}</span>
                </div>
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3 rounded-lg text-sm"
              style={{
                backgroundColor: 'var(--im-rose-soft)',
                color: 'var(--im-rose)',
                border: '1px solid color-mix(in srgb, var(--im-rose) 35%, transparent)',
              }}
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="break-words">{error}</div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={handleTest}
              disabled={busy || !serverUrl.trim() || !apiKey.trim()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              style={{
                backgroundColor: 'var(--im-surface-muted)',
                color: 'var(--im-text)',
                border: '1px solid var(--im-border-strong)',
              }}
            >
              {testing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <PlugZap className="w-4 h-4" />
              )}
              Test Connection
            </button>

            <button
              type="submit"
              disabled={busy || !serverUrl.trim() || !apiKey.trim()}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold text-white cursor-pointer border-0 disabled:opacity-50 disabled:cursor-not-allowed"
              style={{ backgroundColor: 'var(--im-accent)' }}
            >
              {connecting && <Loader2 className="w-4 h-4 animate-spin" />}
              {connecting ? 'Connecting…' : 'Connect'}
            </button>

            {onCancelSwitch && (
              <button
                type="button"
                onClick={onCancelSwitch}
                disabled={busy}
                className="px-3.5 py-2.5 rounded-lg text-sm cursor-pointer bg-transparent"
                style={{
                  color: 'var(--im-text-muted)',
                  border: '1px solid var(--im-border)',
                }}
              >
                Cancel
              </button>
            )}
          </div>
        </form>

        <div
          className="mt-6 pt-4 flex items-start gap-2.5 text-xs"
          style={{
            borderTop: '1px solid var(--im-border)',
            color: 'var(--im-text-subtle)',
          }}
        >
          <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--im-accent)' }} />
          <p className="m-0 leading-relaxed">
            Your API key is encrypted with OS <code className="im-mono">safeStorage</code> inside
            the desktop host profile and attached strictly by the scoped main-process proxy only for
            this server origin. If OS encryption is unavailable, your API key stays in memory for
            the current session only and is never written to disk in plaintext. This companion does
            not bundle an Immich server or preload demo photos.
          </p>
        </div>
      </div>
    </div>
  );
};
