import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";

export const metadata: Metadata = { title: "Terms" };

// Template terms. Fill in the bracketed parts and have a lawyer review them before taking payments.
export default function TermsPage() {
  return (
    <LegalPage title="Terms of service" updated="November 29, 2026">
      <p>
        These terms cover your use of Launch Agent, run by [Company name] (&quot;we&quot;, &quot;us&quot;). By creating an account you agree to them.
      </p>

      <h2>Your account</h2>
      <ul>
        <li>You must be at least 18 and give accurate details when you sign up.</li>
        <li>You are responsible for your workspace, your password, and what your teammates do in it.</li>
      </ul>

      <h2>Your content and connected tools</h2>
      <ul>
        <li>You own what you put into Launch Agent: launch details, contacts, images and drafts.</li>
        <li>You let us store and process it to run the service, including sending it to Claude to write and plan for you.</li>
        <li>
          When you connect a tool such as Gmail, Postiz or Slack, you allow Launch Agent to act in it for you. Posts and messages go out when you
          approve them, or automatically for tools you set to send on their own.
        </li>
        <li>You are responsible for everything that goes out from your workspace.</li>
      </ul>

      <h2>Sending messages</h2>
      <ul>
        <li>Only email or message people who agreed to hear from you or whom the law allows you to contact.</li>
        <li>Follow anti spam and privacy laws where you and your recipients are, and the rules of every platform you post to.</li>
        <li>No spam, harassment, misleading claims, or illegal content. We may stop sending from workspaces that break these rules.</li>
      </ul>

      <h2>Writing by Claude</h2>
      <p>
        Claude, an AI model made by Anthropic, writes drafts, plans and answers. It can make mistakes. Read what it writes before you approve it.
      </p>

      <h2>Plans and payment</h2>
      <ul>
        <li>Prices and limits are on the Billing page. Paid plans renew each month or year until you cancel.</li>
        <li>Cancel any time in Manage billing. You keep your plan until the end of the period you paid for.</li>
        <li>We do not refund partial periods, except where the law requires it.</li>
        <li>We will tell you at least 30 days before a price change affects you.</li>
        <li>Payments are handled by Stripe. We never see or store your full card number.</li>
      </ul>

      <h2>Ending or pausing your account</h2>
      <p>You can stop using Launch Agent at any time. We may suspend or close accounts that break these terms or put others at risk.</p>

      <h2>No guarantees</h2>
      <p>
        Launch Agent is provided as it is. We do not promise any result from a launch. As far as the law allows, our total liability to you is limited
        to what you paid us in the 12 months before the claim.
      </p>

      <h2>Changes</h2>
      <p>We may update these terms. If a change matters, we will tell you by email or in the app before it takes effect.</p>

      <h2>Law and contact</h2>
      <p>These terms are governed by the laws of [Thailand]. Questions: [contact email].</p>
    </LegalPage>
  );
}
