import {
  DIDIT_NOTICE_URL,
  DIDIT_TERMS_URL,
  DISCORD_URL,
  Ext,
  Mail,
} from "./Layout";

const DIDIT_PROVIDERS_URL = "https://didit.me/terms/sub-processors/";

// Change the date whenever the text below changes.
const DATE = "23 December 2026";
const ENTITY_ADDRESS = "104 Elmwood Street, Plainview, NY 11803, United States";

export function Privacy({ contactEmail }: { contactEmail: string }) {
  const contact = <Mail email={contactEmail} />;
  return (
    <section className="card prose">
      <h1>Privacy notice</h1>
      <p className="muted small">Last updated: {DATE}</p>

      <p>
        This notice explains what happens to your personal data when you use
        this site to verify your address for a Blend remediation payout. In
        short:
      </p>
      <ul>
        <li>
          You prove that you control your address, then pass an identity
          document, eligibility and sanctions check before any payment.
        </li>
        <li>
          The check is run by Didit. You give your document to Didit, not to
          this site. No selfie is taken and no face recognition is used.
        </li>
        <li>
          This site saves your address, payout, the reference of your check, its
          status and dates. It saves no copy of your document.
        </li>
        <li>
          We use the results to pay the right person lawfully, prevent fraud,
          answer questions and document the payments for audit.
        </li>
      </ul>

      <h2>1. Who is responsible</h2>
      <p>
        Zenith Protocols Inc., a Delaware corporation, {ENTITY_ADDRESS} ("we",
        "us") is the controller of the personal data described here. For any
        question or request, write to {contact}.
      </p>
      <p>
        For general questions you can also ask in the{" "}
        <Ext href={DISCORD_URL}>Blend Discord</Ext>. Discord is a public,
        separate service with its own privacy policy: do not post identity
        documents or other personal details there, and send requests about your
        data by email.
      </p>

      <h2>2. What data we process</h2>
      <h3>When you look up an address</h3>
      <ul>
        <li>
          The Stellar address you enter or connect, which we use to look up its
          payout. Anyone can look up any address.
        </li>
        <li>
          Your IP address and basic request data, which our hosting provider
          processes to deliver and protect the site.
        </li>
        <li>
          Your browser may remember which wallet you connected. That stays in
          your browser.
        </li>
      </ul>
      <p>
        The pages of this site set no tracking cookies and use no analytics or
        advertising.
      </p>
      <h3>When you sign</h3>
      <ul>
        <li>
          The challenge you sign. We check the signature against your account's
          public signers and do not save the signed challenge.
        </li>
        <li>
          <strong>
            If your address still needs an identity check, signing starts one:
            we send your public Stellar address to Didit as the reference of the
            check.
          </strong>{" "}
          Didit uses it to link your attempts to the address.
        </li>
      </ul>
      <h3>In the identity check, run by Didit</h3>
      <ul>
        <li>
          Images of your identity document and the details on it, such as your
          name, date of birth, nationality, document number, issuing country,
          expiry date and, if shown, your address. The images include the photo
          printed on the document. Didit checks the document for signs that it
          is forged or altered.
        </li>
        <li>
          Your IP address, approximate location derived from it, whether a VPN
          or proxy is in use, and browser and device data.
        </li>
        <li>
          Your answers to a short declaration: the country and region where you
          live, whether you claim for yourself, and whether you are in a
          sanctioned place, on a sanctions list, or a member or related party of
          the teams behind the remediation.
        </li>
        <li>
          The result of screening your name, date of birth and nationality
          against the lists described in section 3.
        </li>
        <li>The notes and decision of any manual review.</li>
      </ul>
      <p>
        <strong>No face recognition.</strong> The check takes no selfie or video
        of you, does not compare your face with your document and does not
        search for your face in other records.
      </p>
      <h3>What this site receives and what it saves</h3>
      <p>
        Didit sends our server the result of your check. That message can
        contain details from your document, such as your name, and temporary
        links to the evidence. Our server reads the status and the address from
        it and saves only the following:
      </p>
      <ul>
        <li>your Stellar address and the payout calculated for it;</li>
        <li>the reference of your identity check and its status;</li>
        <li>
          the number of declined checks, and the dates of the last change and of
          clearance.
        </li>
      </ul>
      <p>
        The rest of the message is not saved. We also keep what you write to us,
        if you contact us.
      </p>

      <h2>3. Data that does not come from you</h2>
      <ul>
        <li>
          <strong>The Stellar ledger.</strong> Your address and payout come from
          public ledger data about positions at the time of the incident. The
          calculation is published. We also read your account's public signers
          from a public Stellar ledger service to check your signature.
        </li>
        <li>
          <strong>Screening lists.</strong> Didit compares your details with
          sanctions lists, lists of politically exposed persons, other warning
          and enforcement lists, and news reports about serious wrongdoing. We
          also compare your Stellar address with the addresses on the United
          States (OFAC) sanctions list.
        </li>
      </ul>

      <h2>4. Why we use it, and our legal basis</h2>
      <ul>
        <li>
          <strong>
            To confirm that you control the address and to check the identity
            document you present.
          </strong>{" "}
          Our legitimate interest, and that of the other claimants, in paying
          the right person and preventing fraud.
        </li>
        <li>
          <strong>
            To check eligibility and screen against sanctions lists.
          </strong>{" "}
          Our legitimate interest in obeying the sanctions laws and the funding
          conditions that apply to us, and our legal obligation where such a law
          applies to us directly.
        </li>
        <li>
          <strong>
            To make the payout, keep records of it and handle questions or
            claims.
          </strong>{" "}
          Our legitimate interest in being able to show who was cleared and
          paid, and our legal obligations.
        </li>
        <li>
          <strong>To keep the site secure.</strong> Our legitimate interest in
          preventing abuse.
        </li>
      </ul>
      <p>
        Being on a list of politically exposed persons does not by itself stop a
        payout. We do not sell your data or use it for marketing.
      </p>

      <h2>5. How the check is linked to you</h2>
      <p>
        Because no face is compared, the check is linked to you in other ways:
        you sign with the Stellar address, you present a genuine identity
        document, you declare that you claim for yourself and that your answers
        are true, and Didit checks your location and device. If these do not fit
        together, a person reviews the check and may ask you for more evidence
        or a new check before the address is paid. If you claim for another
        person or for a company or other entity, the check always goes to a
        person, who will ask for evidence of who the claim is for and of your
        authority to make it.
      </p>

      <h2>6. Do you have to provide the data?</h2>
      <p>
        No law obliges you to. But we cannot pay an address until we know that
        its holder may lawfully be paid. If you do not complete the check, the
        address is not paid. If something prevents you from completing it, such
        as a disability or a document that is not accepted, write to {contact}.
      </p>

      <h2>7. Who receives it</h2>
      <ul>
        <li>
          <strong>Didit</strong> (Didit Identity, Inc., Dover, Delaware, United
          States, and its group company Didit Identity Spain, S.L., Barcelona,
          Spain) runs the identity and sanctions check on our behalf. Didit also
          uses data for purposes of its own, which it describes in its{" "}
          <Ext href={DIDIT_NOTICE_URL}>verification privacy notice</Ext> and{" "}
          <Ext href={DIDIT_TERMS_URL}>end user terms</Ext>.
        </li>
        <li>
          <strong>Our reviewers.</strong> Authorised employees of Zenith
          Protocols Inc. in the United States and the Netherlands can open a
          check at Didit, including the document images, to decide on it or to
          answer your questions.
        </li>
        <li>
          <strong>Cloudflare</strong> hosts this site and its database.
        </li>
        <li>
          <strong>A public Stellar ledger service</strong> receives your address
          when we look up your account's signers.
        </li>
        <li>
          <strong>The organisation that funds these payments,</strong> and its
          authorised representatives. We report to it which addresses were paid
          and give it evidence that each one was screened before payment. It may
          inspect and copy our records of the remediation for audit, which can
          include verification records.
        </li>
        <li>
          <strong>The people who send the payouts</strong> receive the list of
          cleared addresses, amounts and clearance dates, without names.
        </li>
        <li>
          <strong>Authorities, courts and professional advisers,</strong> where
          the law requires it or where needed to establish or defend a legal
          claim.
        </li>
      </ul>

      <h2>8. What is public</h2>
      <p>
        Payouts are made on the Stellar ledger, which is public and permanent.
        Anyone can see that your address was paid, how much and when, and can
        conclude that its holder passed the check. The list of entitlements is
        also public, and anyone can look up an address's payout on this site.
        For an address on the payout list, this site also shows whether there
        is still something to do for it here, so anyone can see when its holder
        has finished the steps on this site, but not the outcome. Your name and
        your identity data are never published. We cannot change or delete what
        is on the ledger.
      </p>

      <h2>9. Where it is handled</h2>
      <p>
        We are based in the United States, and our reviewers work from the
        United States and the Netherlands. Cloudflare hosts this site and its
        database. Didit says it hosts verification data in Ireland and uses{" "}
        <Ext href={DIDIT_PROVIDERS_URL}>other providers</Ext>, some of them
        outside the European Union. Records given to the funder go to the United
        States. Your data is therefore handled outside the country where you
        live. Write to {contact} for information about the safeguards that apply
        to these transfers.
      </p>

      <h2>10. How long we keep it</h2>
      <ul>
        <li>
          <strong>Document images and detailed results at Didit:</strong> while
          your claim is open and until the payments of the remediation are
          complete and recorded. We then delete them from Didit, unless a law,
          an audit or an open claim requires a specific check to be kept longer.
        </li>
        <li>
          <strong>The record of your check on this site</strong> (address,
          payout, check reference, status and dates, without name or document):
          for as long as the remediation can be audited and sanctions rules
          require, which for transaction records under United States rules is 10
          years.
        </li>
        <li>
          <strong>Payouts</strong> (address, amount and date): permanently. They
          are public on the Stellar ledger.
        </li>
        <li>
          <strong>Emails:</strong> until your question is settled and the
          remediation is closed.
        </li>
      </ul>

      <h2>11. Screening after you are cleared</h2>
      <p>
        Sanctions lists change. While the remediation is running, Didit screens
        approved checks again against the lists, and we confirm your status
        before each payout. A new finding can put the payout on hold while a
        person reviews it.
      </p>

      <h2>12. Automated decisions</h2>
      <p>
        Didit's system reads your document, checks that it is genuine and valid,
        checks your location and compares your details with the lists. A
        document that is not accepted, or a connection from a sanctioned place,
        a VPN or proxy, or a connection whose location cannot be determined,
        leads to an automatic decline of that attempt. You can then try again
        from a direct connection. Certain declaration answers and possible list
        matches send the check to a person. A declined or unresolved check means
        no payout until it is resolved. If your checks keep being declined,
        write to us for help. You can always ask for a person to look at a
        result, give your view and contest it by writing to {contact}.
      </p>

      <h2>13. Your rights</h2>
      <p>Depending on where you live, you can ask us to:</p>
      <ul>
        <li>confirm whether we hold data about you and give you a copy;</li>
        <li>correct data that is wrong;</li>
        <li>delete your data, or restrict how we use it;</li>
        <li>
          give you, or another provider, the data you supplied in a portable
          form.
        </li>
      </ul>
      <p>
        <strong>
          You can object at any time to processing based on our legitimate
          interests.
        </strong>{" "}
        Write to {contact} from any email address. We may ask you to sign a new
        challenge with your Stellar address, so that we do not give your data to
        someone else. We answer within one month. Using your rights is free and
        we will not treat you worse for it. If you ask for deletion, we will
        tell you what we can delete, what we must keep and why, and what it
        means for your claim.
      </p>
      <p>
        You can complain to the data protection authority where you live or
        work. In the EU, find it on the{" "}
        <Ext href="https://www.edpb.europa.eu/about-edpb/about-edpb/members_en">
          list of authorities
        </Ext>
        ; in the UK, it is the{" "}
        <Ext href="https://ico.org.uk/make-a-complaint/">ICO</Ext>.
      </p>

      <h2>14. Age</h2>
      <p>
        This site is for people aged 18 or over. If an address belongs to
        someone younger, a parent or guardian should write to {contact} and not
        start the check.
      </p>

      <h2>15. Security</h2>
      <p>
        Connections are encrypted. This site saves no copy of your document.
        Access to checks at Didit is limited to the reviewers named above. If a
        breach is likely to put you at high risk, we will tell you as the law
        requires, on this site if we have no other way to reach you.
      </p>

      <h2>16. Changes</h2>
      <p>
        If we change this notice, we publish the new version here with a new
        date. If the check ever changes to use face data, we will say so here
        and ask for your consent first.
      </p>

      <p>
        <a href="/">Back to the start page</a>
      </p>
    </section>
  );
}
