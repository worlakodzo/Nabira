"use client";

// Browser client for the Amplify Gen 3 backend, used only for the owner's sign-in.
// sessionStore "cookie" keeps the session where the app's server can read it.

import { createClient } from "@aws-amplifygen3/backend-client-js";

let client: ReturnType<typeof createClient> | null = null;

export function backend() {
  client ??= createClient(process.env.AMPLIFY_BACKEND_URL!, process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY!, {
    auth: { sessionStore: "cookie" },
  });
  return client;
}
