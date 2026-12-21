<script setup lang="ts">
import { onLoad } from "@dcloudio/uni-app";
import { computed, ref } from "vue";
import { parcelApi, type ParcelMode, type ParcelOrder } from "../../api/parcel";
import ParcelDock from "./ParcelDock.vue";
import ParcelRow from "./ParcelRow.vue";
import ParcelTakeBar from "./ParcelTakeBar.vue";
import { activeOrder, useRefresh } from "./ui";

const statusFilter = ref("");
const urgentFilter = ref<"" | "true" | "false">("");
const modeFilter = ref<"" | ParcelMode>("");
const items = ref<ParcelOrder[]>([]);
const page = ref(1);
const total = ref(0);
const more = ref(false);
const historyOpen = ref(false);
let serial = 0;

const URGENT_OPTIONS = [
  { key: "" as const, label: "是否加急" },
  { key: "true" as const, label: "仅加急" },
  { key: "false" as const, label: "普通单" },
];
const STATUS_OPTIONS = [
  { key: "", label: "配送状态" },
  { key: "accepted", label: "待取件" },
  { key: "delivering", label: "配送中" },
  { key: "delivered", label: "待核验" },
  { key: "completed", label: "服务完成" },
  { key: "closed", label: "服务关闭" },
];
const MODE_OPTIONS = [
  { key: "" as const, label: "配送方式" },
  { key: "downstairs" as const, label: "送到楼下" },
  { key: "room" as const, label: "送到寝室" },
];

const urgentIndex = computed(() => URGENT_OPTIONS.findIndex((o) => o.key === urgentFilter.value));
const statusIndex = computed(() => STATUS_OPTIONS.findIndex((o) => o.key === statusFilter.value));
const modeIndex = computed(() => MODE_OPTIONS.findIndex((o) => o.key === modeFilter.value));
const hasAnyFilter = computed(() => Boolean(statusFilter.value || urgentFilter.value || modeFilter.value));

const activeItems = computed(() => items.value.filter(activeOrder));
const historyItems = computed(() => items.value.filter((o) => !activeOrder(o)));
const isGroupedAll = computed(() => !statusFilter.value);

onLoad((q) => {
  // 兼容旧链接：若外部仍跳 ?role=buyer，无缝落到新版「发单」Tab
  if (q?.role === "buyer") {
    uni.redirectTo({ url: "/pages/parcel/send" });
    return;
  }
  uni.setNavigationBarTitle({ title: "跑腿接单" });
});

function currentFilterParams() {
  return {
    status: statusFilter.value || undefined,
    urgent: urgentFilter.value || undefined,
    mode: modeFilter.value || undefined,
  };
}

const { loading, failed, refresh } = useRefresh(
  async (current) => {
    const r = await parcelApi.orders("runner", 1, false, false, currentFilterParams());
    if (current()) {
      items.value = r.list;
      total.value = r.total;
      page.value = 1;
    }
  },
  () => {
    serial++;
    items.value = [];
    more.value = false;
  },
);

function resetAndReload() {
  historyOpen.value = false;
  serial++;
  items.value = [];
  total.value = 0;
  page.value = 1;
  void refresh();
}

function resetAllFilters() {
  if (!hasAnyFilter.value) return;
  statusFilter.value = "";
  urgentFilter.value = "";
  modeFilter.value = "";
  resetAndReload();
}

function onUrgentPick(e: { detail: { value: string | number } }) {
  const next = URGENT_OPTIONS[Number(e.detail.value)]?.key ?? "";
  if (urgentFilter.value === next) return;
  urgentFilter.value = next;
  resetAndReload();
}

function onStatusPick(e: { detail: { value: string | number } }) {
  const next = STATUS_OPTIONS[Number(e.detail.value)]?.key ?? "";
  if (statusFilter.value === next) return;
  statusFilter.value = next;
  resetAndReload();
}

function onModePick(e: { detail: { value: string | number } }) {
  const next = MODE_OPTIONS[Number(e.detail.value)]?.key ?? "";
  if (modeFilter.value === next) return;
  modeFilter.value = next;
  resetAndReload();
}

function goHall() {
  uni.redirectTo({ url: "/pages/parcel/hall" });
}

