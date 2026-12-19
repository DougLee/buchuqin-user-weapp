<script setup lang="ts">
import { onLoad } from "@dcloudio/uni-app";
import { computed, ref } from "vue";
import { parcelApi, type ParcelOrder } from "../../api/parcel";
import ParcelDock from "./ParcelDock.vue";
import ParcelRow from "./ParcelRow.vue";
import ParcelTakeBar from "./ParcelTakeBar.vue";
import { activeOrder, useRefresh } from "./ui";

const statusFilter = ref("");
const items = ref<ParcelOrder[]>([]);
const page = ref(1);
const total = ref(0);
const more = ref(false);
const historyOpen = ref(false);
let serial = 0;

const RUNNER_FILTERS = [
  { key: "", label: "全部" },
  { key: "accepted", label: "待取件" },
  { key: "delivering", label: "配送中" },
  { key: "delivered", label: "待核验" },
  { key: "completed", label: "已完成" },
  { key: "closed", label: "已关闭" },
];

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

const { loading, failed, refresh } = useRefresh(
  async (current) => {
    const r = await parcelApi.orders("runner", 1, false, false, statusFilter.value || undefined);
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

function selectStatus(key: string) {
  if (statusFilter.value === key) return;
  statusFilter.value = key;
  historyOpen.value = false;
  serial++;
  items.value = [];
  total.value = 0;
  page.value = 1;
  void refresh();
}

function goHall() {
  uni.redirectTo({ url: "/pages/parcel/hall" });
}

async function next() {
  if (more.value) return;
  const n = ++serial;
  more.value = true;
  try {
    const r = await parcelApi.orders("runner", page.value + 1, false, false, statusFilter.value || undefined);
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
    <ParcelTakeBar active="orders" :active-count="!statusFilter ? activeItems.length : undefined" />

    <view class="role-banner">
      <view>
        <text class="role-banner__title">我接的单 · 跑腿配送</text>
        <text class="role-banner__sub">进行中订单置顶，点击进入更新取件与送达状态</text>
      </view>
      <text class="role-banner__badge">{{ total }} 单</text>
    </view>

    <!-- 状态筛选栏 -->
    <scroll-view scroll-x class="status-filter-scroll">
      <view class="status-filter-row">
        <view
          v-for="tab in RUNNER_FILTERS"
          :key="tab.key || 'all'"
          class="status-pill"
          :class="{ active: statusFilter === tab.key }"
          @tap="selectStatus(tab.key)"
        >
          <text>{{ tab.label }}</text>
        </view>
      </view>
    </scroll-view>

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
          {{ statusFilter ? "该状态下暂无订单" : "暂无接单记录" }}
        </text>
        <text class="parcel-sub">
          {{
            statusFilter
              ? "切换其他状态或点「全部」查看历史记录"
              : "去跑腿大厅抢单后，订单会置顶显示在这里"
          }}
        </text>
        <button v-if="!statusFilter" class="orders-empty-btn" @tap="goHall">去跑腿大厅</button>
      </view>
    </template>
    <template v-else-if="isGroupedAll">
      <!-- 全部视图：进行中置顶，已完成/已关闭折叠在下方 -->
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
      :badge="!statusFilter ? activeItems.length : undefined"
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
.status-filter-scroll {
  width: 100%;
  white-space: nowrap;
  margin-bottom: 18rpx;
}
.status-filter-row {
  display: inline-flex;
  align-items: center;
  gap: 12rpx;
  padding: 4rpx 2rpx;
}
.status-pill {
  flex: none;
  padding: 10rpx 24rpx;
  border-radius: 999rpx;
  background: #fff;
  border: 1px solid #dbe6df;
  font-size: 24rpx;
  font-weight: 700;
  color: #5b6d62;
}
.status-pill.active {
  background: #0f8a41;
  border-color: #0f8a41;
  color: #fff;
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
