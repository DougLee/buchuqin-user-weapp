<script setup lang="ts">
import { computed, ref } from "vue";
import { onShow, onHide, onReachBottom, onPullDownRefresh } from "@dcloudio/uni-app";
import { api } from "../../api";
import { parcelApi, type ParcelOrder } from "../../api/parcel";
import { useCartStore } from "../../stores/cart";
import { useSessionStore } from "../../stores/session";
import { fenToYuan } from "../../utils/money";
import { preloadPayTemplates, startPayFlow } from "../../utils/payment";
import { startNightPayFlow } from "../../utils/nightPayment";
import { useVisibleNow } from "../../utils/visibleNow";
import type { UserOrderRow } from "../../types/userOrders";
import { setupDefaultShare } from "../../utils/share";
setupDefaultShare();
const session = useSessionStore();
const orders = ref<UserOrderRow[]>([]), active = ref("all"), channel = ref("all");
const nightVisible = ref(false), parcelVisible = ref(false);
const backendSupportsParcel = ref(false);
const channels = computed(() => {
  if (!nightVisible.value && !parcelVisible.value) return [];
  const list: Array<[string, string]> = [["all", "全部订单"], ["day", "白天单"]];
  if (nightVisible.value) list.push(["night", "夜宵单"]);
  if (parcelVisible.value) list.push(["parcel", "跑腿单"]);
  return list;
});
const parcelSizeText: Record<string, string> = { small: "小件", medium: "中件", large: "大件" };
const parcelModeText: Record<string, string> = { downstairs: "送到楼下", room: "送到寝室" };
const parcelStatusText: Record<string, string> = {
  pending_payment: "待支付", waiting: "待接单", accepted: "待取件",
  delivering: "配送中", delivered: "待确认收货", completed: "已完成", closed: "已关闭",
};
function mapParcelOrder(o: ParcelOrder): UserOrderRow {
  const issueOpen = o.issueStatus === "open";
  const mappedStatus = issueOpen
    ? "exception"
    : o.status === "pending_payment"
      ? "pending-payment"
      : ["waiting", "accepted", "delivering", "delivered"].includes(o.status)
        ? "delivering"
        : o.status === "completed"
          ? "completed"
          : "cancelled";
  return {
    key: `parcel:${o.id}`,
    businessType: "parcel",
    id: o.id,
    orderNo: o.id,
    status: mappedStatus,
    statusText: issueOpen ? "订单异常" : parcelStatusText[o.status] || o.status,
    createdAt: o.createdAt,
    timeoutAt: o.status === "pending_payment" && o.payBy ? o.payBy : null,
    paidAt: o.status !== "pending_payment" && o.status !== "closed" ? o.createdAt : null,
    payableAmount: Math.max(0, o.fee - o.discount),
    deliveryText: `${o.stationName} → ${o.buildingName}`,
    items: [{ id: o.id, name: `${parcelSizeText[o.size] || "跑腿"} · ${parcelModeText[o.mode] || "配送"}`, image: "", quantity: 1 }],
  };
}
const paying = ref(""), loading = ref(true), error = ref(false), moreError = ref(false), loadingMore = ref(false);
const partial = ref<string[]>([]), page = ref(1), total = ref(0);
const now = useVisibleNow();
let generation = 0, displayIdentity = "";
const identity = () => `${String(uni.getStorageSync('token') || '')}:${String(uni.getStorageSync('nightCartOwner') || '')}`;
function bindIdentity() {
  const next = identity();
  if (displayIdentity !== next) { orders.value = []; total.value = 0; partial.value = []; page.value = 1; nightVisible.value = false; parcelVisible.value = false; backendSupportsParcel.value = false; channel.value = 'all'; displayIdentity = next; }
}
const tabs = [["all", "全部"], ["pending-payment", "待支付"], ["delivering", "配送中"], ["completed", "已完成"], ["cancelled", "已取消"], ["refunded", "退款"], ["exception", "异常"]];
async function load(status = active.value, append = false) {
  if (append && (loading.value || loadingMore.value || error.value || partial.value.length || orders.value.length >= total.value)) return;
  const ticket = ++generation;
  const previous = displayIdentity; bindIdentity();
  if (previous !== displayIdentity) append = false;
  active.value = status;
  if (append) loadingMore.value = true; else loading.value = true;
  error.value = false; moreError.value = false;
  try {
    await session.ensureLogin();
    if (ticket !== generation) return;
    const before = displayIdentity; bindIdentity();
    if (before !== displayIdentity) append = false;
    const owner = identity(), next = append ? page.value + 1 : 1;
    const apiChannel = channel.value === "parcel" && !backendSupportsParcel.value ? "all" : channel.value;
    const result = await api.userOrders(apiChannel, status, next);
    if (ticket !== generation) return;
    if (owner !== identity()) throw Error('身份已变化，请重试');
    if (!Array.isArray(result.errors)) throw Error('订单服务未就绪，请重试');
    nightVisible.value = result.nightVisible === true;
    const serverHasParcel = typeof result.parcelVisible === "boolean";
    backendSupportsParcel.value = serverHasParcel;
    let mergedItems = result.items;
    let mergedTotal = result.total;
    if (serverHasParcel) {
      parcelVisible.value = result.parcelVisible === true;
    } else if (!append) {
      const [pEntry, pBuyer] = await Promise.all([
        parcelApi.entry(true).catch(() => null),
        parcelApi.orders("buyer", 1, false, true).catch(() => ({ list: [] as ParcelOrder[], total: 0, page: 1, pageSize: 20 })),
      ]);
      if (ticket !== generation || owner !== identity()) return;
      const mapped = pBuyer.list.map(mapParcelOrder);
      parcelVisible.value = pEntry?.enabled === true || mapped.length > 0;
      const filteredParcel = mapped.filter((row) => status === "all" || row.status === status);
      if (channel.value === "parcel") {
        mergedItems = filteredParcel;
        mergedTotal = filteredParcel.length;
      } else if (channel.value === "all" && filteredParcel.length) {
        const terminal = (r: UserOrderRow) => ["completed", "cancelled", "refunded"].includes(r.status);
        mergedItems = [...mergedItems, ...filteredParcel].sort(
          (a, b) => Number(terminal(a)) - Number(terminal(b)) || b.createdAt.localeCompare(a.createdAt),
        );
        mergedTotal += filteredParcel.length;
      }
    }
    if ((channel.value === "night" && !nightVisible.value) || (channel.value === "parcel" && !parcelVisible.value)) {
      channel.value = "all";
    }
    orders.value = append ? [...orders.value, ...mergedItems.filter(row => !orders.value.some(old => old.key === row.key))] : mergedItems;
    partial.value = result.errors; total.value = mergedTotal; page.value = next;
  } catch {
    if (ticket === generation) { bindIdentity(); if (append) moreError.value = true; else error.value = true; }
  } finally {
    if (ticket === generation) { loading.value = false; loadingMore.value = false; }
  }
}
function selectChannel(type: string) { channel.value = type; orders.value = []; void load(); }
function selectStatus(status: string) { orders.value = []; void load(status); }
function open(order: UserOrderRow) {
  if (order.businessType === "parcel") {
    uni.navigateTo({ url: `/pages/parcel/detail?id=${encodeURIComponent(order.id)}` });
    return;
  }
  uni.navigateTo({ url: order.businessType === 'night' ? `/pages/night/order-detail?id=${encodeURIComponent(order.id)}` : `/pages/orders/detail?id=${encodeURIComponent(order.id)}` });
}
function amountLabel(order: UserOrderRow) {
  return order.paidAt ? '实付' : order.status === 'pending-payment' ? '应付' : '未支付';
}
function countdownText(order: UserOrderRow) {
  if (!order.timeoutAt) return '待支付';
  const remaining = new Date(order.timeoutAt).getTime() - now.value;
  if (remaining <= 0) return '支付超时，订单即将关闭';
  return `剩 ${Math.floor(remaining / 60000)}:${String(Math.floor((remaining % 60000) / 1000)).padStart(2, '0')} 自动关闭`;
}
async function pay(order: UserOrderRow) {
  if (order.businessType === "parcel") {
    open(order);
    return;
  }
  if (paying.value) return;
  paying.value = order.key;
  const owner = `${session.user?.id}:${session.user?.campusId}`;
  try {
    const paid = order.businessType === 'night' ? await startNightPayFlow(order.id, order.storeId) : await startPayFlow(order.id);
    if (owner !== `${session.user?.id}:${session.user?.campusId}`) return;
    if (paid) {
      if (order.businessType === 'day') useCartStore().clearLocal();
      uni.showToast({ title: '支付成功', icon: 'success' });
      await load();
    } else { uni.showToast({ title: '支付未完成，可继续支付', icon: 'none' }); open(order); }
  } catch { /* 原支付流程提示错误，订单保留，可进入详情重试。 */ }
  finally { paying.value = ''; }
}
function formatOrderDate(iso: string) {
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms)) return '—';
  const dt = new Date(ms + 8 * 3600000).toISOString();
  const nowYear = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 4);
  return dt.slice(0, 4) === nowYear
    ? `${dt.slice(5, 10)} ${dt.slice(11, 16)}`
    : `${dt.slice(0, 10)} ${dt.slice(11, 16)}`;
}
onShow(() => { void preloadPayTemplates(); void load(); });
onHide(() => { generation++; loading.value = false; loadingMore.value = false; });
onReachBottom(() => { void load(active.value, true); });
onPullDownRefresh(async () => { try { await load(); } finally { uni.stopPullDownRefresh(); } });
</script>
<template>
  <view class="page">
    <view v-if="channels.length" class="order-channels"><button v-for="c in channels" :key="c[0]" :class="{ selected: channel === c[0] }" @tap="selectChannel(c[0]!)">{{ c[1] }}</button></view>
    <scroll-view scroll-x class="tabs"><view class="tabs__inner"><view v-for="t in tabs" :key="t[0]" class="tab" :class="{ 'tab--active': active === t[0] }" @tap="selectStatus(t[0]!)">{{ t[1] }}</view></view></scroll-view>
    <view v-if="partial.length" class="order-warning"><text>{{ partial.map(c => c === 'night' ? '夜宵' : c === 'parcel' ? '跑腿' : '白天').join('、') }}订单加载失败，当前列表不完整</text><button @tap="load()">重新加载</button></view>
    <view v-if="error" class="empty" @tap="load()"><text class="empty__mark">!</text><text class="empty__title">订单加载失败</text><text class="muted">点击重试，订单不会丢失</text></view>
    <view v-else-if="loading" class="orders-skeleton"><view v-for="n in 3" :key="n" class="skeleton-block" /></view>
    <view v-else-if="!orders.length && !partial.length" class="empty"><text class="empty__title">这里还没有订单</text><text class="muted">{{ channels.length ? '商城与跑腿订单都会显示在这里' : '下单后可在这里查看订单进度' }}</text></view>
    <template v-else>
      <view v-for="order in orders" :key="order.key" class="order card" @tap="open(order)">
        <view class="order__head">
          <view class="order__head-left">
            <text v-if="channels.length" class="order-channel" :class="{ night: order.businessType === 'night', parcel: order.businessType === 'parcel' }">{{ order.businessType === 'night' ? '夜宵单' : order.businessType === 'parcel' ? '跑腿单' : '白天单' }}</text>
            <text class="order__time">{{ formatOrderDate(order.createdAt) }}</text>
          </view>
          <text class="order__status">{{ order.statusText }}</text>
        </view>
        <view v-if="order.businessType === 'parcel'" class="order__parcel">
          <text class="order__parcel-route">{{ order.deliveryText }}</text>
          <text class="order__parcel-spec">{{ order.items[0]?.name || '跑腿服务' }}</text>
        </view>
        <view v-else class="order__goods"><image v-for="(line, index) in order.items.slice(0, 3)" :key="`${line.id}:${index}`" :src="line.image" mode="aspectFit" /><text class="muted">共 {{ order.items.reduce((n, i) => n + i.quantity, 0) }} 件</text></view>
        <view class="order__bottom"><text>{{ order.businessType === 'parcel' ? '点击查看取件与收货进度' : order.deliveryText }}</text><text class="order__price">{{ amountLabel(order) }} ¥{{ fenToYuan(order.payableAmount) }}</text></view>
        <view v-if="order.status === 'pending-payment'" class="order__pay" @tap.stop><text class="order__countdown">{{ countdownText(order) }}</text><button class="order__pay-btn" :disabled="!!paying" @tap="pay(order)">{{ paying === order.key ? '正在支付…' : '去支付' }}</button></view>
      </view>
      <view v-if="moreError" class="order-warning" @tap="load(active, true)">加载更多失败，点击重试</view>
      <view v-else-if="orders.length && !partial.length" class="list-foot">{{ loadingMore ? '加载中…' : orders.length >= total ? '没有更多了' : '上拉加载更多' }}</view>
    </template>
  </view>
