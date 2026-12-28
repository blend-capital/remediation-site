// Dev-only mock of the backend, loaded only when VITE_API_MOCK=1.
// Pick behaviour with query parameters on the page URL:
//   ?state=verification_required|under_review|cleared|needs_review   (verify answer)
//   ?error=invalid_challenge|expired|bad_signature|not_payable|didit_unavailable  (verify error)
//   ?challenge_error=invalid_address|not_payable
//   ?declined=1           (an earlier check was declined)
//   ?payable=0            (entitlement answers "not payable")
//   ?ttl=20               (challenge lifetime in seconds, default 900)
import {
  ApiError,
  type Api,
  type ApiErrorCode,
  type VerifyState,
} from "../api";

const CONTACT = "remediation@example.org";
const PASSPHRASE = "Test SDF Network ; September 2015";
const ADDRESS_RE = /^G[A-Z2-7]{55}$/;
// Not a real transaction: a recognisable placeholder of realistic length.
const FAKE_XDR =
  "AAAAAgAAAABtb2NrLWNoYWxsZW5nZS1ub3QtYS1yZWFsLXRyYW5zYWN0aW9uAAAAyAAAAAAAAAAAAAAAAQAAAABnYXZlAAAAAGdhd" +
  "mYAAAAAAAAAAgAAAAEAAAAAbW9jay1jbGFpbWFudC1hY2NvdW50LXBsYWNlaG9sZGVyLTAwMDAAAAAKAAAAG3JlbWVkaWF0aW9uLm" +
  "JsZW5kLmNhcGl0YWwgYXV0aAAAAAABAAAAQG1vY2stbm9uY2UtbW9jay1ub25jZS1tb2NrLW5vbmNlLW1vY2stbm9uY2UtbW9jay1" +
  "ub25jZS1tb2NrLW5vbmNlAAAAAAAAAAE=";

const params = () => new URLSearchParams(window.location.search);
const delay = () => new Promise((r) => setTimeout(r, 300));

let lastAddress = "GMOCK";

export const mockApi: Api = {
  async entitlement(address) {
    await delay();
    if (!ADDRESS_RE.test(address)) throw new ApiError("invalid_address");
    if (params().get("payable") === "0") {
      return { address, payable: false, contact_email: CONTACT };
    }
    return {
      address,
      payable: true,
      payout_usdc: "12345678901",
      contact_email: CONTACT,
    };
  },

  async challenge(address) {
    await delay();
    const err = params().get("challenge_error");
    if (err) throw new ApiError(err as ApiErrorCode);
    if (!ADDRESS_RE.test(address)) throw new ApiError("invalid_address");
    lastAddress = address;
    const ttl = Number(params().get("ttl") ?? "900");
    return {
      xdr: FAKE_XDR,
      network_passphrase: PASSPHRASE,
      expires_at: new Date(Date.now() + ttl * 1000).toISOString(),
    };
  },

  async verify(xdr) {
    await delay();
    const err = params().get("error");
    if (err) throw new ApiError(err as ApiErrorCode);
    if (xdr.trim() === "") throw new ApiError("invalid_challenge");
    const state = (params().get("state") ??
      "verification_required") as VerifyState;
    return {
      address: lastAddress,
      state,
      ...(state === "verification_required"
        ? { didit_url: "/mock-didit?session=mock-1" }
        : {}),
      ...(params().get("declined") === "1" ? { previous_declined: true } : {}),
      contact_email: CONTACT,
    };
  },
};
