<script setup lang="ts">
import { onLoad } from "@dcloudio/uni-app";
import { ref } from "vue";
import { parcelApi, type ParcelOrder, type ParcelRole } from "../../api/parcel";
import ParcelRow from "./ParcelRow.vue";
import ParcelDock from "./ParcelDock.vue";
import { activeOrder, useRefresh } from "./ui";
const role = ref<ParcelRole>("runner"),
  items = ref<ParcelOrder[]>([]),
  page = ref(1),
  total = ref(0),
  more = ref(false);
let serial = 0;
onLoad((q) => {
  role.value = q?.role === "buyer" ? "buyer" : "runner";
  uni.setNavigationBarTitle({
    title: role.value === "runner" ? "我的接单" : "我下的代拿单",
  });
});
const { loading, failed, refresh } = useRefresh(
  async (current) => {
    const r = await parcelApi.orders(role.value);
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
  serial++;
  items.value = [];
  total.value = 0;
  page.value = 1;
  uni.setNavigationBarTitle({
    title: nextRole === "runner" ? "我接的单" : "我下的单",
  });
  void refresh();
}
async function next() {
  if (more.value) return;
  const n = ++serial;
  more.value = true;
  try {
    const r = await parcelApi.orders(role.value, page.value + 1);
    if (n === serial) {
      items.value.push(
        ...r.list.filter((o) => !items.value.some((p) => p.id === o.id)),
      );
      total.value = r.total;
      page.value++;
    }
  } catch {
    /* request displays the error */
  } finally {
    if (n === serial) more.value = false;
  }
}
function openBuyerOrders() {
  uni.navigateTo({ url: "/pages/orders/index" });
}
</script>
<template>
  <view
    class="page parcel-page"
    :class="{ 'parcel-page--dock': role === 'runner' }"
  >
    <view v-if="role === 'runner'" class="runner-tip-bar" @tap="openBuyerOrders">
      <text class="runner-tip-bar__text">我下的代拿单已并入主「我的订单」</text>
      <text class="runner-tip-bar__link">去查看 ›</text>
    </view>
    <view v-else class="p-segment">
      <button
        class="p-segment__item active"
        @tap="switchRole('buyer')"
      >
        我下的单
      </button>
      <button
        class="p-segment__item"
        @tap="switchRole('runner')"
      >
        我的接单
      </button>
    </view>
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
          {{ role === "runner" ? "暂无接单记录" : "暂无下单记录" }}
        </text>
        <text class="parcel-sub">有新订单时会在这里保留完整进度</text>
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
      v-if="role === 'runner'"
      active="tasks"
      :badge="items.filter(activeOrder).length"
    />
  </view>
</template>
<style scoped lang="scss">
@import "./parcel.scss";

.runner-tip-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 18rpx 22rpx;
  margin-bottom: 20rpx;
  border-radius: 20rpx;
  background: $p-mint-top;
  border: 1px solid $p-border;
}

.runner-tip-bar__text {
  font-size: 24rpx;
  color: $p-deep-mid;
  font-weight: 600;
}

.runner-tip-bar__link {
  font-size: 24rpx;
  color: $p-brand-ink;
  font-weight: 700;
}
</style>