</template>
<style scoped lang="scss">
@import "../../styles/theme.scss";
.page {
  /* IKAHBQ：订单降级普通页（购物车让位 Tab），无自绘 TabBar，留常规底部呼吸 */
  padding-bottom: calc(30rpx + env(safe-area-inset-bottom));
}
.tabs {
  white-space: nowrap;
  margin-bottom: 26rpx;
}
.tabs__inner {
  display: flex;
  gap: 14rpx;
}
.tab {
  min-height: 72rpx;
  padding: 14rpx 28rpx;
  border-radius: 36rpx;
  background: #fff;
  border: 2rpx solid $line;
  display: flex;
  align-items: center;
}
.tab--active {
  background: $primary;
  color: #fff;
  border-color: $primary;
  font-weight: 800;
  box-shadow: 0 8rpx 18rpx rgba(37, 185, 90, 0.18);
}
.order {
  padding: 28rpx;
  margin-bottom: 22rpx;
}
.order__head,
.order__bottom {
  display: flex;
  justify-content: space-between;
  gap: 16rpx;
}
.order__head {
  align-items: center;
  font-weight: 800;
}
.order__head-left {
  display: flex;
  align-items: center;
  min-width: 0;
}
.order__time {
  font-size: 25rpx;
  font-weight: 700;
  color: #526158;
  font-variant-numeric: tabular-nums;
}
.order__status {
  color: $primary-dark;
  background: $primary-soft;
  padding: 5rpx 12rpx;
  border-radius: 14rpx;
  white-space: nowrap;
}
.order__goods {
  display: flex;
  align-items: center;
  gap: 12rpx;
  margin: 24rpx 0;
}
.order__goods image {
  width: 110rpx;
  height: 110rpx;
  background: $primary-soft;
  border-radius: 20rpx;
}
.order__goods .muted {
  margin-left: auto;
}
.order__bottom {
  font-size: 23rpx;
  border-top: 2rpx dashed $line;
  padding-top: 20rpx;
}
.order__price {
  font-weight: 900;
  color: #ff4d18;
}
.order__pay {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
  margin-top: 20rpx;
}
.order__countdown {
  font-size: 22rpx;
  color: #b1560f;
}
.order__pay-btn {
  /* 热区提至 88rpx 标准（IK9AWL），视觉字号不变 */
  min-height: 88rpx;
  line-height: 88rpx;
  margin: 0;
  padding: 0 34rpx;
  background: $primary;
  color: #fff;
  font-size: 24rpx;
  font-weight: 800;
  border-radius: 44rpx;
}
.order__pay-btn[disabled] {
  opacity: 0.6;
}
.orders-skeleton {
  padding-top: 10rpx;
}
.skeleton-block {
  height: 240rpx;
}
.list-foot {
  text-align: center;
  color: $muted;
  font-size: 22rpx;
  padding: 20rpx 0 10rpx;
}
.empty {
  text-align: center;
  padding-top: 140rpx;
}
.empty__mark {
  display: flex;
  width: 160rpx;
  height: 160rpx;
  margin: auto;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: $primary-soft;
  border: 5rpx solid $primary;
  color: $primary-dark;
  font-size: 52rpx;
  font-weight: 900;
}
.empty__title {
  display: block;
  font-size: 36rpx;
  font-weight: 900;
  margin: 40rpx 0 10rpx;
}
.order-channels { display: flex; gap: 16rpx; margin-bottom: 22rpx; }
.order-channels button { margin: 0; font-size: 25rpx; line-height: 64rpx; border-radius: 32rpx; background: #eaf1e8; color: #365e43; }
.order-channels button.selected { background: #214e35; color: #fff; }
.order-channel { display: inline-block; padding: 4rpx 12rpx; margin-right: 12rpx; border-radius: 12rpx; background: #e8f3e8; color: #315c3f; font-size: 22rpx; }
.order-channel.night { background: #253f31; color: #ffe0a0; }
.order-channel.parcel { background: #e6f7ec; color: #0f7a38; font-weight: 700; }
.order__parcel {
  margin: 20rpx 0 18rpx;
  padding: 20rpx 22rpx;
  border-radius: 18rpx;
  background: #f6fbf8;
  border: 1px solid #e0ece4;
  display: flex;
  flex-direction: column;
  gap: 8rpx;
}
.order__parcel-route {
  font-size: 28rpx;
  font-weight: 800;
  color: #13221a;
}
.order__parcel-spec {
  font-size: 23rpx;
  color: #476855;
  font-weight: 600;
}
.order-warning { padding: 22rpx; background: #fff2d6; color: #725829; font-size: 24rpx; border-radius: 20rpx; margin-bottom: 20rpx; }
.order-warning button { font-size: 24rpx; margin-top: 14rpx; }
</style>
