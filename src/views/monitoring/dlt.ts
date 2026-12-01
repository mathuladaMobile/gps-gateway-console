/** DLT sentStatus: 0 = not sent yet, 1 = sent, 2 = failed */
export type DltStatus = "notSent" | "sent" | "failed" | "other";

export const DLT_STATUS: Record<DltStatus, { color?: string }> = {
  notSent: { color: "grey" },
  sent: { color: "success" },
  failed: { color: "error" },
  other: { color: "warning" },
};

export function dltStatus(v: number | null | undefined): DltStatus {
  if (v == null || v === 0) return "notSent";
  if (v === 1) return "sent";
  if (v === 2) return "failed";
  return "other";
}

/** pageSize options; the API allows up to 2000 */
export const DLT_PAGE_SIZES = [50, 100, 200, 500];
export const DLT_MAX_PAGE_SIZE = 2000;
