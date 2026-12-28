import { StrKey } from "@stellar/stellar-sdk";
import type { Db } from "./env";

export interface Payee {
  address: string;
  payout_usdc: string;
}

export const isAccountAddress = (a: unknown): a is string => typeof a === "string" && StrKey.isValidEd25519PublicKey(a);
export const isContractAddress = (a: unknown): a is string => typeof a === "string" && StrKey.isValidContract(a);

export function getPayee(db: Db, address: string): Promise<Payee | null> {
  return db.prepare("SELECT address, payout_usdc FROM payees WHERE address = ?").bind(address).first<Payee>();
}
