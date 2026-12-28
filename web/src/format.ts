const DECIMALS = 7;
const SCALE = 10n ** BigInt(DECIMALS);

/**
 * Format an integer stroop string (7 decimals) for display, with BigInt only.
 * Trailing zeros are dropped down to two decimals. Returns undefined when the
 * input is not a non-negative integer string.
 */
export function formatStroops(stroops: string): string | undefined {
  if (!/^\d+$/.test(stroops)) return undefined;
  const value = BigInt(stroops);
  const whole = (value / SCALE)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  let frac = (value % SCALE).toString().padStart(DECIMALS, "0");
  frac = frac.replace(/0+$/, "").padEnd(2, "0");
  return `${whole}.${frac}`;
}

/** Loose shape check for a typed address. The server decides what is valid. */
export function looksLikeAddress(value: string): boolean {
  return /^[A-Z2-7]{56}$/.test(value);
}

/** A Didit link is followed only if it is https or a path on this site. */
export function safeRedirectUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url, window.location.origin);
    if (
      parsed.protocol === "https:" ||
      parsed.origin === window.location.origin
    ) {
      return parsed.href;
    }
  } catch {
    // fall through
  }
  return undefined;
}
