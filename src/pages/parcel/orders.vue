<script setup lang="ts">
import { onLoad } from "@dcloudio/uni-app";
import { computed, ref } from "vue";
import { parcelApi, type ParcelOrder, type ParcelRole } from "../../api/parcel";
import ParcelRow from "./ParcelRow.vue";
import ParcelDock from "./ParcelDock.vue";
import { activeOrder, useRefresh } from "./ui";

const role = ref<ParcelRole>("runner");
const statusFilter = ref("");
const items = ref<ParcelOrder[]>([]);
const page = ref(1);
const total = ref(0);
const more = ref(false);
let serial = 0;

const RUNNER_FILTERS = [
  { key: "", label: "全部" },
  { key: "accepted", label: "待取件" },
  { key: "delivering", label: "配送中" },
  { key: "delivered", label: "待核验" },
  { key: "completed", label: "已完成" },
  { key: "closed", label: "已关闭" },
];
const BUYER_FILTERS = [
  { key: "", label: "全部" },
  { key: "pending_payment", label: "待支付" },
  { key: "waiting", label: "待接单" },
  { key: "in_progress", label: "配送中" },
  { key: "completed", label: "已完成" },
  { key: "closed", label: "已关闭" },
];
const statusFilters = computed(() => (role.value === "runner" ? RUNNER_FILTERS : BUYER_FILTERS));

onLoad((q) => {
  role.value = q?.role === "buyer" ? "buyer" : "runner";
  uni.setNavigationBarTitle({
    title: role.value === "runner" ? "我的接单" : "我发布的",
  });
});

const { loading, failed, refresh } = useRefresh(
  async (current) => {
    const r = await parcelApi.orders(role.value, 1, false, false, statusFilter.value || undefined);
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

function switchRole(nextRole: ParcelRole) {
  if (role.value === nextRole) return;
  role.value = nextRole;
  statusFilter.value = "";
  serial++;
  items.value = [];
  total.value = 0;
  page.value = 1;
  uni.setNavigationBarTitle({
    title: nextRole === "runner" ? "我的接单" : "我发布的",
  });
  void refresh();
}

function selectStatus(key: string) {
  if (statusFilter.value === key) return;
  statusFilter.value = key;
  serial++;
  items.value = [];
  total.value = 0;
  page.value = 1;
  void refresh();
}

function openEarnings() {
  uni.redirectTo({ url: "/pages/parcel/earnings" });
}

async function next() {
  if (more.value) return;
  const n = ++serial;
  more.value = true;
  try {
    const r = await parcelApi.orders(role.value, page.value + 1, false, false, statusFilter.value || undefined);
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
  <view class="page parcel-page parcel-page--dock orders-page" :class="`orders-page--${role}`">
    <view class="p-segment orders-seg" :class="`orders-seg--${role}`">
      <button
        class="p-segment__item"
        :class="{ active: role === 'runner' }"
        @tap="switchRole('runner')"
      >
        我的接单
      </button>
      <button
        class="p-segment__item"
        :class="{ active: role === 'buyer' }"
        @tap="switchRole('buyer')"
      >
        我发布的
      </button>
      <button class="p-segment__item" @tap="openEarnings">
        我的收益
      </button>
    </view>

    <!-- 角色区分视觉横幅：接单=翡翠绿（跑腿配送视角），发布=皇家蓝（发单消费视角） -->
    <view class="role-banner" :class="`role-banner--${role}`">
      <view>
        <text class="role-banner__title">{{ role === "runner" ? "我的接单 · 跑腿任务" : "我发布的 · 快递代拿" }}</text>
        <text class="role-banner__sub">
          {{ role === "runner" ? "顺手取送赚零花，完成核验自动结算" : "实时追踪取件与送达进度，安全可查" }}
        </text>
      </view>
      <text class="role-banner__badge">{{ total }} 单</text>
    </view>

    <!-- 状态筛选栏 -->
    <scroll-view scroll-x class="status-filter-scroll">
      <view class="status-filter-row">
        <view
          v-for="tab in statusFilters"
          :key="tab.key || 'all'"
          class="status-pill"
          :class="{ active: statusFilter === tab.key, [`status-pill--${role}`]: true }"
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
    <template v-else>
      <ParcelRow v-for="o in items" :key="o.id" :order="o" :role="role" />
      <view v-if="!items.length" class="parcel-card parcel-empty">
        <view class="parcel-empty__badge">单</view>
        <text class="parcel-empty__title">
          {{ statusFilter ? "该状态下暂无订单" : role === "runner" ? "暂无接单记录" : "暂无发布记录" }}
        </text>
        <text class="parcel-sub">
          {{
            statusFilter
              ? "切换其他状态或点「全部」查看历史记录"
              : role === "runner"
                ? "去抢单大厅接单后，会在这里保留完整进度"
                : "发布跑腿单后，会在这里与「我的订单」同步展示进度"
          }}
        </text>
      </view>
      <button
        v-if="items.length < total"
        class="parcel-secondary"
        style="width: 100%"
        :disabled="more"
        @tap="next"
      >
        {{ more ? "加载中…" : "加载更多" }}
      </button>
    </template>
    <ParcelDock
      active="mine"
      :badge="role === 'runner' && !statusFilter ? items.filter(activeOrder).length : undefined"
    />
  </view>
</template>
<style scoped lang="scss">
@import "./parcel.scss";
.orders-page--runner {
  background: #f2f8f4;
}
.orders-page--buyer {
  background: #f2f6fc;
}
.orders-seg--buyer .p-segment__item.active {
  background: #2563eb;
  color: #fff;
  box-shadow: 0 6rpx 16rpx rgba(37, 99, 235, 0.25);
}
.role-banner {
  margin-bottom: 18rpx;
  padding: 24rpx 26rpx;
  border-radius: 24rpx;
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
}
.role-banner--runner {
  background: linear-gradient(135deg, #0b6e34 0%, #15994b 100%);
  box-shadow: 0 10rpx 24rpx rgba(11, 110, 52, 0.2);
}
.role-banner--buyer {
  background: linear-gradient(135deg, #1d4ed8 0%, #3b82f6 100%);
  box-shadow: 0 10rpx 24rpx rgba(37, 99, 235, 0.22);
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
  opacity: 0.88;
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
.status-pill--runner.active {
  background: #0f8a41;
  border-color: #0f8a41;
  color: #fff;
}
.status-pill--buyer.active {
  background: #2563eb;
  border-color: #2563eb;
  color: #fff;
}
</style>
