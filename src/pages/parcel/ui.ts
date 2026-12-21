import { onHide, onShow, onUnload } from "@dcloudio/uni-app";
import { ref } from "vue";
import type { ParcelStatus, ParcelOrder } from "../../api/parcel";
import { formatChinaDateTime } from "../../utils/businessDisplay";
import { fenToYuan } from "../../utils/money";
import { requestWechatPay } from "../../utils/wechatPay";
export const sizeLabels = { small: "小件", medium: "中件", large: "大件" };
export const sizeLimits = {
  small: "1 公斤 · 30 厘米",
  medium: "3 公斤 · 40 厘米",
  large: "5 公斤 · 50 厘米",
};
export const modeLabels = { downstairs: "送到楼下", room: "送到寝室" };
export const statuses: Record<ParcelStatus, string> = {
  pending_payment: "待支付",
  waiting: "待接单",
  accepted: "待取件",
  delivering: "配送中",
  delivered: "待确认收货",
  completed: "服务完成",
  closed: "服务关闭",
};
export const PARCEL_SHARE_IMAGES = [
  "https://buchuqin-1462767498.cos.ap-guangzhou.myqcloud.com/app/share/parcel-share-1.webp",
  "https://buchuqin-1462767498.cos.ap-guangzhou.myqcloud.com/app/share/parcel-share-2.webp",
  "https://buchuqin-1462767498.cos.ap-guangzhou.myqcloud.com/app/share/parcel-share-3.webp",
] as const;
export const pickParcelShareImage = () =>
  PARCEL_SHARE_IMAGES[Math.floor(Math.random() * PARCEL_SHARE_IMAGES.length)]!;
export const money = fenToYuan;
/** 收货人姓名脱敏：两个字最后一个打 *（张*），三个字中间打 *（张*明），四字及以上保留首尾中间打 *。 */
export function maskPersonName(name?: string | null): string {
  const s = (name || "").trim();
  if (!s) return "同学";
  const chars = [...s];
  if (chars.length <= 1) return `${chars[0]}*`;
  if (chars.length === 2) return `${chars[0]}*`;
  return `${chars[0]}${"*".repeat(chars.length - 2)}${chars[chars.length - 1]}`;
}
export const activeOrder = (o: ParcelOrder) =>
  !["completed", "closed"].includes(o.status);
export const timeText = (v?: string) =>
  formatChinaDateTime(v, { sep: "/", padMonthDay: false, fallback: "" });
export function remaining(end: string, now: number) {
  const seconds = Math.max(
    0,
    Math.ceil((new Date(end).getTime() - now) / 1000),
  );
  const pad = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}
export const visit = (page: string, query = "") =>
  uni.navigateTo({ url: "/pages/parcel/" + page + (query ? "?" + query : "") });
export const detail = (id: string) =>
  visit("detail", "id=" + encodeURIComponent(id));
export const toast = (title: string) => uni.showToast({ title, icon: "none" });
export const ask = (title: string, content: string, confirmText = "确认") =>
  new Promise<boolean>((resolve) =>
    uni.showModal({
      title,
      content,
      confirmText,
      success: (r) => resolve(!!r.confirm),
      fail: () => resolve(false),
    }),
  );
export const payWechat = requestWechatPay;
/** Ignore old requests when a page hides or a newer refresh wins. */
export function useRefresh(
  task: (current: () => boolean) => Promise<void>,
  clear?: () => void,
) {
  const loading = ref(true),
    failed = ref(false);
  let revision = 0;
  async function refresh() {
    const id = ++revision,
      current = () => id === revision;
    loading.value = true;
    failed.value = false;
    try {
      await task(current);
    } catch {
      if (current()) failed.value = true;
    } finally {
      if (current()) loading.value = false;
    }
  }
  function leave() {
    revision++;
    clear?.();
  }
  onShow(() => {
    void refresh();
  });
  onHide(leave);
  onUnload(leave);
  return { loading, failed, refresh };
}
