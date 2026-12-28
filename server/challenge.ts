import { Account, Keypair, Operation, StrKey, Transaction, TransactionBuilder } from "@stellar/stellar-sdk";

export const CHALLENGE_TTL_SECONDS = 900;
const NONCE_BYTES = 48;
const MAX_XDR_LENGTH = 8192;
const MAX_SIGNATURES = 21; // the server's plus up to 20 account signers

export type ChallengeErrorCode = "invalid_challenge" | "expired" | "bad_signature";

export class ChallengeError extends Error {
  constructor(public code: ChallengeErrorCode) {
    super(code);
  }
}

export interface ChallengeConfig {
  signingSecret: string;
  networkPassphrase: string;
  homeDomain: string;
}

export interface AccountSigners {
  signers: { key: string; weight: number; type: string }[];
  medThreshold: number;
}

/** Returns null when the account does not exist; throws when it cannot be read. */
export type LoadAccount = (address: string) => Promise<AccountSigners | null>;

export interface ParsedChallenge {
  claimant: string;
  hash: Uint8Array;
  /** Every signature on the envelope except the server's. */
  signatures: Uint8Array[];
}

const bytesEqual = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

/** The one transaction shape this site issues, unsigned. */
function challengeTx(cfg: ChallengeConfig, claimant: string, nonce: string, minTime: number): Transaction {
  const server = Keypair.fromSecret(cfg.signingSecret).publicKey();
  return new TransactionBuilder(new Account(server, "-1"), {
    fee: "200",
    networkPassphrase: cfg.networkPassphrase,
    timebounds: { minTime, maxTime: minTime + CHALLENGE_TTL_SECONDS },
  })
    .addOperation(Operation.manageData({ source: claimant, name: `${cfg.homeDomain} auth`, value: nonce }))
    .addOperation(Operation.manageData({ source: server, name: "web_auth_domain", value: cfg.homeDomain }))
    .build();
}

export function buildChallenge(cfg: ChallengeConfig, claimant: string, nowMs = Date.now()) {
  const nonce = toBase64(crypto.getRandomValues(new Uint8Array(NONCE_BYTES)));
  const minTime = Math.floor(nowMs / 1000);
  const tx = challengeTx(cfg, claimant, nonce, minTime);
  tx.sign(Keypair.fromSecret(cfg.signingSecret));
  return {
    xdr: tx.toXDR(),
    network_passphrase: cfg.networkPassphrase,
    expires_at: new Date((minTime + CHALLENGE_TTL_SECONDS) * 1000).toISOString(),
  };
}

/**
 * Shape, server signature, network and time bounds. The shape check rebuilds
 * the challenge from the three free values (claimant, nonce, start time) and
 * compares hashes, so any other field, operation, precondition or network
 * fails here.
 */
export function readChallenge(cfg: ChallengeConfig, xdr: unknown, nowMs = Date.now()): ParsedChallenge {
  const bad = () => new ChallengeError("invalid_challenge");
  if (typeof xdr !== "string" || xdr.length === 0 || xdr.length > MAX_XDR_LENGTH) throw bad();

  let tx: Transaction;
  try {
    const parsed = TransactionBuilder.fromXDR(xdr, cfg.networkPassphrase);
    if (!(parsed instanceof Transaction)) throw bad();
    tx = parsed;
  } catch {
    throw bad();
  }

  let expected: Transaction;
  let claimant: string;
  let minTime: number;
  let maxTime: number;
  try {
    const [op1, op2] = tx.operations;
    if (tx.operations.length !== 2 || op1.type !== "manageData" || op2.type !== "manageData") throw bad();
    if (typeof op1.source !== "string" || !StrKey.isValidEd25519PublicKey(op1.source)) throw bad();
    claimant = op1.source;
    if (!op1.value || op1.value.length !== (NONCE_BYTES / 3) * 4) throw bad();
    const nonce = new TextDecoder().decode(op1.value);
    if (!/^[A-Za-z0-9+/]{64}$/.test(nonce)) throw bad();
    minTime = Number(tx.timeBounds?.minTime);
    maxTime = Number(tx.timeBounds?.maxTime);
    if (!Number.isSafeInteger(minTime) || minTime <= 0 || maxTime !== minTime + CHALLENGE_TTL_SECONDS) throw bad();
    expected = challengeTx(cfg, claimant, nonce, minTime);
  } catch {
    throw bad();
  }
  const hash = tx.hash();
  if (!bytesEqual(hash, expected.hash())) throw bad();

  const server = Keypair.fromSecret(cfg.signingSecret);
  if (claimant === server.publicKey()) throw bad();
  const all = tx.signatures.map((s) => s.signature.value);
  if (all.length < 1 || all.length > MAX_SIGNATURES) throw bad();
  const verifies = (kp: Keypair, sig: Uint8Array) => {
    try {
      return sig.length === 64 && kp.verify(hash, sig);
    } catch {
      return false;
    }
  };
  const signatures = all.filter((sig) => !verifies(server, sig));
  if (signatures.length !== all.length - 1) throw bad(); // exactly one server signature

  const nowSec = Math.floor(nowMs / 1000);
  if (nowSec > maxTime) throw new ChallengeError("expired");
  if (nowSec < minTime - 60) throw bad();

  return { claimant, hash, signatures };
}

/**
 * The claimant's signatures must reach the account's medium threshold. Every
 * signature has to belong to a distinct Ed25519 signer of the account; an
 * account that does not exist is its own master key with weight 1.
 */
export async function verifyClaimant(challenge: ParsedChallenge, loadAccount: LoadAccount): Promise<void> {
  const bad = () => new ChallengeError("bad_signature");
  if (challenge.signatures.length === 0) throw bad();
  const account = (await loadAccount(challenge.claimant)) ?? {
    signers: [{ key: challenge.claimant, weight: 1, type: "ed25519_public_key" }],
    medThreshold: 0,
  };
  const candidates = account.signers.filter(
    (s) => s.type === "ed25519_public_key" && s.weight > 0 && StrKey.isValidEd25519PublicKey(s.key),
  );
  const used = new Set<string>();
  let weight = 0;
  for (const sig of challenge.signatures) {
    const signer = candidates.find((s) => {
      if (used.has(s.key)) return false;
      try {
        return Keypair.fromPublicKey(s.key).verify(challenge.hash, sig);
      } catch {
        return false;
      }
    });
    if (!signer) throw bad();
    used.add(signer.key);
    weight += signer.weight;
  }
  if (weight < account.medThreshold) throw bad();
}
