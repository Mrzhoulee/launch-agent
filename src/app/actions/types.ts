/** Shared shapes for server action results. Kept out of "use server" files, which may only export functions. */
export type FormState = { error?: string; saved?: boolean; message?: string; values?: Record<string, string> };
export type Result = { error?: string; message?: string };
