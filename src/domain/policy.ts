import type { WorldSettings } from "./types";

export type ApprovalRoute =
  | { route: "auto"; reason: string }
  | { route: "human"; reason: string };

/** Which way a purchase goes. Blocked/on-hold suppliers always go to a human. */
export function approvalRoute(
  totalAmount: number,
  supplierStatus: "approved" | "on_hold" | "blocked",
  settings: Pick<WorldSettings, "autoApproveLimit" | "currency">,
): ApprovalRoute {
  if (supplierStatus !== "approved")
    return { route: "human", reason: `Supplier is ${supplierStatus.replace("_", " ")}.` };
  if (settings.autoApproveLimit <= 0) return { route: "human", reason: "Every purchase needs a human approver." };
  if (totalAmount <= settings.autoApproveLimit)
    return {
      route: "auto",
      reason: `${settings.currency} ${totalAmount.toFixed(2)} is within the auto-approve limit of ${settings.currency} ${settings.autoApproveLimit.toFixed(2)}.`,
    };
  return {
    route: "human",
    reason: `${settings.currency} ${totalAmount.toFixed(2)} exceeds the auto-approve limit of ${settings.currency} ${settings.autoApproveLimit.toFixed(2)}.`,
  };
}
