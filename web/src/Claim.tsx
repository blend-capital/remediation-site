import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from "react";
import {
  api,
  ApiError,
  type ChallengeResponse,
  type EntitlementResponse,
  type VerifyResponse,
} from "./api";
import { formatStroops, looksLikeAddress, safeRedirectUrl } from "./format";
import { DIDIT_NOTICE_URL, DIDIT_TERMS_URL, Ext } from "./Layout";
import { problemFor, type Problem } from "./messages";
import {
  connectWallet,
  disconnectWallet,
  preloadWallet,
  signXdr,
  WalletCancelled,
} from "./wallet";

type Mode = "wallet" | "manual";
type Busy =
  null | "connecting" | "lookup" | "challenge" | "signing" | "verifying";

const problemOf = (e: unknown): Problem =>
  problemFor(e instanceof ApiError ? e.code : "unknown");
const walletProblem = (
  title: string,
  text: string,
  e: unknown,
  retry: boolean,
): Problem => ({
  title,
  text,
  detail: e instanceof Error ? e.message : undefined,
  retry,
});

// The repository that holds the payout table and the code that computes it.
const CALCULATION_URL =
  import.meta.env.VITE_CALCULATION_URL ||
  "https://github.com/xycloo/blend-comet-lp-remediation";
const SEP10_URL =
  "https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0010.md";
const STELLAR_LAB_SIGN = "https://lab.stellar.org/transaction/sign";

