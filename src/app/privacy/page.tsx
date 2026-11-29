import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";

export const metadata: Metadata = { title: "Privacy" };

// Template privacy policy. Fill in the bracketed parts and have a lawyer review it before taking payments.
export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy policy" updated="November 29, 2026">
      <p>This policy explains what Launch Agent, run by [Company name], collects and how it is used.</p>

      <h2>What we collect</h2>
      <ul>
        <li>Account details: your name, email and a scrambled version of your password.</li>
        <li>What you put in your workspace: launch details, plans, drafts, contacts you add, images and notes.</li>
        <li>Connections to your tools. Their keys and tokens are encrypted before they are stored.</li>
        <li>Usage: activity logs and how many Claude actions your workspace uses.</li>
        <li>Billing details are collected by Stripe. We only see your plan and payment status.</li>
      </ul>

      <h2>How we use it</h2>
      <ul>
        <li>To run Launch Agent: plan launches, write drafts, and send what you approve.</li>
        <li>To bill you, keep the service secure, and help when you contact us.</li>
        <li>We do not sell personal data and we do not show ads.</li>
      </ul>

      <h2>Who else handles it</h2>
      <ul>
        <li>Anthropic, whose Claude models write and plan for you.</li>
        <li>Our hosting and database providers, which run the app and store your data.</li>
        <li>Stripe, for payments.</li>
        <li>The tools you connect, such as Gmail, Postiz or Slack, when you ask Launch Agent to act in them.</li>
      </ul>

      <h2>Contacts you add</h2>
      <p>
        You are responsible for having the right to contact the people you add. We use their details only to write and send the messages you
        approve, and never email anyone on your do not contact list.
      </p>

      <h2>Keeping and deleting data</h2>
      <p>
        We keep your data while your account is open. You can delete launches, contacts and images any time. To delete your account and everything
        in it, email [contact email].
      </p>

      <h2>Your rights</h2>
      <p>You can ask to see, correct, export or delete your personal data. Email [contact email] and we will reply within 30 days.</p>

      <h2>Changes and contact</h2>
      <p>If this policy changes in a way that matters, we will tell you before it takes effect. Questions: [contact email].</p>
    </LegalPage>
  );
}
