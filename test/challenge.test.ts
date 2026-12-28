import { Account, Keypair, Memo, Networks, Operation, Transaction, TransactionBuilder } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { buildChallenge, ChallengeError, readChallenge, verifyClaimant, type AccountSigners, type LoadAccount } from "../server/challenge";
import { horizonLoader } from "../server/horizon";
import { cfg, serverKey } from "./helpers";

const NOW = Date.UTC(2026, 11, 17, 12, 0, 0);
const noAccount: LoadAccount = async () => null;

function sign(xdr: string, ...keys: Keypair[]): string {
  const tx = TransactionBuilder.fromXDR(xdr, cfg.networkPassphrase) as Transaction;
  tx.sign(...keys);
  return tx.toXDR();
}

async function code(fn: () => unknown): Promise<string> {
  try {
    await fn();
  } catch (e) {
    if (e instanceof ChallengeError) return e.code;
    throw e;
  }
  return "ok";
}

/** The full check as /api/verify runs it. */
async function check(xdr: string, load: LoadAccount = noAccount, now = NOW + 1000): Promise<string> {
  return code(async () => verifyClaimant(readChallenge(cfg, xdr, now), load));
}

const account = (signers: [string, number][], medThreshold: number): AccountSigners => ({
  medThreshold,
  signers: signers.map(([key, weight]) => ({ key, weight, type: "ed25519_public_key" })),
});

