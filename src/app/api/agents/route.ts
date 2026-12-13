import { handle, ok } from "@/server/http";
import { AGENTS } from "@/agents/definitions";

export const GET = handle(async () => ok({ agents: AGENTS }));
