// Wallet setup adapted from blend-ui, src/contexts/wallet.tsx
// (https://github.com/blend-capital/blend-ui, MIT License, Copyright (c) 2022 Blend).
// Kept: the lazily initialised Stellar Wallets Kit with the same modules in the
// same order, connect, disconnect and signing a transaction XDR.
// Dropped: pools, Soroban RPC, simulation, submission, auto-connect.

type WalletKit =
  typeof import("@creit.tech/stellar-wallets-kit").StellarWalletsKit;
type WalletKitNetwork = import("@creit.tech/stellar-wallets-kit").Networks;
type WalletModule = import("@creit.tech/stellar-wallets-kit").ModuleInterface;
type WalletConnectModuleInstance = WalletModule & {
  disconnect(): Promise<void>;
};

const PUBLIC_PASSPHRASE = "Public Global Stellar Network ; September 2015";
const NETWORK_PASSPHRASE =
  import.meta.env.VITE_NETWORK_PASSPHRASE || PUBLIC_PASSPHRASE;
// Zenith's WalletConnect (Reown) project. Its allow-list holds this site's two
// addresses: remediation.blend.capital and blend-remediation.pages.dev.
const WALLETCONNECT_PROJECT_ID =
  import.meta.env.VITE_WALLETCONNECT_PROJECT_ID ||
  "1c0405b16639b747fe5840394633dd16";

// Lazy-initialised wallet kit modules. They are only loaded and constructed in
// the browser, on first use, so the wallet code stays out of the main bundle.
let walletConnectModule: WalletConnectModuleInstance | undefined;
let walletKitPromise: Promise<WalletKit> | undefined;
let walletConnectReady: Promise<void> | undefined;

const WALLETCONNECT_TIMEOUT_MS = 5000;

function getWalletKit(): Promise<WalletKit> {
  if (!walletKitPromise) {
    walletKitPromise = initializeWalletKit().catch((e) => {
      walletKitPromise = undefined;
      throw e;
    });
  }
  return walletKitPromise;
}

/** Load the wallet kit ahead of the first click. A failure is retried on connect. */
export function preloadWallets(): void {
  getWalletKit().catch((e) =>
    console.error("Unable to initialize wallet kit:", e),
  );
}

// The WalletConnect module starts its client in the background and has no event
// for it. The picker reads availability once, when it opens, so opening it
// earlier lists WalletConnect as not installed. Gives up after the timeout so
// the other wallets stay usable when WalletConnect is down.
async function waitForWalletConnect(module: WalletModule): Promise<void> {
  const deadline = Date.now() + WALLETCONNECT_TIMEOUT_MS;
  while (!(await module.isAvailable()) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

async function initializeWalletKit(): Promise<WalletKit> {
  // The Ledger and HOT Wallet modules expect Node's Buffer as a global.
  // webpack/Next provides it for blend-ui; here it is set before they load.
  const scope = globalThis as { Buffer?: unknown };
  if (scope.Buffer === undefined) {
    scope.Buffer = (await import("buffer")).Buffer;
  }

  const [
    { Networks: WalletKitNetworks, StellarWalletsKit, SwkAppDarkTheme },
    { AlbedoModule },
    { FreighterModule },
    { HanaModule },
    { HotWalletModule },
    { LedgerModule },
    { LobstrModule },
    { XBULL_ID, xBullModule },
  ] = await Promise.all([
    import("@creit.tech/stellar-wallets-kit"),
    import("@creit.tech/stellar-wallets-kit/modules/albedo"),
    import("@creit.tech/stellar-wallets-kit/modules/freighter"),
    import("@creit.tech/stellar-wallets-kit/modules/hana"),
    import("@creit.tech/stellar-wallets-kit/modules/hotwallet"),
    import("@creit.tech/stellar-wallets-kit/modules/ledger"),
    import("@creit.tech/stellar-wallets-kit/modules/lobstr"),
    import("@creit.tech/stellar-wallets-kit/modules/xbull"),
  ]);

  if (!walletConnectModule) {
    const { WalletConnectModule, WalletConnectTargetChain } =
      await import("@creit.tech/stellar-wallets-kit/modules/wallet-connect");
    walletConnectModule = new WalletConnectModule({
      projectId: WALLETCONNECT_PROJECT_ID,
      metadata: {
        name: "Blend Remediation",
        description:
          "Address verification for payees of the Blend remediation.",
        url: window.location.origin,
        icons: [`${window.location.origin}/icons/blend_logo.svg`],
      },
      allowedChains: [
        NETWORK_PASSPHRASE === WalletKitNetworks.PUBLIC
          ? WalletConnectTargetChain.PUBLIC
          : WalletConnectTargetChain.TESTNET,
      ],
    });
    walletConnectReady = waitForWalletConnect(walletConnectModule);
  }

  const modules: WalletModule[] = [
    new xBullModule(),
    new FreighterModule(),
    new LobstrModule(),
    new AlbedoModule(),
    new HanaModule(),
    new LedgerModule(),
    walletConnectModule,
    new HotWalletModule(),
  ];

  StellarWalletsKit.init({
    theme: SwkAppDarkTheme,
    network: NETWORK_PASSPHRASE as WalletKitNetwork,
    selectedWalletId: XBULL_ID,
    modules,
  });
  return StellarWalletsKit;
}

/** Thrown when the user closes the wallet picker without choosing. */
export class WalletCancelled extends Error {}

function errorMessage(e: unknown): string {
  if (typeof e === "string") return e;
  const message = (e as { message?: unknown } | null)?.message;
  return typeof message === "string" && message !== ""
    ? message
    : "The wallet gave no reason.";
}

/** Open the wallet picker and return the chosen address. */
export async function connectWallet(): Promise<string> {
  const walletKit = await getWalletKit();
  await walletConnectReady;
  // clear any existing WalletConnect session before establishing a new one,
  // otherwise the kit accumulates stale sessions for the same address
  if (walletConnectModule !== undefined) {
    try {
      await walletConnectModule.disconnect();
    } catch (e) {
      console.error("Error disconnecting existing WalletConnect sessions:", e);
    }
  }
  let address: string | undefined;
  try {
    ({ address } = await walletKit.authModal());
  } catch (e) {
    // the kit rejects with { code: -1 } when the user simply closes the modal
    if ((e as { code?: unknown } | null)?.code === -1)
      throw new WalletCancelled();
    throw new Error(errorMessage(e));
  }
  if (address === "" || address == undefined) {
    throw new Error("The wallet returned no address.");
  }
  return address;
}

export async function disconnectWallet(): Promise<void> {
  try {
    const walletKit = await getWalletKit();
    await walletKit.disconnect();
  } catch (e) {
    console.error("Error disconnecting wallet session from wallet kit:", e);
  }
}

/**
 * Sign an XDR string with the connected wallet. Returns the signed XDR as a
 * base64 string. Nothing is submitted to the network.
 */
export async function signXdr(
  xdr: string,
  address: string,
  networkPassphrase: string,
): Promise<string> {
  const walletKit = await getWalletKit();
  try {
    const { signedTxXdr } = await walletKit.signTransaction(xdr, {
      address,
      networkPassphrase,
    });
    if (typeof signedTxXdr !== "string" || signedTxXdr === "") {
      throw new Error("The wallet returned no signed transaction.");
    }
    return signedTxXdr;
  } catch (e) {
    throw new Error(errorMessage(e));
  }
}
