<script setup lang="ts">
import { preloadPayTemplates } from "../../utils/payment";
import OrderSupportGroup from "../../components/OrderSupportGroup.vue";
import OrderTimelineCard from "../../components/OrderTimelineCard.vue";
import { computed, onUnmounted, ref, watch } from "vue";
import { onHide, onLoad, onShareAppMessage, onShow } from "@dcloudio/uni-app";
import { ApiError } from "../../api/request";
import { nightApi } from "../../api/night";
import { useSessionStore } from "../../stores/session";
import { fenToYuan } from "../../utils/money";
import { startNightPayFlow } from "../../utils/nightPayment";
import type { NightOrder } from "../../types/night";
import { nightDate } from '../../utils/nightDate';
import ServiceSheet from '../../components/ServiceSheet.vue';

/**
 * 夜宵订单详情（IKSW1F）：夜宵单独立标识 + 轻量状态时间线。
 * - 待支付：继续支付（timeoutAt 倒计时）/ 取消（直接关单）；
 * - 已支付未接单：取消（货款原路退回）；
 * - 已送达：确认收货（completed，佣金转待结算）；
 * - 已送达/已完成：售后申请（一期轻量：类型+文字描述，退款服务端处理）；
 * - 售后处理中（afterSaleStatus=requested）：徽标提示 + 隐藏重复入口。
 */
const session = useSessionStore();
onShareAppMessage(() => {
  const o = order.value;
  const campusId = session.user?.campusId || "";
  const qs = campusId ? `&campus=${encodeURIComponent(campusId)}` : "";
  if (o) {
    const first = o.items?.[0]?.name || "夜宵好物";
    const qty = o.items?.reduce((s, it) => s + (it.quantity || 1), 0) || 1;
    return {
      title: `🌙 我在夜宵店点了 ${first}${qty > 1 ? `等 ${qty} 件` : ""}，宿舍夜宵走起！`,
      imageUrl: "/static/logo.png",
      path: `/pages/orders/shared?type=night&id=${encodeURIComponent(o.id)}${qs}`,
    };
  }
  return {
    title: "🌙 夜宵店订单分享",
    imageUrl: "/static/logo.png",
    path: "/pages/index/index",
  };
});
const orderId = ref("");
const order = ref<NightOrder>();
const paying = ref(false);
const confirming = ref(false);
const cancelling = ref(false);
const serviceOpen = ref(false);
const loading = ref(true);
const error = ref(false);
const errorText = ref('网络异常，请点击重试');
let refreshGeneration = 0;
const nowTick = ref(Date.now());
let pageVisible = false;
let payTimer: ReturnType<typeof setInterval> | undefined;
function shouldTickPay() {
  return (
    order.value?.status === "pending-payment" &&
    !!order.value.timeoutAt &&
    Date.parse(order.value.timeoutAt) > Date.now()
  );
}
function stopPayTimer() {
  if (payTimer !== undefined) {
    clearInterval(payTimer);
    payTimer = undefined;
  }
}
function syncPayTimer() {
  if (!pageVisible || !shouldTickPay()) {
    stopPayTimer();
    return;
  }
  if (payTimer === undefined) {
    nowTick.value = Date.now();
    payTimer = setInterval(() => {
      nowTick.value = Date.now();
      if (!shouldTickPay()) stopPayTimer();
    }, 1000);
  }
}
watch(() => `${order.value?.status || ""}:${order.value?.timeoutAt || ""}`, syncPayTimer);
onHide(() => {
  pageVisible = false;
  stopPayTimer();
});
onUnmounted(() => {
  pageVisible = false;
  stopPayTimer();
});

