import type { AccountSigners, LoadAccount } from "./challenge";

export class HorizonError extends Error {}

export function horizonLoader(horizonUrl: string, fetchFn: typeof fetch = fetch): LoadAccount {
  return async (address: string): Promise<AccountSigners | null> => {
    let res: Response;
    try {
      res = await fetchFn(`${horizonUrl.replace(/\/+$/, "")}/accounts/${address}`, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw new HorizonError("horizon unreachable");
    }
    if (res.status === 404) return null;
    if (!res.ok) throw new HorizonError(`horizon status ${res.status}`);
    let body: any;
    try {
      body = await res.json();
    } catch {
      throw new HorizonError("horizon answer is not JSON");
    }
    const medThreshold = body?.thresholds?.med_threshold;
    if (!Array.isArray(body?.signers) || !Number.isInteger(medThreshold) || body?.account_id !== address) {
      throw new HorizonError("horizon answer has no signers or thresholds");
    }
    return {
      medThreshold,
      signers: body.signers.map((s: any) => ({ key: String(s.key), weight: Number(s.weight), type: String(s.type) })),
    };
  };
}
