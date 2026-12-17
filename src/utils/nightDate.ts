import { formatChinaDateTime } from "./businessDisplay";

/** Night order timestamps always use the campus business timezone. */
export function nightDate(iso: string): string {
  return formatChinaDateTime(iso, { sep: "-", padMonthDay: true, fallback: "—" });
}
