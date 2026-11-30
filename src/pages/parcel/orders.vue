<script setup lang="ts">
import { onLoad } from "@dcloudio/uni-app";
import { ref } from "vue";
import { parcelApi, type ParcelOrder, type ParcelRole } from "../../api/parcel";
import ParcelRow from "./ParcelRow.vue";
import { useRefresh } from "./ui";
const role = ref<ParcelRole>("buyer"),
  items = ref<ParcelOrder[]>([]),
  page = ref(1),
  total = ref(0),
  more = ref(false);
let serial = 0;
onLoad((q) => {
  role.value = q?.role === "runner" ? "runner" : "buyer";
  uni.setNavigationBarTitle({
    title: role.value === "runner" ? "我接的单" : "我下的单",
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
  <view class="page parcel-page">
    <view v-if="failed" class="card parcel-empty" @tap="refresh">
      加载失败，点击重试
    </view>
    <view v-else-if="loading" class="parcel-empty">加载中…</view>
    <template v-else>
      <ParcelRow v-for="o in items" :key="o.id" :order="o" :role="role" />
      <view v-if="!items.length" class="card parcel-empty">暂无记录</view>
      <button
        v-if="items.length < total"
        class="parcel-secondary"
        :disabled="more"
        @tap="next"
      >
        加载更多
      </button>
    </template>
  </view>
</template>
<style scoped lang="scss">
@import "./parcel.scss";
</style>