export function Claim({
  onContactEmail,
}: {
  onContactEmail: (email: string) => void;
}) {
  const [mode, setMode] = useState<Mode>("wallet");
  const [manualOpen, setManualOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [address, setAddress] = useState<string | null>(null);
  const [entitlement, setEntitlement] = useState<EntitlementResponse | null>(
    null,
  );
  const [challenge, setChallenge] = useState<ChallengeResponse | null>(null);
  const [signed, setSigned] = useState("");
  const [result, setResult] = useState<VerifyResponse | null>(null);
  // Ticked before every signing: signing is what sends the address to the identity check provider.
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [lookupFailure, setLookupFailure] = useState<Problem | null>(null);
  const [failure, setFailure] = useState<Problem | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  // Answers that arrive after a reset or an address change are dropped.
  const generation = useRef(0);

  useEffect(() => {
    // the delay gives Chrome time to load wallet extensions, as in blend-ui
    const timer = setTimeout(preloadWallet, 750);
    return () => clearTimeout(timer);
  }, []);

  function clear(addr: string | null, from: Mode) {
    setMode(from);
    setAddress(addr);
    setEntitlement(null);
    setChallenge(null);
    setSigned("");
    setResult(null);
    setConsent(false);
    setLookupFailure(null);
    setFailure(null);
  }

  function reset() {
    generation.current += 1;
    if (mode === "wallet" && address !== null) void disconnectWallet();
    clear(null, "wallet");
    setBusy(null);
  }

  async function lookup(addr: string, from: Mode) {
    const gen = ++generation.current;
    clear(addr, from);
    setBusy("lookup");
    try {
      const res = await api.entitlement(addr);
      if (gen !== generation.current) return;
      onContactEmail(res.contact_email);
      setEntitlement(res);
    } catch (e) {
      if (gen === generation.current) setLookupFailure(problemOf(e));
    } finally {
      if (gen === generation.current) setBusy(null);
    }
  }

  async function onConnect() {
    const gen = ++generation.current;
    setLookupFailure(null);
    setBusy("connecting");
    try {
      const addr = await connectWallet();
      if (gen === generation.current) await lookup(addr, "wallet");
    } catch (e) {
      if (gen !== generation.current) return;
      setBusy(null);
      if (e instanceof WalletCancelled) return;
      setLookupFailure(
        walletProblem(
          "Wallet not connected",
          "The wallet could not be connected. Try again, or use the direct signing route below.",
          e,
          false,
        ),
      );
    }
  }

  function onTypedSubmit(e: FormEvent) {
    e.preventDefault();
    const addr = typed.trim().toUpperCase();
    if (looksLikeAddress(addr)) void lookup(addr, "manual");
    else setLookupFailure(problemFor("invalid_address"));
  }

  /** Runs one step of the signing flow; a result that arrives after a reset is dropped. */
  async function run(
    step: (live: () => boolean, addr: string) => Promise<void>,
  ) {
    if (address === null || entitlement === null) return;
    const gen = generation.current;
    const live = () => gen === generation.current;
    setFailure(null);
    try {
      await step(live, address);
    } catch (e) {
      if (!live()) return;
      // The server can still refuse an address the lookup accepted.
      if (e instanceof ApiError && e.code === "not_payable")
        setEntitlement({ ...entitlement, payable: false });
      else setFailure(problemOf(e));
    } finally {
      if (live()) setBusy(null);
    }
  }

  async function verify(xdr: string, live: () => boolean) {
    setBusy("verifying");
    const res = await api.verify(xdr);
    if (!live()) return;
    onContactEmail(res.contact_email);
    setResult(res);
  }

  /** Wallet route: challenge, sign, verify in one go. */
  const onVerifyWithWallet = () =>
    run(async (live, addr) => {
      setBusy("challenge");
      const ch = await api.challenge(addr);
      if (!live()) return;
      setBusy("signing");
      let signedXdr: string;
      try {
        signedXdr = await signXdr(ch.xdr, addr, ch.network_passphrase);
      } catch (e) {
        if (live()) {
          setFailure(
            walletProblem(
              "Challenge not signed",
              "The wallet did not sign the challenge. Nothing was sent. You can try again.",
              e,
              true,
            ),
          );
        }
        return;
      }
      if (live()) await verify(signedXdr, live);
    });

  /** Direct route, step 1: fetch the challenge and show it. */
  const onGetChallenge = () =>
    run(async (live, addr) => {
      setChallenge(null);
      setSigned("");
      setBusy("challenge");
      const ch = await api.challenge(addr);
      if (live()) setChallenge(ch);
    });

  /** Direct route, step 2: send the pasted signed XDR. */
  function onSubmitSigned(e: FormEvent) {
    e.preventDefault();
    const xdr = signed.replace(/\s+/g, "");
    if (xdr !== "") void run((live) => verify(xdr, live));
  }

  async function copy(label: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
      setTimeout(() => setCopied((c) => (c === label ? null : c)), 2000);
    } catch {
      setCopied(null);
    }
  }

  return (
    <>
      <section className="card">
        <h1>Blend remediation</h1>
        <p>
          Verify your address to receive your payout: connect your wallet, sign
          to prove the address is yours, then complete an identity check.
        </p>
        <p>
          This round makes 50% of your USDC loss whole. Your payout is that
          amount, less any USDC you have already been paid.{" "}
          <Ext href={CALCULATION_URL}>See the entitlements</Ext>.
        </p>
      </section>

      <section className="card" aria-live="polite">
        <h2>Your address</h2>

        {address === null ? (
          <>
            <button
              type="button"
              className="button"
              onClick={onConnect}
              disabled={busy !== null}
              data-testid="connect"
            >
              {busy === "connecting" ? "Opening wallet…" : "Connect wallet"}
            </button>
            <p className="secondary-route">
              <button
                type="button"
                className="link"
                onClick={() => setManualOpen((o) => !o)}
                aria-expanded={manualOpen}
                data-testid="manual-toggle"
              >
                Can't connect? Sign the XDR directly
              </button>
            </p>
            {manualOpen ? (
              <form className="panel" onSubmit={onTypedSubmit}>
                <p className="small">
                  Get the challenge as XDR, sign it with your own tool, and
                  paste it back.
                </p>
                <label htmlFor="address">Stellar address</label>
                <input
                  id="address"
                  className="mono"
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  placeholder="G…"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  maxLength={80}
                />
                <button
                  type="submit"
                  className="button secondary"
                  disabled={busy !== null}
                >
                  Look up address
                </button>
              </form>
            ) : null}
          </>
        ) : (
          <>
            <div className="address-row">
              <span className="mono address" data-testid="address">
                {address}
              </span>
              <button type="button" className="link" onClick={reset}>
                {mode === "wallet" ? "Disconnect" : "Change address"}
              </button>
            </div>

            {busy === "lookup" ? (
              <p className="muted">Looking up the address…</p>
            ) : null}

            {entitlement?.payable ? (
              <p className="amount" data-testid="entitlement">
                <span>You receive once verified</span>
                <strong>
                  {formatStroops(entitlement.payout_usdc) ?? "—"} USDC
                </strong>
              </p>
            ) : null}

            {entitlement?.payable === false ? (
              <div className="notice warn" data-testid="not-payable">
                <strong>This address is not payable through this site.</strong>
                <p>
                  If you think this is wrong, contact us using the details at
                  the bottom of this page.
                </p>
              </div>
            ) : null}
          </>
        )}

        {lookupFailure ? <FailureBox failure={lookupFailure} /> : null}
        {lookupFailure?.retry && address !== null ? (
          <button
            type="button"
            className="button secondary"
            onClick={() => void lookup(address, mode)}
          >
            Try again
          </button>
        ) : null}
      </section>

      {entitlement?.payable && result === null ? (
        <section className="card" aria-live="polite">
          <h2>Verify</h2>
          <p>
            Sign a challenge following <Ext href={SEP10_URL}>SEP-10</Ext> to
            prove you control this address. Nothing is submitted on-chain.
          </p>

          <p className="muted small">
            If your address still needs an identity check, signing starts one
            and we send your public Stellar address to Didit, our identity check
            provider, as its reference. Didit's{" "}
            <Ext href={DIDIT_NOTICE_URL}>privacy notice</Ext> and{" "}
            <Ext href={DIDIT_TERMS_URL}>end user terms</Ext> also apply.
          </p>
          <label className="check">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              data-testid="consent"
            />
            <span>
              I have read the <Ext href="/privacy">privacy notice</Ext>.
            </span>
          </label>

          {mode === "wallet" ? (
            <button
              type="button"
              className="button"
              onClick={onVerifyWithWallet}
              disabled={busy !== null || !consent}
              data-testid="verify"
            >
              {busy === "challenge"
                ? "Getting challenge…"
                : busy === "signing"
                  ? "Confirm in your wallet…"
                  : busy === "verifying"
                    ? "Checking signature…"
                    : failure?.retry
                      ? "Try again"
                      : "Verify"}
            </button>
          ) : challenge === null ? (
            <button
              type="button"
              className="button"
              onClick={onGetChallenge}
              disabled={busy !== null || !consent}
              data-testid="get-challenge"
            >
              {busy === "challenge" ? "Getting challenge…" : "Get challenge"}
            </button>
          ) : (
            <form className="manual" onSubmit={onSubmitSigned}>
              <div className="field">
                <div className="field-head">
                  <label htmlFor="challenge-xdr">Challenge XDR</label>
                  <button
                    type="button"
                    className="link"
                    onClick={() => void copy("xdr", challenge.xdr)}
                    data-testid="copy-xdr"
                  >
                    {copied === "xdr" ? "Copied" : "Copy"}
                  </button>
                </div>
                <textarea
                  id="challenge-xdr"
                  className="mono"
                  readOnly
                  rows={5}
                  value={challenge.xdr}
                  onFocus={(e) => e.target.select()}
                  data-testid="challenge-xdr"
                />
              </div>
              <div className="field">
                <div className="field-head">
                  <span className="label">Network passphrase</span>
                  <button
                    type="button"
                    className="link"
                    onClick={() =>
                      void copy("pass", challenge.network_passphrase)
                    }
                  >
                    {copied === "pass" ? "Copied" : "Copy"}
                  </button>
                </div>
                <p className="mono passphrase" data-testid="passphrase">
                  {challenge.network_passphrase}
                </p>
              </div>
              <p className="small muted">
                Valid until {formatTime(challenge.expires_at)}. Sign it with the
                keys of this address and do not change it. One place to sign is{" "}
                <Ext href={STELLAR_LAB_SIGN}>Stellar Lab</Ext>. Do not submit it
                anywhere; it would be rejected.
              </p>
              <div className="field">
                <label htmlFor="signed-xdr">Signed XDR</label>
                <textarea
                  id="signed-xdr"
                  className="mono"
                  rows={5}
                  value={signed}
                  onChange={(e) => setSigned(e.target.value)}
                  placeholder="Paste the signed transaction envelope here"
                  spellCheck={false}
                  data-testid="signed-xdr"
                />
              </div>
              <div className="actions">
                <button
                  type="submit"
                  className="button"
                  disabled={busy !== null || signed.trim() === ""}
                  data-testid="submit-signed"
                >
                  {busy === "verifying" ? "Checking signature…" : "Submit"}
                </button>
                <button
                  type="button"
                  className="button secondary"
                  onClick={onGetChallenge}
                  disabled={busy !== null}
                  data-testid="new-challenge"
                >
                  Get a new challenge
                </button>
              </div>
            </form>
          )}

          {failure ? <FailureBox failure={failure} /> : null}
        </section>
      ) : null}

      {result !== null ? <Result result={result} /> : null}
    </>
  );
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function FailureBox({ failure }: { failure: Problem }) {
  return (
    <div className="notice error" role="alert" data-testid="failure">
      <strong>{failure.title}</strong>
      <p>{failure.text}</p>
      {failure.detail ? (
        <p className="small muted">Wallet message: {failure.detail}</p>
      ) : null}
    </div>
  );
}

const CHECK =
  "Turn off any VPN or proxy first: a check made through one, or from a connection whose location cannot be determined, is declined.";
const RESULTS: Record<string, { title: string; color: string; text: string }> =
  {
    identity_check: {
      title: "Identity check",
      color: "var(--lend)",
      text: CHECK,
    },
    declined_retry: {
      title: "Declined: Try again",
      color: "var(--error)",
      text: CHECK,
    },
    under_review: {
      title: "Under review",
      color: "var(--lend)",
      text: "Your verification is being reviewed. Sign again later to check.",
    },
    cleared: {
      title: "Cleared",
      color: "var(--primary)",
      text: "This address is on the list for the next payout round.",
    },
    needs_review: {
      title: "Declined",
      color: "var(--error)",
      text: "The identity check for this address was declined. Please contact us using the details at the bottom of this page.",
    },
    unknown: {
      title: "Something went wrong",
      color: "var(--menu)",
      text: "Reload the page and sign again.",
    },
  };

function Result({ result }: { result: VerifyResponse }) {
  const diditUrl =
    result.state === "verification_required"
      ? safeRedirectUrl(result.didit_url)
      : undefined;
  const key = diditUrl
    ? result.previous_declined
      ? "declined_retry"
      : "identity_check"
    : result.state;
  const { title, color, text } =
    RESULTS[
      key in RESULTS && key !== "verification_required" ? key : "unknown"
    ];
  return (
    <section
      className={`card result state-${result.state}`}
      style={{ "--accent": color } as CSSProperties}
      aria-live="polite"
      data-testid="result"
    >
      <h2>{title}</h2>
      <p>{text}</p>
      {diditUrl ? (
        <a
          className="button"
          href={diditUrl}
          rel="noopener"
          data-testid="didit-link"
        >
          Continue to the identity check with Didit
        </a>
      ) : null}
    </section>
  );
}
