import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";
import { SupportLink } from "@/components/support-link";

export const metadata: Metadata = { title: "Privacy" };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy policy" updated="December 28, 2026">
      <p>This policy explains what Ignita, run by Otto Tan, collects and how it is used.</p>

      <h2>What we collect</h2>
      <ul>
        <li>Account details: your name, email and a scrambled version of your password.</li>
        <li>What you put in your workspace: launch details, plans, drafts, contacts you add, images and notes.</li>
        <li>Connections to your tools. Their keys and tokens are encrypted before they are stored.</li>
        <li>If you approve drafts from Slack, your Slack member ID, so we know it is you.</li>
        <li>Usage: activity logs, the pages you open in the app, and which Claude features you use, how often and what they cost us.</li>
        <li>Billing details are collected by Stripe. We only see your plan and payment status.</li>
      </ul>

      <h2>How we use it</h2>
      <ul>
        <li>To run Ignita: plan launches, write drafts, and send what you approve.</li>
        <li>To bill you, keep the service secure, and help when you contact us.</li>
        <li>We do not sell personal data and we do not show ads.</li>
      </ul>

      <h2>Who else handles it</h2>
      <ul>
        <li>Anthropic, whose Claude models write and plan for you.</li>
        <li>Our hosting and database providers, which run the app and store your data.</li>
        <li>Stripe, for payments.</li>
        <li>
          Slack, where we get a message when you sign up, start your first launch or start a paid plan. It shows your name, email, company, launch
          name and link.
        </li>
        <li>The tools you connect, such as Gmail, Outlook, Buffer, Slack, HubSpot, Facebook or TikTok, when you ask Ignita to act in them.</li>
        <li>X, which measures our ads through the X Pixel on our website.</li>
      </ul>

      <h2>Ads on X</h2>
      <p>
        We advertise Ignita on X. Our website uses the X Pixel, which lets X record visits and sign ups on ignita.dev so we can measure our ads and
        show them to people likely to be interested. X may set cookies for this. To opt out of interest based ads from X, turn off Personalized
        ads in Ads preferences in your X settings, or use the Digital Advertising Alliance&rsquo;s tool at{" "}
        <a href="https://optout.aboutads.info" className="underline underline-offset-4">
          optout.aboutads.info
        </a>
        .
      </p>

      <h2>Google user data</h2>
      <p>
        If you sign in with Google, Ignita receives only your email address, to create or open your account. When the account is new, it is also in
        the Slack message we get about your sign up. Nothing from the Google tools you connect is sent to our Slack.
      </p>
      <p>If you connect a Google tool, Ignita uses that access only to run your launch:</p>
      <ul>
        <li>
          Gmail: Ignita reads messages from other people that reached your inbox in the last 3 days, skipping promotions, social, updates and
          forums, so replies about your launch show up in Ignita and Claude can suggest an answer. It sends, or saves as a draft, only the emails
          you approve.
        </li>
        <li>Google Calendar: Ignita adds the events you approve to your primary calendar. It does not read, change or delete your other events.</li>
        <li>
          Google Sheets: Ignita makes one sheet in your Drive and writes the people from your Sales page to it when you ask. It cannot open any other
          file.
        </li>
        <li>Google Analytics: Ignita reads the names of your websites and how many people visited the one you pick. It changes nothing.</li>
        <li>
          We store the messages shown in your Ignita inbox, the drafts written for you, and your Google access tokens, which are encrypted. You
          can disconnect Google on the Tools page at any time, and email us to have this data deleted.
        </li>
        <li>To draft a reply, the message text is sent to Anthropic&rsquo;s Claude API. Under Anthropic&rsquo;s commercial terms it is not used to train their models.</li>
        <li>
          We do not use Google user data for ads and do not sell it. People do not read it unless you ask us to for support, it is needed for
          security, or the law requires it.
        </li>
      </ul>
      <p>
        Ignita&rsquo;s use and transfer to any other app of information received from Google APIs will adhere to the{" "}
        <a href="https://developers.google.com/terms/api-services-user-data-policy" className="underline underline-offset-4">
          Google API Services User Data Policy
        </a>
        , including the Limited Use requirements.
      </p>

      <h2 id="social">Social accounts you connect</h2>
      <p>
        If you sign in to Facebook, Instagram, Threads, TikTok, YouTube, X, LinkedIn or Pinterest, or add a Mastodon account, Ignita uses that access
        only to post for you: what you approve, or what you set to go out on its own.
      </p>
      <ul>
        <li>
          What we store: an access token, which is encrypted, and the name and ID of the account, Page or board, so you can see where a post goes. We
          keep a link to each post we make.
        </li>
        <li>
          Facebook: we read the list of Pages you manage when you sign in, and post to the Page you pick. Instagram and Threads: we read your
          username and post for you.
        </li>
        <li>
          TikTok: we read your nickname and posting settings each time you prepare a video, show them to you, and do not store them. We post the
          video with the choices you make.
        </li>
        <li>
          YouTube: Ignita uses YouTube API Services to upload the videos you approve. It does not read your channel, viewers or watch history. By
          using it you also agree to the{" "}
          <a href="https://www.youtube.com/t/terms" className="underline underline-offset-4">
            YouTube Terms of Service
          </a>{" "}
          and the{" "}
          <a href="http://www.google.com/policies/privacy" className="underline underline-offset-4">
            Google Privacy Policy
          </a>
          . Besides disconnecting in Ignita, you can take back access on{" "}
          <a href="https://security.google.com/settings/security/permissions" className="underline underline-offset-4">
            Google&rsquo;s security settings page
          </a>
          .
        </li>
        <li>Pinterest: we read your list of boards so you can pick one, and add the Pins you approve to it.</li>
        <li>We do not read your messages, followers or feeds on these accounts, do not sell this data, and do not use it for ads.</li>
        <li>
          Messenger is separate, and only if you connect it: we read the messages people send to the Facebook Page you pick, with their name, so
          Claude can write an answer. We send only the answers you approve, or all of them if you turn on automatic replies, which say that they
          are automated.
        </li>
        <li>Bluesky: besides posting, we read replies to you and mentions of you, so Claude can suggest an answer.</li>
      </ul>

      <h2>Outlook, and tools you connect with a key</h2>
      <ul>
        <li>
          Outlook: Ignita reads messages that reached your inbox in the last 3 days, so replies about your launch show up in Ignita and Claude can
          suggest an answer. It sends only the emails you approve, or what you set to go out on its own.
        </li>
        <li>HubSpot and Airtable: Ignita sends the people from your Sales page there when you ask.</li>
        <li>Trello, Asana and ClickUp: Ignita adds your open to-dos when you ask. WordPress: Ignita saves articles as drafts.</li>
        <li>Buffer: Ignita sends the posts you approve to the accounts you linked there. Calendly: Ignita counts your booked meetings.</li>
        <li>Your keys and tokens are encrypted, and deleted when you press Disconnect.</li>
      </ul>

      <h2 id="delete-social-data">Deleting your social account data</h2>
      <p>
        Open Tools in Ignita and press Disconnect next to the account. Its tokens and account details are deleted right away. You can also remove
        Ignita in the settings of Facebook, Instagram, Threads, TikTok, Google or Pinterest. To have everything else deleted too, such as past posts
        and drafts, email <SupportLink /> and we will do it within 7 days.
      </p>

      <h2>Contacts you add</h2>
      <p>
        You are responsible for having the right to contact the people you add. We use their details only to write and send the messages you
        approve, and never email anyone on your do not contact list.
      </p>

      <h2>People Ignita finds for you</h2>
      <p>
        When you press Find people for me, Ignita looks through the official search of networks such as Hacker News, Mastodon, Bluesky, Threads and
        X, with your connected account where one is needed. Claude also searches the public web, including public Facebook groups, LinkedIn posts,
        question sites and forums. It saves the name, link and quote of up to 10 people
        to your Sales page, and nothing about anyone else. It does not look up the email of a private person it found this way. If you are one of
        these people and want to be removed, email <SupportLink />.
      </p>

      <h2>Keeping and deleting data</h2>
      <p>
        We keep your data while your account is open. You can delete launches, contacts and images any time. To delete your account and everything
        in it, email <SupportLink />.
      </p>

      <h2>Your rights</h2>
      <p>You can ask to see, correct, export or delete your personal data. Email <SupportLink /> and we will reply within 30 days.</p>

      <h2>Changes and contact</h2>
      <p>If this policy changes in a way that matters, we will tell you before it takes effect. Questions: <SupportLink />.</p>
    </LegalPage>
  );
}
