import { useState } from "react";
import { Claim } from "./Claim";
import { Done } from "./Done";
import { FALLBACK_EMAIL, Layout } from "./Layout";
import { Privacy } from "./Privacy";

type Page = "start" | "done" | "privacy" | "not-found";

function pageFor(pathname: string): Page {
  const path = pathname
    .toLowerCase()
    .replace(/\/+$/, "")
    .replace(/\.html$/, "");
  if (path === "" || path === "/index") return "start";
  if (path === "/done") return "done";
  if (path === "/privacy") return "privacy";
  return "not-found";
}

export function App() {
  // API answers replace the fallback with the configured address.
  const [contactEmail, setContactEmail] = useState(FALLBACK_EMAIL);
  const page = pageFor(window.location.pathname);
  return (
    <Layout contactEmail={contactEmail}>
      {page === "privacy" ? <Privacy contactEmail={contactEmail} /> : null}
      {page === "done" ? <Done /> : null}
      {page === "start" ? <Claim onContactEmail={setContactEmail} /> : null}
      {page === "not-found" ? (
        <section className="card">
          <h1>Page not found</h1>
          <p>
            <a href="/">Go to the start page</a> or read the{" "}
            <a href="/privacy">privacy notice</a>.
          </p>
        </section>
      ) : null}
    </Layout>
  );
}
