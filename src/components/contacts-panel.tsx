"use client";

import { useActionState, useMemo, useState, useTransition } from "react";
import { addContactAction, deleteContactsAction, importContactsAction, updateContactAction } from "@/app/actions/workspace";
import type { FormState } from "@/app/actions/types";

export type ContactView = { id: string; name: string; email: string; company: string; note: string; groups: string[]; doNotContact: boolean };

export function ContactsPanel({ contacts, groups }: { contacts: ContactView[]; groups: string[] }) {
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("");
  const [busy, start] = useTransition();
  const [importText, setImportText] = useState("");
  const [importGroup, setImportGroup] = useState("");
  const [importNote, setImportNote] = useState<{ text: string; error?: boolean } | null>(null);
  const [state, addAction, adding] = useActionState<FormState, FormData>(addContactAction, {});

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return contacts.filter(
      (c) =>
        (!group || (group === "__dnc" ? c.doNotContact : c.groups.includes(group))) &&
        (!q || `${c.name} ${c.email} ${c.company} ${c.note}`.toLowerCase().includes(q)),
    );
  }, [contacts, query, group]);

  return (
    <div className="space-y-12">
      <section>
        <div className="flex flex-wrap gap-2">
          <label htmlFor="search" className="sr-only">
            Search
          </label>
          <input id="search" className="field max-w-xs" placeholder="Search people" value={query} onChange={(e) => setQuery(e.target.value)} />
          <label htmlFor="group" className="sr-only">
            Group
          </label>
          <select id="group" className="field w-auto" value={group} onChange={(e) => setGroup(e.target.value)}>
            <option value="">Everyone ({contacts.length})</option>
            {groups.map((g) => (
              <option key={g} value={g}>
                {g} ({contacts.filter((c) => c.groups.includes(g)).length})
              </option>
            ))}
            <option value="__dnc">Do not contact ({contacts.filter((c) => c.doNotContact).length})</option>
          </select>
        </div>

        {contacts.length === 0 ? (
          <p className="mt-6 max-w-[60ch] text-[15px] leading-relaxed text-slate">
            No contacts yet. Add press, partners, customers or investors, put them in groups, and pick a group when you set up a
            launch. Claude writes each person their own email using your notes.
          </p>
        ) : (
          <ul className="mt-4">
            {shown.map((c) => (
              <ContactRow key={c.id} contact={c} />
            ))}
          </ul>
        )}
      </section>

      <section className="grid gap-10 lg:grid-cols-2">
        <form action={addAction} className="space-y-3">
          <h2 className="text-[18px] font-semibold">Add a person</h2>
          <div className="grid gap-2 sm:grid-cols-2">
            <input name="name" className="field" placeholder="Name" defaultValue={state.values?.name} aria-label="Name" />
            <input name="email" type="email" className="field" placeholder="Email" defaultValue={state.values?.email} aria-label="Email" required />
            <input name="company" className="field" placeholder="Company" defaultValue={state.values?.company} aria-label="Company" />
            <input name="groups" className="field" placeholder="Groups, like Press, Partners" defaultValue={state.values?.groups} aria-label="Groups" />
          </div>
          <textarea name="note" className="field min-h-16" placeholder="Note for Claude, like: wrote about us in May, loves data stories" defaultValue={state.values?.note} aria-label="Note" />
          {state.error ? <p className="text-[14px] text-stop">{state.error}</p> : state.saved && !adding ? <p className="text-[14px] text-go">Added.</p> : null}
          <button type="submit" className="btn btn-ink" disabled={adding}>
            Add person
          </button>
        </form>

        <div className="space-y-3">
          <h2 className="text-[18px] font-semibold">Import a CSV</h2>
          <p className="text-[14px] leading-relaxed text-slate">Columns can be name, email, company, note and groups. Exports from HubSpot, Mailchimp, Google Contacts and spreadsheets work.</p>
          <input
            type="file"
            accept=".csv,text/csv"
            aria-label="CSV file"
            className="block text-[14px]"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (file) setImportText(await file.text());
            }}
          />
          <textarea className="field num min-h-24 text-[13px]" placeholder="Or paste CSV here" value={importText} onChange={(e) => setImportText(e.target.value)} aria-label="CSV text" />
          <input className="field" placeholder="Put everyone in a group, optional" value={importGroup} onChange={(e) => setImportGroup(e.target.value)} aria-label="Group for imported people" />
          {importNote ? <p className={`text-[14px] ${importNote.error ? "text-stop" : "text-go"}`}>{importNote.text}</p> : null}
          <button
            type="button"
            className="btn btn-ink"
            disabled={busy || !importText.trim()}
            onClick={() =>
              start(async () => {
                const res = await importContactsAction(importText, importGroup);
                setImportNote(res.error ? { text: res.error, error: true } : { text: res.message ?? "Imported." });
                if (!res.error) setImportText("");
              })
            }
          >
            {busy ? "Importing" : "Import"}
          </button>
        </div>
      </section>
    </div>
  );
}

function ContactRow({ contact }: { contact: ContactView }) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ name: contact.name, company: contact.company, note: contact.note, groups: contact.groups.join(", ") });
  const [busy, start] = useTransition();

  return (
    <li className="grid gap-2 border-t border-rule py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
      {editing ? (
        <form
          className="grid gap-2 sm:col-span-2 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              await updateContactAction(contact.id, form);
              setEditing(false);
            });
          }}
        >
          <input className="field" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} aria-label="Name" />
          <input className="field" value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} aria-label="Company" placeholder="Company" />
          <input className="field" value={form.groups} onChange={(e) => setForm({ ...form, groups: e.target.value })} aria-label="Groups" placeholder="Groups" />
          <input className="field" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} aria-label="Note" placeholder="Note for Claude" />
          <div className="flex gap-2">
            <button type="submit" className="btn btn-ink" disabled={busy}>
              Save
            </button>
            <button type="button" className="btn btn-text" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className="min-w-0">
            <p className="text-[15px] font-medium">
              {contact.name}
              {contact.company ? <span className="font-normal text-slate">, {contact.company}</span> : null}
              {contact.doNotContact ? <span className="ml-2 text-[12px] font-semibold text-stop">Do not contact</span> : null}
            </p>
            <p className="truncate text-[14px] text-slate">{contact.email}</p>
            {contact.groups.length ? <p className="mt-1 text-[13px] text-slate">{contact.groups.join(", ")}</p> : null}
            {contact.note ? <p className="mt-1 text-[13px] text-ink/80">{contact.note}</p> : null}
          </div>
          <div className="flex flex-wrap gap-x-3 text-[13px]">
            <button type="button" className="text-slate hover:text-ink" onClick={() => setEditing(true)}>
              Edit
            </button>
            <button type="button" className="text-slate hover:text-ink" disabled={busy} onClick={() => start(async () => updateContactAction(contact.id, { doNotContact: !contact.doNotContact }))}>
              {contact.doNotContact ? "Allow contact" : "Do not contact"}
            </button>
            <button
              type="button"
              className="text-slate hover:text-stop"
              disabled={busy}
              onClick={() => {
                if (window.confirm(`Delete ${contact.name}?`)) start(async () => deleteContactsAction([contact.id]));
              }}
            >
              Delete
            </button>
          </div>
        </>
      )}
    </li>
  );
}
