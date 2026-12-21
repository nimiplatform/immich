import type {
  NimiModelPillIntrinsicProps,
  NimiShellIntrinsicProps,
} from '@nimiplatform/app-shell';

export type ImmichReconnectReason =
  | 'legacy-plaintext-purged'
  | 'encryption-unavailable'
  | 'session-only-reconnect';

export interface ImmichReconnectHint {
  readonly serverUrl: string;
  readonly reason: ImmichReconnectReason;
}

export interface ImmichHostConnectionInfo {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly serverVersion: string | null;
  readonly userId: string | null;
  readonly userName: string | null;
  readonly userEmail: string | null;
  readonly connectedAt: string;
  readonly proxyBaseUrl: string;
  readonly sessionOnly: boolean;
}

export interface ImmichHostVerifiedInfo {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly serverVersion: string | null;
  readonly userId: string | null;
  readonly userName: string | null;
  readonly userEmail: string | null;
}

export interface ImmichNimiHostBridge {
  readonly getConnection: () => Promise<ImmichHostConnectionInfo | null>;
  readonly getReconnectHint?: () => Promise<ImmichReconnectHint | null>;
  readonly testConnection: (payload: {
    readonly serverUrl: string;
    readonly apiKey: string;
  }) => Promise<ImmichHostVerifiedInfo>;
  readonly connect: (payload: {
    readonly serverUrl: string;
    readonly apiKey: string;
  }) => Promise<ImmichHostConnectionInfo>;
  readonly disconnect: () => Promise<{ readonly ok: boolean }>;
}

declare global {
  const __NIMI_APP_SHELL_BOOTSTRAP__: unknown;

  interface Window {
    readonly immichNimiHost?: ImmichNimiHostBridge;
  }
}

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'nimi-shell': NimiShellIntrinsicProps;
      'nimi-model-pill': NimiModelPillIntrinsicProps;
    }
  }
}

export {};