onLoad((q) => {
  orderId.value = String(q?.id || "");
});
onShow(() => {
  pageVisible = true;
  nowTick.value = Date.now();
  syncPayTimer();
  void preloadPayTemplates();
  refresh();
});
async function refresh() {
  const generation = ++refreshGeneration;
  if (!orderId.value) { error.value = true; errorText.value = '缺少订单信息，请从订单列表重新进入'; loading.value = false; return; }
  loading.value = !order.value;
  error.value = false;
  try {
    const result = await nightApi.order(orderId.value);
    if (generation === refreshGeneration) order.value = result;
  } catch (e) {
    if (generation === refreshGeneration) { error.value = true; errorText.value = e instanceof ApiError && e.status === 404 ? '订单不存在或无权查看，可返回订单列表' : '网络异常，请点击重试'; }
  } finally {
    if (generation === refreshGeneration) loading.value = false;
  }
}
/** 待支付倒计时（timeoutAt 服务端下发） */
function countdownText(): string {
  const timeoutAt = order.value?.timeoutAt;
  if (!timeoutAt) return "";
  const remaining = new Date(timeoutAt).getTime() - nowTick.value;
  if (remaining <= 0) return "支付超时，订单即将关闭";
  const minutes = Math.floor(remaining / 60_000);
  const seconds = Math.floor((remaining % 60_000) / 1000);
  return `剩 ${minutes}:${String(seconds).padStart(2, "0")} 自动关闭`;
}
async function payAgain() {
  if (!order.value || paying.value || cancelling.value || confirming.value) return;
  paying.value = true;
  try {
    const paid = await startNightPayFlow(order.value.id, order.value.store?.id);
    if (paid) {
      uni.showToast({ title: "支付成功", icon: "success" });
      uni.redirectTo({ url: `/pages/checkout/success?id=${order.value.id}&businessType=night` });
    } else {
      uni.showToast({ title: "支付未完成，可稍后再试", icon: "none" });
      await refresh();
    }
  } catch {
    // 支付查询失败时保留原订单，刷新可在网络恢复后继续支付。
    await refresh();
  } finally {
    paying.value = false;
  }
}
/** 取消：待支付直接关单；已支付未接单全额原路退款（接单后不可取消） */
async function cancel() {
  if (!order.value || cancelling.value || paying.value || confirming.value) return;
  const paid = !!order.value.paidAt;
  cancelling.value = true;
  refreshGeneration++;
  try {
  const res = await uni.showModal({
    title: "确认取消订单？",
    confirmText: '确认取消',
    cancelText: '暂不取消',
    content: paid
      ? "已支付未接单，取消后货款将原路退回"
      : "订单尚未支付，取消后将直接关闭",
  });
  if (!res.confirm) return;
    const result = await nightApi.cancelOrder(order.value.id, "用户取消");
    refreshGeneration++;
    order.value = result;
    const state = order.value.refund?.status;
    const cancelled = ['cancelled', 'refunded'].includes(order.value.status);
    uni.showToast({ title: state === 'failed' ? '退款未完成，可重试' : order.value.status === 'cancelling' ? '退款处理中' : cancelled ? '订单已取消' : '订单状态已更新，请核对后再取消', icon: cancelled ? 'success' : 'none' });
  } catch { await refresh(); }
  finally { cancelling.value = false; }
}
async function confirmReceipt() {
  if (!order.value || confirming.value || paying.value || cancelling.value) return;
  confirming.value = true;
  refreshGeneration++;
  try {
  const res = await uni.showModal({
    title: "确认收货？",
    confirmText: '确认收货',
    cancelText: '再等等',
    content: "确认后订单完成，楼长佣金随之结算",
  });
  if (!res.confirm) return;
    const result = await nightApi.confirmOrder(order.value.id);
    refreshGeneration++;
    order.value = result;
    uni.showToast({ title: "已完成", icon: "success" });
  } catch {
    // request 层提示网络或业务失败；保留原订单供刷新重试。
  } finally {
    confirming.value = false;
  }
}
function openAfterSale() {
  uni.navigateTo({ url: `/pages/after-sales/apply?orderId=${encodeURIComponent(orderId.value)}&businessType=night` });
}
function backHome() {
  uni.switchTab({
    url: "/pages/index/index",
    fail: () => uni.reLaunch({ url: "/pages/index/index" }),
  });
}
const canAfterSale = () =>
  !!order.value &&
  ["delivered", "completed"].includes(order.value.status) &&
  !order.value.afterSaleStatus;
const timelineSteps = computed(() =>
  (order.value?.timeline || []).map((step) => ({
    key: step.key,
    title: step.title,
    description: step.description,
    timeText:
      step.time || step.key === "submit"
        ? nightDate(step.time || order.value!.createdAt)
        : "",
    images: step.proof?.images?.length ? step.proof.images : step.images,
  })),
);
</script>

