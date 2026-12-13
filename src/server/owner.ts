import { cookies } from "next/headers";
import { createServerAuth } from "@aws-amplifygen3/auth-js/server";
import { HttpError } from "./http";

export interface Owner {
  id: string;
  email: string;
}

/** The signed-in workspace owner, or null. Owners are the emails in NABIRA_OWNER_EMAILS. */
export async function currentOwner(): Promise<Owner | null> {
  const url = process.env.AMPLIFY_BACKEND_URL;
  const key = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY;
  if (!url || !key) return null;
  try {
    const auth = createServerAuth({ baseUrl: `${url}/auth`, publishableKey: key, cookies: await cookies() });
    const { data } = await auth.getSession();
    const email = data?.session?.user?.email?.toLowerCase();
    if (!email || !ownerEmails().includes(email)) return null;
    return { id: data!.session!.user.id, email };
  } catch (err) {
    console.warn("[owner] session check failed:", (err as Error).message);
    return null;
  }
}

export async function requireOwner(): Promise<Owner> {
  const owner = await currentOwner();
  if (!owner) throw new HttpError(401, "Sign in as the workspace owner first (/owner).", "owner_only");
  return owner;
}

function ownerEmails(): string[] {
  return (process.env.NABIRA_OWNER_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}
