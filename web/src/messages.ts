import type { ApiErrorCode } from "./api";

export interface Problem {
  title: string;
  text: string;
  /** The wallet's own error text, when there is one. */
  detail?: string;
  /** True when starting over with a new challenge is the way forward. */
  retry: boolean;
}

export function problemFor(code: ApiErrorCode): Problem {
  switch (code) {
    case "invalid_address":
      return {
        title: "Not a valid address",
        text: "Enter a Stellar account address. It starts with G and has 56 characters.",
        retry: false,
      };
    case "invalid_challenge":
      return {
        title: "Challenge not accepted",
        text: "The signed transaction is not the challenge this site issued. Sign the challenge exactly as shown, without changing it, and try again.",
        retry: true,
      };
    case "expired":
      return {
        title: "Challenge expired",
        text: "The challenge is no longer valid. Get a new one and sign it.",
        retry: true,
      };
    case "bad_signature":
      return {
        title: "Signature not accepted",
        text: "The challenge was not signed by this address, or the signatures do not reach the medium threshold of the account. Sign with the keys of this address and try again.",
        retry: true,
      };
    case "didit_unavailable":
      return {
        title: "Identity check unavailable",
        text: "Your signature was accepted, but the identity check could not be started. Try again in a few minutes.",
        retry: true,
      };
    case "horizon_unavailable":
      return {
        title: "Could not check the account",
        text: "The Stellar network could not be reached to check the signers of this address. Try again in a few minutes.",
        retry: true,
      };
    case "network":
      return {
        title: "No connection",
        text: "The site could not be reached. Check your connection and try again.",
        retry: true,
      };
    default:
      return {
        title: "Something went wrong",
        text: "The request failed. Try again in a few minutes.",
        retry: true,
      };
  }
}
