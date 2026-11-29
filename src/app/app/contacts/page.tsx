import type { Metadata } from "next";
import { requireWorkspace } from "@/lib/auth/session";
import { allGroups, listContacts } from "@/lib/contact-book";
import { ContactsPanel } from "@/components/contacts-panel";

export const metadata: Metadata = { title: "Outreach list" };
export const dynamic = "force-dynamic";

export default async function ContactsPage() {
  const { db, workspace } = await requireWorkspace();
  const rows = await listContacts(db, workspace.id);
  return (
    <div className="max-w-[960px]">
      <h1 className="text-[30px] font-semibold tracking-tight">Outreach list</h1>
      <p className="mt-2 max-w-[64ch] text-[15px] leading-relaxed text-slate">
        The people you want to reach personally for a launch: early users, press, creators, partners, friends with an audience.
      </p>
      <ol className="mt-4 max-w-[64ch] list-decimal space-y-1 pl-5 text-[14px] leading-relaxed text-slate">
        <li>Add people one by one or import a CSV, and put them in groups like Press or Beta users.</li>
        <li>Add a note on each person. Claude uses it so every email reads like you wrote it to them.</li>
        <li>When you create a launch, pick the groups to email. Claude drafts one personal email per person, and you approve each before it sends.</li>
      </ol>
      <p className="mt-3 max-w-[64ch] text-[14px] text-slate">
        Not sure who to add? The prep kit on each launch suggests who to reach out to. Anyone marked do not contact never gets an email.
      </p>
      <div className="mt-8">
        <ContactsPanel
          contacts={rows.map((c) => ({ id: c.id, name: c.name, email: c.email, company: c.company, note: c.note, groups: c.groups, doNotContact: c.doNotContact }))}
          groups={allGroups(rows)}
        />
      </div>
    </div>
  );
}