async function next() {
  if (more.value) return;
  const n = ++serial;
  more.value = true;
  try {
    const r = await parcelApi.orders("runner", page.value + 1, false, false, currentFilterParams());
    if (n === serial) {
      items.value.push(...r.list.filter((o) => !items.value.some((p) => p.id === o.id)));
      total.value = r.total;
      page.value++;
    }
  } catch {
    /* request displays the error */
  } finally {
    if (n === serial) more.value = false;
  }
}
</script>
<template>
  <view class="page parcel-page parcel-page--dock orders-page">
    <ParcelTakeBar active="orders" :active-count="!hasAnyFilter ? activeItems.length : undefined" />

    <view class="role-banner">
      <view>
        <text class="role-banner__title">我接的单 · 跑腿配送</text>
        <text class="role-banner__sub">进行中订单置顶，点击进入更新取件与送达状态</text>
      </view>
      <text class="role-banner__badge">{{ total }} 单</text>
    </view>

    <!-- 多维筛选栏：全部订单 + 是否加急 + 配送状态 + 配送方式 -->
    <view class="orders-filter-bar">
      <view
        class="orders-filter-pill orders-filter-pill--all"
        :class="{ active: !hasAnyFilter }"
        @tap="resetAllFilters"
      >
        <text>全部订单</text>
      </view>
      <picker
        class="orders-filter-item"
        :range="URGENT_OPTIONS"
        :value="urgentIndex >= 0 ? urgentIndex : 0"
        range-key="label"
        @change="onUrgentPick"
      >
        <view class="orders-filter-pill" :class="{ active: !!urgentFilter }">
          <text class="orders-filter-text">{{ URGENT_OPTIONS[urgentIndex]?.label || "是否加急" }}</text>
          <text class="orders-filter-caret">▾</text>
        </view>
      </picker>
      <picker
        class="orders-filter-item"
        :range="STATUS_OPTIONS"
        :value="statusIndex >= 0 ? statusIndex : 0"
        range-key="label"
        @change="onStatusPick"
      >
        <view class="orders-filter-pill" :class="{ active: !!statusFilter }">
          <text class="orders-filter-text">{{ STATUS_OPTIONS[statusIndex]?.label || "配送状态" }}</text>
          <text class="orders-filter-caret">▾</text>
        </view>
      </picker>
      <picker
        class="orders-filter-item"
        :range="MODE_OPTIONS"
        :value="modeIndex >= 0 ? modeIndex : 0"
        range-key="label"
        @change="onModePick"
      >
        <view class="orders-filter-pill" :class="{ active: !!modeFilter }">
          <text class="orders-filter-text">{{ MODE_OPTIONS[modeIndex]?.label || "配送方式" }}</text>
          <text class="orders-filter-caret">▾</text>
        </view>
      </picker>
    </view>

    <view v-if="failed" class="parcel-card parcel-empty" @tap="refresh">
      <view class="parcel-empty__badge">!</view>
      <text class="parcel-empty__title">加载失败</text>
      <text class="parcel-sub">点击重试</text>
    </view>
    <view v-else-if="loading" class="parcel-card parcel-empty">
      <text class="parcel-sub">加载中…</text>
    </view>
    <template v-else-if="!items.length">
      <view class="parcel-card parcel-empty">
        <view class="parcel-empty__badge">单</view>
        <text class="parcel-empty__title">
          {{ hasAnyFilter ? "没有符合筛选条件的订单" : "暂无接单记录" }}
        </text>
        <text class="parcel-sub">
          {{
            hasAnyFilter
              ? "可调整筛选条件或点击「全部订单」查看全部"
              : "去跑腿大厅抢单后，订单会置顶显示在这里"
          }}
        </text>
        <button v-if="hasAnyFilter" class="orders-empty-btn" @tap="resetAllFilters">查看全部订单</button>
        <button v-else class="orders-empty-btn" @tap="goHall">去跑腿大厅</button>
      </view>
    </template>
    <template v-else-if="isGroupedAll">
      <!-- 未选具体状态时：进行中置顶，已完成/已关闭折叠在下方 -->
      <ParcelRow v-for="o in activeItems" :key="o.id" :order="o" role="runner" />

      <view v-if="!activeItems.length && historyItems.length" class="orders-all-done">
        <text class="orders-all-done__text">当前没有进行中的配送单</text>
      </view>

      <view v-if="historyItems.length || items.length < total" class="history-wrap">
        <view class="history-toggle" @tap="historyOpen = !historyOpen">
          <text class="history-toggle__text">
            {{ historyOpen ? "收起历史订单" : `查看历史订单（${historyItems.length}${items.length < total ? "+" : ""} 单）` }}
          </text>
          <text class="history-toggle__caret">{{ historyOpen ? "▴" : "▾" }}</text>
        </view>
        <template v-if="historyOpen">
          <ParcelRow v-for="o in historyItems" :key="o.id" :order="o" role="runner" />
          <button
            v-if="items.length < total"
            class="parcel-secondary history-more"
            :disabled="more"
            @tap="next"
          >
            {{ more ? "加载中…" : "加载更多历史订单" }}
          </button>
        </template>
      </view>
    </template>
    <template v-else>
      <ParcelRow v-for="o in items" :key="o.id" :order="o" role="runner" />
      <button
        v-if="items.length < total"
        class="parcel-secondary history-more"
        :disabled="more"
        @tap="next"
      >
        {{ more ? "加载中…" : "加载更多" }}
      </button>
    </template>

    <ParcelDock
      active="take"
      :badge="!hasAnyFilter ? activeItems.length : undefined"
    />
  </view>
