const CHINA_OFFSET_MS = 8 * 3600_000;

/**
 * 售后类型枚举（IK9AWS）：快捷弹窗、申请页与售后文案统一单一事实源。
 * 后端 AfterSale.type 为自由字符串，收敛校验后以此清单为准。
 */
export const AFTER_SALE_TYPES: ReadonlyArray<readonly [string, string]> = [
  ["quality", "质量问题"],
  ["missing", "商品缺失"],
  ["damaged", "包装破损"],
  ["wrong", "错发商品"],
  ["other", "其他"],
];

const AFTER_SALE_LABELS: Record<string, string> =
  Object.fromEntries(AFTER_SALE_TYPES);

/** API timestamps are UTC; shift to UTC+8 for campus China time display. */
export function toChinaDate(value?: string | number | Date): Date | null {
  if (value === undefined || value === "") return null;
  const time = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(time) ? new Date(time + CHINA_OFFSET_MS) : null;
}

export function businessTime(value: string): string {
  const shifted = toChinaDate(value);
  return shifted ? shifted.toISOString().slice(11, 16) : "";
}

/** API timestamps are UTC; store dates are displayed in China time. */
export function businessDate(value: string): string {
  const shifted = toChinaDate(value);
  return shifted ? shifted.toISOString().slice(0, 10) : "";
}

export function formatChinaDateTime(
  value?: string,
  options: { sep?: string; padMonthDay?: boolean; fallback?: string } = {},
): string {
  const { sep = "-", padMonthDay = true, fallback = "" } = options;
  const shifted = toChinaDate(value);
  if (!shifted) return fallback;
  const pad = (n: number) => String(n).padStart(2, "0");
  const month = padMonthDay
    ? pad(shifted.getUTCMonth() + 1)
    : String(shifted.getUTCMonth() + 1);
  const day = padMonthDay
    ? pad(shifted.getUTCDate())
    : String(shifted.getUTCDate());
  return `${month}${sep}${day} ${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}`;
}

export function afterSaleDescription(value: string): string {
  return value.replace(
    /^(quality|missing|damaged|wrong|other)[：:]/,
    (_, type: string) => `${AFTER_SALE_LABELS[type]}：`,
  );
}
