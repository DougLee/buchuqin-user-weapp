<script setup lang="ts">
import { computed, ref } from "vue";
import {
  parcelApi,
  type ParcelEarning,
  type ParcelEarningBill,
  type ParcelEarningSummary,
} from "../../api/parcel";
import { money, modeLabels, sizeLabels, useRefresh, timeText, detail } from "./ui";
import ParcelDock from "./ParcelDock.vue";
import ParcelTakeBar from "./ParcelTakeBar.vue";
type View = "orders" | "bills";
const view = ref<View>("orders");
const orders = ref<ParcelEarning[]>([]);
const bills = ref<ParcelEarningBill[]>([]);
const summary = ref<ParcelEarningSummary>({ settled: 0, pending: 0, estimated: 0, totalOrders: 0, completedOrders: 0, activeOrders: 0 });
const total = ref(0),
  page = ref(1),
  more = ref(false);
const count = computed(() => (view.value === "orders" ? orders.value.length : bills.value.length));
let revision = 0;
async function read(n: number, current: () => boolean) {
  if (view.value === "orders") {
    const result = await parcelApi.earnings(n);
    if (!current()) return;
    if (result.summary) summary.value = result.summary;
    orders.value = n === 1 ? result.list : [...orders.value, ...result.list];
    total.value = result.total;
  } else {
    const result = await parcelApi.earningBills(n);
    if (!current()) return;
    if (result.summary) summary.value = result.summary;
    bills.value = n === 1 ? result.list : [...bills.value, ...result.list];
    total.value = result.total;
  }
  page.value = n;
}
function clear() {
  revision++;
  orders.value = [];
  bills.value = [];
  total.value = 0;
  page.value = 1;
  more.value = false;
}
const { loading, failed, refresh } = useRefresh(async (current) => {
  const version = ++revision;
  await read(1, () => current() && version === revision);
}, clear);
function select(nextView: View) {
  if (view.value === nextView) return;
  clear();
  view.value = nextView;
  void refresh();
}
async function next() {
  if (more.value || count.value >= total.value) return;
  const version = revision;
  more.value = true;
  try {
    await read(page.value + 1, () => version === revision);
  } catch {
  } finally {
    if (version === revision) more.value = false;
  }
}

const orderStates: Record<string, string> = {
  estimated: "预计收益",
  pending: "待结算",
  billed: "已计入周账",
  paid: "已打款",
};
function billState(b: ParcelEarningBill) {
  if (b.status === "paid") return "已到账";
  if (b.status === "processing") return "打款中";
  if (b.status === "no_payment") return "本期无应付";
  return "待付款";
}
</script>
<template>
  <view class="page parcel-page parcel-page--dock">
    <view class="earn-takebar">
      <ParcelTakeBar active="earnings" />
    </view>

    <view class="earn-hero">
      <view class="earn-hero__top">
        <view>
          <text class="earn-hero__label">待结算总金额（元）</text>
          <text class="earn-hero__main">¥{{ money(summary.pending) }}</text>
        </view>
        <view class="earn-hero__pill">
          <text class="earn-hero__count">共 {{ summary.totalOrders ?? total }} 单</text>
          <text class="earn-hero__sub">完成 {{ summary.completedOrders ?? 0 }} · 进行中 {{ summary.activeOrders ?? 0 }}</text>
        </view>
      </view>
      <view class="earn-hero__grid">
        <view class="earn-hero__stat">
          <text class="earn-hero__stat-label">进行中预计</text>
          <text class="earn-hero__stat-val">¥{{ money(summary.estimated) }}</text>
        </view>
        <view class="earn-hero__divider" />
        <view class="earn-hero__stat">
          <text class="earn-hero__stat-label">累计已到账</text>
          <text class="earn-hero__stat-val">¥{{ money(summary.settled) }}</text>
        </view>
      </view>
    </view>

    <view class="p-segment">
      <button class="p-segment__item" :class="{ active: view === 'orders' }" @tap="select('orders')">订单收益</button>
      <button class="p-segment__item" :class="{ active: view === 'bills' }" @tap="select('bills')">每周收款</button>
    </view>

    <view v-if="failed" class="parcel-card parcel-empty" @tap="refresh">
      <view class="parcel-empty__badge">!</view>
      <text class="parcel-empty__title">收益加载失败</text>
      <text class="parcel-sub">点击重试</text>
    </view>
    <view v-else-if="loading" class="parcel-card parcel-empty">
      <text class="parcel-sub">加载中…</text>
    </view>
    <template v-else>
      <template v-if="view === 'orders'">
        <view v-for="e in orders" :key="e.id || e.orderId" class="parcel-card earn-card" @tap="detail(e.orderId)">
          <view class="parcel-head">
            <text class="parcel-badge earn-status" :class="{ 'parcel-badge--warn': e.status === 'frozen' || e.status === 'held' || e.status === 'unknown' }">
              {{ e.billPeriod ? "已计入周账" : orderStates[e.status] || "待结算" }}
            </text>
            <text class="p-money earn-amount">+¥{{ money(e.amount) }}</text>
          </view>
          <view v-if="e.stationName || e.buildingName" class="earn-route">
            <text class="earn-route__text">{{ e.stationName || "取件点" }} → {{ e.buildingName || "收货楼栋" }}</text>
            <view class="p-tags earn-tags">
              <text v-if="(e.packageCount ?? 1) > 1" class="p-tag p-tag--accent">共 {{ e.packageCount }} 件</text>
              <text v-else-if="e.size" class="p-tag p-tag--accent">{{ sizeLabels[e.size] || e.size }}</text>
              <text v-if="e.mode" class="p-tag" :class="{ 'p-tag--room': e.mode === 'room' }">{{ modeLabels[e.mode] || e.mode }}</text>
              <text v-if="e.contactMask" class="p-tag">{{ e.contactMask }}</text>
            </view>
          </view>
          <view class="earn-meta">
            <text class="parcel-sub">
              {{ e.billPeriod ? `账期 ${e.billPeriod} 起` : timeText(e.createdAt) }}
              <template v-if="e.billPeriod && e.createdAt"> · {{ timeText(e.createdAt) }}</template>
              <text v-if="e.shortNo || e.orderId" class="earn-short-no"> · #{{ e.shortNo || e.orderId.slice(-6).toUpperCase() }}</text>
            </text>
            <view class="earn-detail-btn">订单详情</view>
          </view>
        </view>
      </template>
      <template v-else>
        <view v-for="b in bills" :key="b.id" class="parcel-card">
          <view class="parcel-head" style="margin-bottom: 10rpx">
            <view>
              <text class="parcel-title">{{ b.period }} 起周账</text>
              <text v-if="b.campusName" class="parcel-sub">{{ b.campusName }}</text>
            </view>
            <text class="parcel-badge" :class="{ 'parcel-badge--warn': b.status !== 'paid' }">{{ billState(b) }}</text>
          </view>
          <view class="parcel-row">
            <text class="p-label">本期应付</text>
            <text class="p-val">¥{{ money(b.payable) }}</text>
          </view>
          <view v-if="b.status === 'paid' && b.transferAmount != null" class="parcel-row">
            <text class="p-label">实际到账</text>
            <text class="p-money" style="font-size: 34rpx">¥{{ money(b.transferAmount) }}</text>
          </view>
          <text v-if="b.status === 'processing' && b.transferAmount != null" class="parcel-line">已发起转账 ¥{{ money(b.transferAmount) }}</text>
          <text v-if="b.status === 'paid' && b.paidAt" class="parcel-sub" style="margin-top: 10rpx">付款时间 {{ timeText(b.paidAt) }}</text>
        </view>
      </template>
      <view v-if="!count" class="parcel-card parcel-empty">
        <view class="parcel-empty__badge">¥</view>
        <text class="parcel-empty__title">{{ view === "orders" ? "暂无跑腿收益记录" : "暂无已出周账" }}</text>
        <text class="parcel-sub">完成取送任务后收益会自动记录并按周结算</text>
      </view>
      <button v-if="count < total" class="parcel-secondary" style="width: 100%" :disabled="more" @tap="next">
        {{ more ? "加载中…" : "加载更多" }}
      </button>
    </template>
    <ParcelDock active="take" />
  </view>
