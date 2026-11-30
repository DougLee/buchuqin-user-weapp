<script setup lang="ts">
import { ref } from "vue";
import { parcelApi, type ParcelEarning } from "../../api/parcel";
import { money, useRefresh, timeText, detail } from "./ui";
const estimated = ref<ParcelEarning[]>([]);
const items = ref<ParcelEarning[]>([]),
  total = ref(0),
  page = ref(1),
  more = ref(false);
let revision = 0;
const { loading, failed, refresh } = useRefresh(
  async (current) => {
    const [r, active] = await Promise.all([
      parcelApi.earnings(),
      parcelApi.orders("runner", 1, true),
    ]);
    if (current()) {
      estimated.value = active.list
        .filter((o) => o.runnerId)
        .map((o) => ({
          orderId: o.id,
          amount: o.reward + o.tip,
          status: "estimated",
          createdAt: o.acceptedAt,
        }));
      items.value = r.list;
      total.value = r.total;
      page.value = 1;
    }
  },
  () => {
    revision++;
    items.value = [];
    estimated.value = [];
    more.value = false;
  },
);
const states: Record<string, string> = {
  eligible: "待结算",
  unpaid: "待付款",
  no_payment: "本期无应付",
  unknown: "付款待核",
  estimated: "预计收益",
  pending: "预计收益",
  frozen: "冻结中",
  held: "争议待核",
  payable: "待结算",
  ready: "待结算",
  settled: "已支付",
  paid: "已支付",
  adjustment: "收益调整",
  processing: "付款核对中",
  failed: "付款待核",
  ready_to_pay: "待付款",
};
async function next() {
  if (more.value) return;
  const v = revision;
  more.value = true;
  try {
    const r = await parcelApi.earnings(page.value + 1);
    if (v === revision) {
      items.value.push(...r.list);
      total.value = r.total;
      page.value++;
    }
  } catch {
  } finally {
    if (v === revision) more.value = false;
  }
}
</script>
<template>
  <view class="page parcel-page">
    <view v-if="failed" class="card parcel-empty" @tap="refresh">
      收益加载失败，点击重试
    </view>
    <view v-else-if="loading" class="parcel-empty">加载中…</view>
    <template v-else>
      <view
        v-for="(e, i) in [...estimated, ...items]"
        :key="e.id || i"
        class="card parcel-card"
        @tap="e.orderId && detail(e.orderId)"
      >
        <view class="parcel-head">
          <text class="parcel-badge">{{ states[e.status] || e.status }}</text>
          <text class="price">¥{{ money(e.amount) }}</text>
        </view>
        <text class="parcel-line">订单 {{ e.orderId }}</text>
        <text class="parcel-sub">{{ timeText(e.createdAt) }}</text>
      </view>
      <view v-if="!items.length && !estimated.length" class="card parcel-empty">
        暂无代拿收益记录
      </view>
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