</template>
<style scoped lang="scss">
@import "./parcel.scss";
.orders-page {
  background: #f2f8f4;
  min-height: 100vh;
}
.role-banner {
  margin-top: 18rpx;
  margin-bottom: 18rpx;
  padding: 24rpx 26rpx;
  border-radius: 24rpx;
  color: #fff;
  background: linear-gradient(135deg, #0b6e34 0%, #15994b 100%);
  box-shadow: 0 10rpx 24rpx rgba(11, 110, 52, 0.2);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
}
.role-banner__title {
  display: block;
  font-size: 30rpx;
  font-weight: 800;
}
.role-banner__sub {
  display: block;
  margin-top: 6rpx;
  font-size: 22rpx;
  opacity: 0.9;
}
.role-banner__badge {
  flex: none;
  padding: 8rpx 20rpx;
  border-radius: 999rpx;
  background: rgba(255, 255, 255, 0.2);
  font-size: 25rpx;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}
.orders-filter-bar {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10rpx;
  margin-bottom: 18rpx;
}
.orders-filter-item {
  min-width: 0;
}
.orders-filter-pill {
  height: 68rpx;
  padding: 0 12rpx;
  border-radius: 18rpx;
  background: #ffffff;
  border: 1px solid #d6e4db;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4rpx;
  font-size: 23rpx;
  font-weight: 700;
  color: #465d4f;
  box-sizing: border-box;
  white-space: nowrap;
}
.orders-filter-pill.active {
  background: #0f8a41;
  border-color: #0f8a41;
  color: #ffffff;
  box-shadow: 0 6rpx 14rpx rgba(15, 138, 65, 0.2);
}
.orders-filter-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.orders-filter-caret {
  font-size: 18rpx;
  opacity: 0.75;
  flex: none;
}
.orders-empty-btn {
  margin-top: 22rpx;
  min-width: 240rpx;
  height: 76rpx;
  line-height: 76rpx;
  padding: 0 36rpx;
  border-radius: 999rpx;
  background: linear-gradient(135deg, #10a34a 0%, #07883b 100%);
  color: #fff;
  font-size: 26rpx;
  font-weight: 800;
  border: none;
}
.orders-empty-btn::after {
  border: none;
}
.orders-all-done {
  padding: 18rpx 22rpx;
  border-radius: 18rpx;
  background: #ffffff;
  border: 1px dashed #c8dfd0;
  text-align: center;
  margin-bottom: 16rpx;
}
.orders-all-done__text {
  font-size: 24rpx;
  color: #5b6d62;
}
.history-wrap {
  margin-top: 8rpx;
}
.history-toggle {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10rpx;
  height: 80rpx;
  border-radius: 20rpx;
  background: #ffffff;
  border: 1px solid #d4e6da;
  margin-bottom: 16rpx;
}
.history-toggle__text {
  font-size: 26rpx;
  font-weight: 700;
  color: #2f5b41;
}
.history-toggle__caret {
  font-size: 24rpx;
  color: #5b6d62;
}
.history-more {
  width: 100%;
  margin-top: 4rpx;
}
</style>
