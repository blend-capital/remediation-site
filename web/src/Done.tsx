import { doneView } from "./done-status";

export function Done() {
  if (doneView(window.location.search) === "declined") {
    return (
      <section className="card" data-testid="done-declined">
        <h1>Your check was not approved</h1>
        <p>
          Didit declines checks when it detects a VPN or proxy or cannot
          determine your location from your IP address. Other issues can also
          cause a decline.
        </p>
        <p>
          <strong>What to do:</strong> Turn off any VPN or proxy and sign again
          with the same address on a direct connection.
        </p>
        <a className="button" href="/" data-testid="done-retry">
          Sign again
        </a>
        <p>
          If you think the result is a mistake, contact us using the details at
          the bottom of this page and a person will look at it.
        </p>
      </section>
    );
  }
  return (
    <section className="card" data-testid="done-default">
      <h1>Verification submitted</h1>
      <p>
        Once it is reviewed, cleared addresses go on the list for the next
        payout round. To check your status, sign again with the same address.
      </p>
      <a className="button" href="/">
        Check status
      </a>
    </section>
  );
}