<template>
  <view v-if="error" class="page detail"
    ><view class="detail-retry card" @tap="refresh"
      ><text class="detail-retry__title">夜宵订单加载失败</text
      ><text class="muted">{{ errorText }}</text></view
    ><button class="bar-btn bar-btn--soft" @tap="uni.redirectTo({ url: '/pages/night/orders' })">返回夜宵订单</button
    ></view
  >
  <view v-else-if="loading && !order" class="page detail"
    ><view class="detail-skeleton"
      ><view v-for="n in 3" :key="n" class="skeleton-block" /></view
  ></view>
  <view v-else-if="order" class="page detail"
    ><!-- 夜宵单状态头：夜色渐变与白天单强区分 -->
    <view class="status"
      ><view class="status__row"
        ><text class="status__eyebrow">🌙 夜宵订单</text
        ><text
          v-if="['requested', 'refund-processing'].includes(order.afterSaleStatus || '')"
          class="status__sale"
          >{{ order.afterSaleStatus === 'refund-processing' ? '退款处理中' : '售后处理中' }}</text
        ></view
      ><text class="status__title">{{ order.statusText }}</text
      ><text class="status__sub">{{
        order.status === "pending-payment"
          ? countdownText() || "15 分钟内完成支付，超时订单将自动关闭"
          : order.status === "pending-accept"
            ? "楼长确认后立即配送，请保持手机畅通"
            : order.status === "delivering"
              ? "楼长正在送往寝室的路上"
              : order.status === "delivered"
                ? "已送达寝室门口，请确认收货"
                : order.status === "cancelled"
                  ? order.cancelReason || "订单已取消"
                  : order.status === 'refunded'
                    ? '退款结果已核实，可在下方查看明细'
                    : order.status === 'cancelling'
                      ? '退款正在核对，确认到账后会更新状态'
                      : order.status === 'exception'
                        ? '支付结果需核对，请联系校区客服处理'
                  : "感谢信任，夜宵愉快"
      }}</text></view
    >
    <view v-if="order.refund" class="card refund-note">
      <text class="refund-note__title">{{ order.refund.status === 'succeeded' ? '退款已到账' : order.refund.status === 'failed' ? '退款未完成' : '退款正在核对' }} · ¥{{ fenToYuan(order.refund.amount) }}</text>
      <text>{{ order.refund.message || (order.refund.status === 'succeeded' ? '款项已按原支付路径退回' : '到账以渠道确认为准，请稍后刷新查看') }}</text>
      <button v-if="!['succeeded', 'failed'].includes(order.refund.status)" class="bar-btn bar-btn--soft" @tap="refresh">刷新退款进度</button>
    </view>
    <OrderSupportGroup :qrcode="order.support?.groupQrcode" :tip="order.support?.groupTip" />
    <!-- 时间线：服务端 timeline 透传（submit/paid/accept/delivered/completed…） -->
    <OrderTimelineCard :steps="timelineSteps" variant="night" />
    <view class="address card"
      ><text class="address__label">送达寝室</text
      ><text class="address__main"
        >{{ order.address.buildingName }} · {{ order.address.room }}</text
      ><text class="muted"
        >{{ order.address.contactName }} {{ order.address.phone }}</text
      ></view
    ><view class="summary card"
      ><view v-for="line in order.items" :key="line.nightProductId"
        ><text>{{ line.name }} × {{ line.quantity }}</text
        ><text>¥{{ fenToYuan(line.price * line.quantity) }}</text></view
      ><view
        ><text>配送费</text
        ><text>¥{{ fenToYuan(order.deliveryFee) }}</text></view
      ><view v-if="order.couponDiscount > 0" class="summary__coupon"
        ><text>{{ order.couponSnapshot?.name || "夜宵券" }}</text
        ><text>−¥{{ fenToYuan(order.couponDiscount) }}</text></view
      ><view class="summary__total"
        ><text>{{ order.paidAt ? "实付" : order.status === 'pending-payment' ? "待付" : "未支付" }}</text
        ><text>¥{{ fenToYuan(order.payableAmount) }}</text></view
      ><text class="muted summary__no">夜宵单号 {{ order.orderNo }}</text></view
    >
    <view class="order-contact card">
      <button v-if="order.deliveryContact" @tap="uni.makePhoneCall({ phoneNumber: order.deliveryContact.phone })">联系楼长 · {{ order.deliveryContact.name }}</button>
      <button @tap="serviceOpen = true">联系校区客服</button>
    </view>
    <ServiceSheet :visible="serviceOpen" :contact="order.support || { phone: '', qrcode: '', kfUrl: '', corpId: '' }" @close="serviceOpen = false" />
    <!-- 操作区吸底：语义配色沿用白天单（绿=推进/资金、白底描边=逆向、浅绿=导航） -->
    <view class="action-bar"
      ><view class="action-bar__row"
        ><button
          v-if="order.status === 'pending-payment' || order.status === 'pending-accept'"
          class="bar-btn bar-btn--ghost"
          :disabled="cancelling || paying || confirming || order.afterSaleStatus === 'refund-processing'"
          @tap="cancel"
        >
          {{ order.paidAt ? "取消并退款" : "取消订单" }}</button
        ><button
          v-if="order.status !== 'pending-payment'"
          class="bar-btn bar-btn--soft"
          @tap="backHome"
        >
          返回首页</button
        ><button
          v-if="order.status === 'pending-payment'"
          class="bar-btn bar-btn--primary"
          :disabled="paying || cancelling || confirming"
          @tap="payAgain"
        >
          {{ paying ? "正在拉起支付…" : "继续支付" }}</button
        ><button
          v-if="order.status === 'delivered'"
          class="bar-btn bar-btn--primary"
          :disabled="confirming || paying || cancelling"
          @tap="confirmReceipt"
        >
          {{ confirming ? "正在确认…" : "确认收货" }}</button
        ></view
      ><!-- 售后 / 分享入口 -->
      <view class="action-bar__svc"
        ><button v-if="canAfterSale()" class="svc-btn" @tap="openAfterSale"
          ><view class="svc-icon svc-icon--shield" /><text>申请售后（缺货／破损等）</text></button
        ><button class="svc-btn" open-type="share"
          ><text>分享订单</text></button
        ></view
      ></view
    >
  </view>
