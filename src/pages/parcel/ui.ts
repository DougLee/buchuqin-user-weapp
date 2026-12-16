import { onHide, onShow, onUnload } from "@dcloudio/uni-app";
import { ref } from "vue";
import type { ParcelStatus, ParcelOrder } from "../../api/parcel";
import { fenToYuan } from "../../utils/money";
import type { WechatPayParams } from "../../types";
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
  completed: "已完成",
  closed: "已关闭",
};
export const PARCEL_SHARE_IMAGES = [
  "https://buchuqin-1462767498.cos.ap-guangzhou.myqcloud.com/app/share/parcel-share-1.webp",
  "https://buchuqin-1462767498.cos.ap-guangzhou.myqcloud.com/app/share/parcel-share-2.webp",
  "https://buchuqin-1462767498.cos.ap-guangzhou.myqcloud.com/app/share/parcel-share-3.webp",
] as const;
export const pickParcelShareImage = () =>
  PARCEL_SHARE_IMAGES[Math.floor(Math.random() * PARCEL_SHARE_IMAGES.length)]!;
export const money = fenToYuan;
export const activeOrder = (o: ParcelOrder) =>
  !["completed", "closed"].includes(o.status);
export function timeText(v?: string) {
  if (!v) return "";
  const ms = new Date(v).getTime();
  if (!Number.isFinite(ms)) return "";
  const d = new Date(ms + 8 * 3600000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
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
export const payWechat = (p: WechatPayParams) =>
  new Promise<void>((resolve, reject) =>
    uni.requestPayment({
      provider: "wxpay",
      timeStamp: p.timeStamp,
      nonceStr: p.nonceStr,
      package: p.package,
      signType: p.signType,
      paySign: p.paySign,
      success: () => resolve(),
      fail: reject,
    }),
  );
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
