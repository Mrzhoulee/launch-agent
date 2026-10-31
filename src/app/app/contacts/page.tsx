import type { Metadata } from "next";
import { requireWorkspace } from "@/lib/auth/session";
import { allGroups, listContacts } from "@/lib/contact-book";
import { ContactsPanel } from "@/components/contacts-panel";

export const metadata: Metadata = { title: "Contacts" };
export const dynamic = "force-dynamic";

export default async function ContactsPage() {
  const { db, workspace } = await requireWorkspace();
  const rows = await listContacts(db, workspace.id);
  return (
    <div className="max-w-[960px]">
      <h1 className="text-[30px] font-semibold tracking-tight">Contacts</h1>
      <p className="mt-2 max-w-[62ch] text-[15px] leading-relaxed text-slate">
        The people Claude reaches out to personally. Group them, add notes so every email sounds like you know them, and mark
        anyone who should never get an email.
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
