import type { WorldSettings } from "./types";

export type ApprovalRoute =
  | { route: "auto"; reason: string }
  | { route: "human"; reason: string };

type PolicySettings = Pick<WorldSettings, "approvalMode" | "autoApproveLimit" | "autonomousMaxPurchase" | "dailySpendCap" | "currency">;

/**
 * Which way a purchase goes (docs/03-domain.md "Approval policy"). Checked in order:
 *  1. supplier on hold / blocked      → person
 *  2. mode "human"                    → person
 *  3. daily spend cap would be passed → person
 *  4. threshold: total ≤ limit        → auto, else person
 *  5. autonomous: total ≤ max (or no max) → auto, else person
 */
export function approvalRoute(
  totalAmount: number,
  supplierStatus: "approved" | "on_hold" | "blocked",
  settings: PolicySettings,
  spentToday = 0,
): ApprovalRoute {
  const m = (n: number) => `${settings.currency} ${n.toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (supplierStatus !== "approved") return { route: "human", reason: `Supplier is ${supplierStatus.replace("_", " ")}.` };
  if (settings.approvalMode === "human") return { route: "human", reason: "Every purchase needs a person to approve it." };
  if (settings.dailySpendCap > 0 && spentToday + totalAmount > settings.dailySpendCap) {
    return {
      route: "human",
      reason: `${m(totalAmount)} would take today's spend to ${m(spentToday + totalAmount)}, over the daily cap of ${m(settings.dailySpendCap)}.`,
    };
  }
  if (settings.approvalMode === "threshold") {
    return totalAmount <= settings.autoApproveLimit
      ? { route: "auto", reason: `${m(totalAmount)} is within the auto-approve limit of ${m(settings.autoApproveLimit)}.` }
      : { route: "human", reason: `${m(totalAmount)} is above the auto-approve limit of ${m(settings.autoApproveLimit)}.` };
  }
  if (settings.autonomousMaxPurchase > 0 && totalAmount > settings.autonomousMaxPurchase) {
    return { route: "human", reason: `${m(totalAmount)} is above the autonomous maximum of ${m(settings.autonomousMaxPurchase)}.` };
  }
  return { route: "auto", reason: "Fully autonomous mode, within budget." };
}
