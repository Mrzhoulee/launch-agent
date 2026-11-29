"use client";

import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import { signInAction, signUpAction } from "@/app/actions/accounts";
import type { FormState } from "@/app/actions/types";

export function SignUpForm({ invite, workspaceName }: { invite?: string; workspaceName?: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(signUpAction, {});
  const [tz, setTz] = useState("UTC");
  useEffect(() => setTz(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"), []);

  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="timezone" value={tz} />
      {invite ? <input type="hidden" name="invite" value={invite} /> : null}
      <Field id="name" label="Your name">
        <input id="name" name="name" className="field" autoComplete="name" defaultValue={state.values?.name} required />
      </Field>
      <Field id="email" label="Work email">
        <input id="email" name="email" type="email" className="field" autoComplete="email" defaultValue={state.values?.email} required />
      </Field>
      {invite ? (
        <p className="text-[14px] text-slate">You are joining {workspaceName}.</p>
      ) : (
        <Field id="company" label="Company">
          <input id="company" name="company" className="field" autoComplete="organization" defaultValue={state.values?.company} required />
        </Field>
      )}
      <Field id="password" label="Password, 10 characters or more">
        <input id="password" name="password" type="password" className="field" autoComplete="new-password" minLength={10} required />
      </Field>
      {state.error ? (
        <p role="alert" className="text-[14px] text-stop">
          {state.error}
        </p>
      ) : null}
      <button type="submit" className="btn btn-ink w-full py-2.5" disabled={pending}>
        {pending ? "Creating your workspace" : invite ? "Create account and join" : "Create workspace"}
      </button>
      <p className="text-center text-[13px] text-slate">
        By creating an account you agree to the{" "}
        <Link href="/terms" className="underline underline-offset-4">
          Terms
        </Link>{" "}
        and the{" "}
        <Link href="/privacy" className="underline underline-offset-4">
          Privacy policy
        </Link>
        .
      </p>
      <p className="text-center text-[14px] text-slate">
        Have an account?{" "}
        <Link href={invite ? `/login?invite=${invite}` : "/login"} className="font-medium text-ink underline underline-offset-4">
          Sign in
        </Link>
      </p>
    </form>
  );
}

export function SignInForm({ invite }: { invite?: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(signInAction, {});
  return (
    <form action={action} className="space-y-4">
      {invite ? <input type="hidden" name="invite" value={invite} /> : null}
      <Field id="email" label="Email">
        <input id="email" name="email" type="email" className="field" autoComplete="email" defaultValue={state.values?.email} required />
      </Field>
      <Field id="password" label="Password">
        <input id="password" name="password" type="password" className="field" autoComplete="current-password" required />
      </Field>
      {state.error ? (
        <p role="alert" className="text-[14px] text-stop">
          {state.error}
        </p>
      ) : null}
      <button type="submit" className="btn btn-ink w-full py-2.5" disabled={pending}>
        {pending ? "Signing in" : "Sign in"}
      </button>
      <p className="text-center text-[14px] text-slate">
        New here?{" "}
        <Link href={invite ? `/signup?invite=${invite}` : "/signup"} className="font-medium text-ink underline underline-offset-4">
          Create a workspace
        </Link>
      </p>
    </form>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-[14px] font-medium">
        {label}
      </label>
      {children}
    </div>
  );
}
