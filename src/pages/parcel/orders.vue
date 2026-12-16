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
    title: role.value === "runner" ? "我的接单" : "我发布的单",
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
    title: nextRole === "runner" ? "我的接单" : "我发布的单",
  });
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
</script>
<template>
  <view class="page parcel-page parcel-page--dock">
    <view class="p-segment">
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
      <button
        class="p-segment__item"
        @tap="openEarnings"
      >
        我的收益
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
          {{ role === "runner" ? "暂无接单记录" : "暂无发布记录" }}
        </text>
        <text class="parcel-sub">
          {{
            role === "runner"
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
      :badge="role === 'runner' ? items.filter(activeOrder).length : undefined"
    />
  </view>
</template>
<style scoped lang="scss">
@import "./parcel.scss";
</style>