describe("challenge", () => {
  const claimant = Keypair.random();

  it("has the agreed shape", () => {
    const c = buildChallenge(cfg, claimant.publicKey(), NOW);
    expect(c.network_passphrase).toBe(Networks.PUBLIC);
    expect(c.expires_at).toBe(new Date(NOW + 900_000).toISOString());
    const tx = TransactionBuilder.fromXDR(c.xdr, Networks.PUBLIC) as Transaction;
    expect(tx.source).toBe(serverKey.publicKey());
    expect(tx.sequence).toBe("0");
    expect(tx.operations).toHaveLength(2);
    const [op1, op2] = tx.operations as any[];
    expect([op1.type, op1.source, op1.name]).toEqual(["manageData", claimant.publicKey(), "remediation.blend.capital auth"]);
    expect(atob(new TextDecoder().decode(op1.value))).toHaveLength(48);
    expect([op2.type, op2.source, op2.name]).toEqual(["manageData", serverKey.publicKey(), "web_auth_domain"]);
    expect(new TextDecoder().decode(op2.value)).toBe("remediation.blend.capital");
    expect(tx.signatures).toHaveLength(1);
  });

  it("accepts a challenge signed by the claimant", async () => {
    const { xdr } = buildChallenge(cfg, claimant.publicKey(), NOW);
    const parsed = readChallenge(cfg, sign(xdr, claimant), NOW + 1000);
    expect(parsed.claimant).toBe(claimant.publicKey());
    expect(await check(sign(xdr, claimant))).toBe("ok");
  });

  it("rejects an unsigned challenge and garbage", async () => {
    const { xdr } = buildChallenge(cfg, claimant.publicKey(), NOW);
    expect(await check(xdr)).toBe("bad_signature");
    expect(await check("not xdr")).toBe("invalid_challenge");
    expect(await check("")).toBe("invalid_challenge");
    expect(await code(() => readChallenge(cfg, undefined, NOW))).toBe("invalid_challenge");
  });

  it("rejects an expired challenge", async () => {
    const { xdr } = buildChallenge(cfg, claimant.publicKey(), NOW);
    expect(await check(sign(xdr, claimant), noAccount, NOW + 900_000)).toBe("ok");
    expect(await check(sign(xdr, claimant), noAccount, NOW + 901_000)).toBe("expired");
  });

  it("rejects a challenge for another network", async () => {
    const testnet = { ...cfg, networkPassphrase: Networks.TESTNET };
    const { xdr } = buildChallenge(testnet, claimant.publicKey(), NOW);
    const tx = TransactionBuilder.fromXDR(xdr, Networks.TESTNET) as Transaction;
    tx.sign(claimant);
    expect(await check(tx.toXDR())).toBe("invalid_challenge");
  });

  it("rejects a challenge the server did not sign", async () => {
    const other = Keypair.random();
    const { xdr } = buildChallenge({ ...cfg, signingSecret: other.secret() }, claimant.publicKey(), NOW);
    expect(await check(sign(xdr, claimant))).toBe("invalid_challenge");
  });

  /** A transaction the server key signed, built by hand, to prove the shape check does not rest on the signature alone. */
  function forged(build: (b: TransactionBuilder, nonce: string) => void, opts: { seq?: string; ttl?: number; fee?: string } = {}): string {
    const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(48))));
    const min = Math.floor(NOW / 1000);
    const b = new TransactionBuilder(new Account(serverKey.publicKey(), opts.seq ?? "-1"), {
      fee: opts.fee ?? "200",
      networkPassphrase: cfg.networkPassphrase,
      timebounds: { minTime: min, maxTime: min + (opts.ttl ?? 900) },
    });
    build(b, nonce);
    const tx = b.build();
    tx.sign(serverKey, claimant);
    return tx.toXDR();
  }
  const op1 = (nonce: string, over: Record<string, unknown> = {}) =>
    Operation.manageData({ source: claimant.publicKey(), name: `${cfg.homeDomain} auth`, value: nonce, ...over } as any);
  const op2 = (over: Record<string, unknown> = {}) =>
    Operation.manageData({ source: serverKey.publicKey(), name: "web_auth_domain", value: cfg.homeDomain, ...over } as any);

  it("accepts the hand-built transaction when it is exactly the shape", async () => {
    expect(await check(forged((b, n) => b.addOperation(op1(n)).addOperation(op2())))).toBe("ok");
  });

  it.each<[string, () => string]>([
    ["a payment added", () => forged((b, n) => b.addOperation(op1(n)).addOperation(op2()).addOperation(Operation.bumpSequence({ bumpTo: "5" })))],
    ["operation 2 missing", () => forged((b, n) => b.addOperation(op1(n)))],
    ["operations swapped", () => forged((b, n) => b.addOperation(op2()).addOperation(op1(n)))],
    ["another home domain in the key", () => forged((b, n) => b.addOperation(op1(n, { name: "evil.example auth" })).addOperation(op2()))],
    ["another web_auth_domain", () => forged((b, n) => b.addOperation(op1(n)).addOperation(op2({ value: "evil.example" })))],
    ["operation 2 not from the server", () => forged((b, n) => b.addOperation(op1(n)).addOperation(op2({ source: claimant.publicKey() })))],
    ["a short nonce", () => forged((b) => b.addOperation(op1("c2hvcnQ=")).addOperation(op2()))],
    ["a nonzero sequence number", () => forged((b, n) => b.addOperation(op1(n)).addOperation(op2()), { seq: "41" })],
    ["a longer validity", () => forged((b, n) => b.addOperation(op1(n)).addOperation(op2()), { ttl: 86400 })],
    ["another fee", () => forged((b, n) => b.addOperation(op1(n)).addOperation(op2()), { fee: "1000" })],
    ["a memo", () => forged((b, n) => b.addOperation(op1(n)).addOperation(op2()).addMemo(Memo.text("x")))],
  ])("rejects a server-signed transaction with %s", async (_name, make) => {
    expect(await check(make())).toBe("invalid_challenge");
  });

  it("rejects an operation tampered with after the server signed", async () => {
    const mallory = Keypair.random();
    const { xdr } = buildChallenge(cfg, claimant.publicKey(), NOW);
    const tx = TransactionBuilder.fromXDR(xdr, cfg.networkPassphrase) as Transaction;
    const nonce = new TextDecoder().decode((tx.operations[0] as any).value);
    // same challenge with the claimant swapped, carrying the server's original signature
    const min = Number(tx.timeBounds!.minTime);
    const swapped = new TransactionBuilder(new Account(serverKey.publicKey(), "-1"), {
      fee: "200",
      networkPassphrase: cfg.networkPassphrase,
      timebounds: { minTime: min, maxTime: min + 900 },
    })
      .addOperation(Operation.manageData({ source: mallory.publicKey(), name: `${cfg.homeDomain} auth`, value: nonce }))
      .addOperation(op2())
      .build();
    swapped.signatures.push(tx.signatures[0]);
    swapped.sign(mallory);
    expect(await check(swapped.toXDR())).toBe("invalid_challenge");
  });

  it("rejects the wrong signer", async () => {
    const { xdr } = buildChallenge(cfg, claimant.publicKey(), NOW);
    expect(await check(sign(xdr, Keypair.random()))).toBe("bad_signature");
    // a valid signature plus one from a stranger
    expect(await check(sign(xdr, claimant, Keypair.random()))).toBe("bad_signature");
    // the server's signature twice is not a claimant signature
    expect(await check(sign(xdr, serverKey))).toBe("invalid_challenge");
  });

  it("rejects a master key with weight 0 or below the medium threshold", async () => {
    const { xdr } = buildChallenge(cfg, claimant.publicKey(), NOW);
    const signed = sign(xdr, claimant);
    expect(await check(signed, async () => account([[claimant.publicKey(), 1]], 0))).toBe("ok");
    expect(await check(signed, async () => account([[claimant.publicKey(), 0], [Keypair.random().publicKey(), 1]], 0))).toBe("bad_signature");
    expect(await check(signed, async () => account([[claimant.publicKey(), 1], [Keypair.random().publicKey(), 1]], 2))).toBe("bad_signature");
  });

  it("multisig: at the threshold passes, below it fails", async () => {
    const a = Keypair.random();
    const b = Keypair.random();
    const c = Keypair.random();
    const load: LoadAccount = async () => account([[claimant.publicKey(), 0], [a.publicKey(), 1], [b.publicKey(), 1], [c.publicKey(), 1]], 2);
    const { xdr } = buildChallenge(cfg, claimant.publicKey(), NOW);
    expect(await check(sign(xdr, a, b), load)).toBe("ok");
    expect(await check(sign(xdr, a, b, c), load)).toBe("ok");
    expect(await check(sign(xdr, a), load)).toBe("bad_signature");
    // the same signer twice counts once
    const twice = TransactionBuilder.fromXDR(sign(xdr, a), cfg.networkPassphrase) as Transaction;
    twice.signatures.push(twice.signatures[1]);
    expect(await check(twice.toXDR(), load)).toBe("bad_signature");
  });

  it("multisig: reads signers and the medium threshold from Horizon, Ed25519 signers only", async () => {
    const a = Keypair.random();
    const b = Keypair.random();
    let asked = "";
    const stub = (async (url: string) => {
      asked = String(url);
      return new Response(
        JSON.stringify({
          account_id: claimant.publicKey(),
          thresholds: { low_threshold: 1, med_threshold: 3, high_threshold: 5 },
          signers: [
            { key: claimant.publicKey(), weight: 0, type: "ed25519_public_key" },
            { key: a.publicKey(), weight: 2, type: "ed25519_public_key" },
            { key: b.publicKey(), weight: 1, type: "ed25519_public_key" },
            { key: "XBU2RRGLXH3E5CQHTD3ODLDF2BWDCYUSSBLLZ5GNW7JXHDIYKXZWHOO4", weight: 10, type: "sha256_hash" },
            { key: "TBU2RRGLXH3E5CQHTD3ODLDF2BWDCYUSSBLLZ5GNW7JXHDIYKXZWHXL7", weight: 10, type: "preauth_tx" },
          ],
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;
    const load = horizonLoader("https://horizon.example/", stub);
    const { xdr } = buildChallenge(cfg, claimant.publicKey(), NOW);
    expect(await check(sign(xdr, a, b), load)).toBe("ok");
    expect(asked).toBe(`https://horizon.example/accounts/${claimant.publicKey()}`);
    expect(await check(sign(xdr, a), load)).toBe("bad_signature");
    expect(await check(sign(xdr, claimant), load)).toBe("bad_signature");
  });

  it("Horizon: 404 means an account that is its own signer; an error is not a pass", async () => {
    const { xdr } = buildChallenge(cfg, claimant.publicKey(), NOW);
    const notFound = horizonLoader("https://h.example", (async () => new Response("{}", { status: 404 })) as unknown as typeof fetch);
    expect(await check(sign(xdr, claimant), notFound)).toBe("ok");
    const down = horizonLoader("https://h.example", (async () => new Response("oops", { status: 503 })) as unknown as typeof fetch);
    await expect(check(sign(xdr, claimant), down)).rejects.toThrow(/horizon status 503/);
  });

});
