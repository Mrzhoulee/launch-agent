import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";
import { SupportLink } from "@/components/support-link";

export const metadata: Metadata = { title: "Terms" };

export default function TermsPage() {
  return (
    <LegalPage title="Terms of service" updated="December 28, 2026">
      <p>
        These terms cover your use of Ignita, run by Otto Tan (&quot;we&quot;, &quot;us&quot;). By creating an account you agree to them.
      </p>

      <h2>Your account</h2>
      <ul>
        <li>You must be at least 18 and give accurate details when you sign up.</li>
        <li>You are responsible for your workspace, your password, and what your teammates do in it.</li>
      </ul>

      <h2>Your content and connected tools</h2>
      <ul>
        <li>You own what you put into Ignita: launch details, contacts, images and drafts.</li>
        <li>You let us store and process it to run the service, including sending it to Claude to write and plan for you.</li>
        <li>
          When you connect a tool such as Gmail, Postiz or Slack, you allow Ignita to act in it for you. Posts and messages go out when you
          approve them, or automatically for tools you set to send on their own.
        </li>
        <li>You are responsible for everything that goes out from your workspace.</li>
        <li>
          Posts also follow the rules of the site they go to. If you connect YouTube, you agree to the{" "}
          <a href="https://www.youtube.com/t/terms" className="underline underline-offset-4">
            YouTube Terms of Service
          </a>
          .
        </li>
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
      <p>You can stop using Ignita at any time. We may suspend or close accounts that break these terms or put others at risk.</p>

      <h2>No guarantees</h2>
      <p>
        Ignita is provided as it is. We do not promise any result from a launch. As far as the law allows, our total liability to you is limited
        to what you paid us in the 12 months before the claim.
      </p>

      <h2>Changes</h2>
      <p>We may update these terms. If a change matters, we will tell you by email or in the app before it takes effect.</p>

      <h2>Law and contact</h2>
      <p>These terms are governed by the laws of Thailand. Questions: <SupportLink />.</p>
    </LegalPage>
  );
}
