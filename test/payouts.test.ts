import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parsePayouts, usdcToStroops } from "../scripts/lib/payouts.mjs";

const A = "GDHPCIS65DNQGRRJ6FC4SGXWD5YGZWSXY76Q4HFD6724QOI2WXLUQB7J";
const B = "GDY3NCCBD5RD2M3EK7HXNCT2BPACLECGFWWZPZLUTF2KDZ3S3NZ36GJL";
const file = (...rows: string[]) => ["stellar_address,usdc", ...rows].join("\n") + "\n";

describe("payout file", () => {
  it("reads amounts as stroops", () => {
    expect([usdcToStroops("1", "x"), usdcToStroops("0.0000001", "x"), usdcToStroops("12150.6922427", "x")]).toEqual([10_000_000n, 1n, 121_506_922_427n]);
    const r = parsePayouts(file(`${B},2.5`, `${A},0.0107449`));
    expect(r.payees).toEqual([{ address: A, payout_usdc: "107449" }, { address: B, payout_usdc: "25000000" }]);
    expect(r.total).toBe(25_107_449n);
  });

  it("refuses anything it does not understand", () => {
    for (const bad of [file(`${A},0`), file(`${A},1.12345678`), file(`${A},-1`), file(`${A},1e3`), file(`${A},1,2`), file(`${A},1`, `${A},2`), file(`${A.slice(0, 55)}A,1`), file("CCFAGINF6GMNNPIHXDIUM6KOSDMTKIU5J67O5Y75MGOJAYVOVHYUP5ZB,1"), `address,usdc\n${A},1\n`, file()]) {
      expect(() => parsePayouts(bad)).toThrow();
    }
  });

  it("the file in the repository loads", () => {
    const r = parsePayouts(readFileSync(new URL("../payouts/payouts.csv", import.meta.url), "utf8"));
    expect(r.payees.length).toBeGreaterThan(0);
  });
});
