<script setup lang="ts">
import { computed, ref } from "vue";
import {
  parcelApi,
  type ParcelEarning,
  type ParcelEarningBill,
} from "../../api/parcel";
import { money, useRefresh, timeText, detail } from "./ui";
import ParcelDock from "./ParcelDock.vue";
type View = "orders" | "bills";
const view = ref<View>("orders");
const orders = ref<ParcelEarning[]>([]);
const bills = ref<ParcelEarningBill[]>([]);
const total = ref(0),
  page = ref(1),
  more = ref(false);
const count = computed(() =>
  view.value === "orders" ? orders.value.length : bills.value.length,
);
let revision = 0;
async function read(n: number, current: () => boolean) {
  if (view.value === "orders") {
    const result = await parcelApi.earnings(n);
    if (!current()) return;
    orders.value = n === 1 ? result.list : [...orders.value, ...result.list];
    total.value = result.total;
  } else {
    const result = await parcelApi.earningBills(n);
    if (!current()) return;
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
    /* The request displays the error; the same page remains available. */
  } finally {
    if (version === revision) more.value = false;
  }
}

const orderStates: Record<string, string> = {
  estimated: "预计收益",
  pending: "预计收益",
  frozen: "冻结中",
  eligible: "待结算",
  held: "争议待核",
  adjustment: "收益调整",
  unknown: "付款待核",
};
function billState(b: ParcelEarningBill) {
  if (b.status === "paid")
    return b.transferAmount == null ? "到账金额待核" : "已核实到账";
  if (b.status === "processing") return "到账待核";
  if (b.status === "no_payment") return "本期无应付";
  return "待付款";
}
function difference(b: ParcelEarningBill) {
  return b.status === "paid" && b.transferAmount != null
    ? b.payable - b.transferAmount
    : 0;
}
</script>
<template>
  <view class="page parcel-page parcel-page--dock">
    <view class="p-segment">
      <button
        class="p-segment__item"
        :class="{ active: view === 'orders' }"
        @tap="select('orders')"
      >
        订单收益
      </button>
      <button
        class="p-segment__item"
        :class="{ active: view === 'bills' }"
        @tap="select('bills')"
      >
        每周收款
      </button>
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
        <view
          v-for="e in orders"
          :key="e.id || e.orderId"
          class="parcel-card earn-card"
          @tap="detail(e.orderId)"
        >
          <view class="parcel-head">
            <text
              class="parcel-badge"
              :class="{
                'parcel-badge--warn':
                  e.status === 'frozen' ||
                  e.status === 'held' ||
                  e.status === 'unknown',
              }"
              >{{
                e.billPeriod ? "已计入周账" : orderStates[e.status] || "待结算"
              }}</text
            >
            <text class="p-money earn-amount">¥{{ money(e.amount) }}</text>
          </view>
          <view class="earn-meta">
            <text class="parcel-line" style="margin: 0">订单 {{ e.orderId }}</text>
            <text v-if="e.billPeriod" class="parcel-sub"
              >账期 {{ e.billPeriod }} 起</text
            >
            <text v-else class="parcel-sub">{{ timeText(e.createdAt) }}</text>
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
            <text
              class="parcel-badge"
              :class="{
                'parcel-badge--warn': b.status !== 'paid',
              }"
              >{{ billState(b) }}</text
            >
          </view>
          <view class="parcel-row">
            <text class="p-label">本期应付</text>
            <text class="p-val">¥{{ money(b.payable) }}</text>
          </view>
          <view
            v-if="b.status === 'paid' && b.transferAmount != null"
            class="parcel-row"
          >
            <text class="p-label">实际到账</text>
            <text class="p-money" style="font-size: 34rpx">
              ¥{{ money(b.transferAmount) }}
            </text>
          </view>
          <text
            v-if="b.status === 'processing' && b.transferAmount != null"
            class="parcel-line"
            >已发起转账 ¥{{ money(b.transferAmount) }}</text
          >
          <text v-if="b.status === 'paid' && b.paidAt" class="parcel-sub" style="margin-top: 10rpx"
            >付款时间 {{ timeText(b.paidAt) }}</text
          >
          <text
            v-if="
              b.status === 'paid' &&
              b.transferRecordedAt &&
              b.transferRecordedAt !== b.paidAt
            "
            class="parcel-sub"
          >
            实付核对时间 {{ timeText(b.transferRecordedAt) }}
          </text>
          <view v-if="difference(b)" class="earn-diff">
            {{ difference(b) > 0 ? "应补" : "应抵回" }} ¥{{
              money(Math.abs(difference(b)))
            }}，{{
              b.differencePeriod
                ? "已计入 " + b.differencePeriod + " 起的周账"
                : "待计入后续周账"
            }}
          </view>
          <text
            v-for="s in b.differenceSources"
            :key="s.period"
            class="parcel-note"
            >本期{{ s.amount > 0 ? "补入" : "抵扣" }}
            {{ s.period }} 起的周账差额 ¥{{ money(Math.abs(s.amount)) }}</text
          >
          <text v-if="b.carryIn < 0" class="parcel-note"
            >上期结转抵扣 ¥{{ money(-b.carryIn) }}</text
          >
          <text v-if="b.carryOut < 0" class="parcel-note"
            >结转后期抵扣 ¥{{ money(-b.carryOut) }}</text
          >
        </view>
      </template>
      <view v-if="!count" class="parcel-card parcel-empty">
        <view class="parcel-empty__badge">¥</view>
        <text class="parcel-empty__title">{{
          view === "orders" ? "暂无跑腿收益记录" : "暂无已出周账"
        }}</text>
        <text class="parcel-sub">完成取送任务后收益会自动记录并按周结算</text>
      </view>
      <button
        v-if="count < total"
        class="parcel-secondary"
        style="width: 100%"
        :disabled="more"
        @tap="next"
      >
        {{ more ? "加载中…" : "加载更多" }}
      </button>
    </template>
    <ParcelDock active="earnings" />
  </view>
</template>
<style scoped lang="scss">
@import "./parcel.scss";

.earn-card {
  display: flex;
  flex-direction: column;
  gap: 14rpx;
}

.earn-amount {
  font-size: 36rpx;
}

.earn-meta {
  display: flex;
  flex-direction: column;
  gap: 4rpx;
}

.earn-diff {
  margin-top: 14rpx;
  padding: 14rpx 18rpx;
  border-radius: 14rpx;
  background: #fff6e8;
  color: #9e4b15;
  font-size: 24rpx;
  font-weight: 600;
}
</style>
