// The identity check provider sends people back to /done with ?status=... in the address.
// Anyone can type that address, so the value only picks which advice to show: it decides
// nothing and unlocks nothing. The real status comes from signing again.
type DoneView = "declined" | "default";

export function doneView(search: string): DoneView {
  const status = new URLSearchParams(search).get("status");
  return status !== null && status.trim().toLowerCase() === "declined"
    ? "declined"
    : "default";
}