</template>
<style scoped lang="scss">
@import "./parcel.scss";
.earn-takebar {
  margin-bottom: 18rpx;
}
.earn-hero {
  margin-bottom: 22rpx;
  padding: 28rpx 28rpx 22rpx;
  border-radius: 26rpx;
  background: linear-gradient(135deg, #0d5e2f 0%, #168042 62%, #1d9a50 100%);
  color: #fff;
  box-shadow: 0 12rpx 32rpx rgba(13, 94, 47, 0.22);
}
.earn-hero__top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16rpx;
}
.earn-hero__label {
  display: block;
  font-size: 23rpx;
  color: rgba(255, 255, 255, 0.82);
}
.earn-hero__main {
  display: block;
  margin-top: 6rpx;
  font-size: 52rpx;
  font-weight: 800;
  letter-spacing: -1rpx;
  font-variant-numeric: tabular-nums;
}
.earn-hero__pill {
  text-align: right;
  padding: 10rpx 18rpx;
  border-radius: 18rpx;
  background: rgba(255, 255, 255, 0.16);
}
.earn-hero__count {
  display: block;
  font-size: 28rpx;
  font-weight: 800;
}
.earn-hero__sub {
  display: block;
  margin-top: 4rpx;
  font-size: 20rpx;
  color: rgba(255, 255, 255, 0.84);
}
.earn-hero__grid {
  margin-top: 22rpx;
  padding-top: 18rpx;
  border-top: 1px solid rgba(255, 255, 255, 0.18);
  display: flex;
  align-items: center;
}
.earn-hero__stat {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 4rpx;
}
.earn-hero__divider {
  width: 1px;
  height: 44rpx;
  background: rgba(255, 255, 255, 0.2);
  margin: 0 22rpx;
}
.earn-hero__stat-label {
  font-size: 22rpx;
  color: rgba(255, 255, 255, 0.78);
}
.earn-hero__stat-val {
  font-size: 32rpx;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}
.earn-card {
  display: flex;
  flex-direction: column;
  gap: 12rpx;
}
.earn-amount {
  font-size: 36rpx;
}
.earn-route {
  display: flex;
  flex-direction: column;
  gap: 10rpx;
}
.earn-route__text {
  font-size: 29rpx;
  font-weight: 800;
  color: $p-deep;
  line-height: 1.35;
}
.earn-tags {
  margin-top: 0;
}
.earn-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12rpx;
  padding-top: 10rpx;
  border-top: 1px dashed #e3ede6;
}
.earn-short-no {
  font-size: 21rpx;
  color: #93a198;
  font-variant-numeric: tabular-nums;
}
.earn-status {
  font-size: 26rpx;
  font-weight: 800;
  padding: 8rpx 18rpx;
  border-radius: 14rpx;
}
.earn-detail-btn {
  flex: none;
  min-width: 136rpx;
  height: 54rpx;
  padding: 0 22rpx;
  border-radius: 999rpx;
  background: #ecfdf5;
  border: 2rpx solid #86efac;
  color: #15803d;
  font-size: 23rpx;
  font-weight: 800;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  white-space: nowrap;
}
</style>
