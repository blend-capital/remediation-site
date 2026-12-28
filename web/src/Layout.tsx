import type { ReactNode } from "react";

export function Mail({ email }: { email: string }) {
  return <a href={`mailto:${email}`}>{email}</a>;
}

// Didit asks its customers to link both documents before a check starts.
export const DIDIT_NOTICE_URL =
  "https://didit.me/terms/verification-privacy-notice/";
export const DIDIT_TERMS_URL = "https://didit.me/terms/identity-verification/";
// Shown until an API answer supplies the address.
export const FALLBACK_EMAIL = "admin@zenithprotocols.com";
// The Blend community Discord, for general questions.
export const DISCORD_URL = "https://discord.com/invite/a6CDBQQcjW";

export function Ext({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

export function Layout({
  contactEmail,
  children,
}: {
  contactEmail: string;
  children: ReactNode;
}) {
  return (
    <div className="page">
      <header className="header">
        <a className="brand" href="/">
          <img src="/icons/blend_logo.svg" alt="Blend" width="42" height="42" />
          <span className="brand-name">Remediation</span>
        </a>
      </header>

      <main>{children}</main>

      <footer className="footer">
        <p>
          Questions or help: ask in the{" "}
          <Ext href={DISCORD_URL}>Blend Discord</Ext> or write to{" "}
          <Mail email={contactEmail} />. Never send identity documents by email
          or Discord.
        </p>
        <p>
          <a href="/privacy">Privacy notice</a>
        </p>
      </footer>
    </div>
  );
}
