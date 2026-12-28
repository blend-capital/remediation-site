/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_WALLETCONNECT_PROJECT_ID?: string;
  readonly VITE_NETWORK_PASSPHRASE?: string;
  readonly VITE_CALCULATION_URL?: string;
  readonly VITE_API_MOCK?: string;
}