</template>

<style scoped lang="scss">
@import "../../styles/order-detail.scss";
.page.detail {
  padding-bottom: calc(220rpx + env(safe-area-inset-bottom));
}
.status {
  background: linear-gradient(135deg, #1e2520 0%, #17332a 70%, #0d5d31 160%);
  color: #fff;
  border-radius: 34rpx;
  padding: 42rpx;
  margin-bottom: 24rpx;
  box-shadow: 0 14rpx 32rpx rgba(10, 34, 24, 0.26);
}
.refund-note { margin-bottom: 24rpx; padding: 28rpx; display: flex; flex-direction: column; gap: 16rpx; color: #617168; font-size: 25rpx; }
.refund-note__title { color: #1d4937; font-weight: 800; font-size: 29rpx; }
.status__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
}
.status__eyebrow {
  color: #ffe082;
  font-weight: 800;
}
.status__sale {
  padding: 6rpx 18rpx;
  border-radius: 999rpx;
  background: rgba(255, 122, 33, 0.18);
  border: 2rpx solid rgba(255, 122, 33, 0.5);
  color: #ffb37e;
  font-size: 21rpx;
  font-weight: 700;
}
.address {
  border-left: 7rpx solid #17332a;
}
.address__label {
  color: #1d5c3c;
}
.summary__no {
  display: block;
  padding-top: 14rpx;
  font-size: 21rpx;
}
.order-contact { display: flex; gap: 18rpx; margin-top: 24rpx; padding: 12rpx 24rpx; }
.order-contact button { flex: 1; min-height: 44px; display: flex; align-items: center; justify-content: center; font-size: 26rpx; line-height: 1.4; color: #335e40; background: transparent; padding: 12rpx 0; }
.order-contact button::after { border: none; }
.svc-btn {
  min-width: 320rpx;
}
</style>
