import type {
  NimiModelPillIntrinsicProps,
  NimiShellIntrinsicProps,
} from '@nimiplatform/app-shell';

export interface ImmichHostConnectionInfo {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly serverVersion: string | null;
  readonly userId: string | null;
  readonly userName: string | null;
  readonly userEmail: string | null;
  readonly connectedAt: string;
  readonly proxyBaseUrl: string;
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
