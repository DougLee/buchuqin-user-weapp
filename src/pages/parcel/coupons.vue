<script setup lang="ts">
import { ref } from "vue";
import { parcelApi, type ParcelCoupon } from "../../api/parcel";
import { money, useRefresh, timeText, toast } from "./ui";
const available = ref<ParcelCoupon[]>([]),
  owned = ref<ParcelCoupon[]>([]),
  busy = ref("");
const { loading, failed, refresh } = useRefresh(
  async (current) => {
    const r = await parcelApi.coupons();
    if (current()) {
      available.value = r.available;
      owned.value = r.owned;
    }
  },
  () => {
    available.value = [];
    owned.value = [];
  },
);
const states: Record<string, string> = {
  active: "可使用",
  available: "可使用",
  unused: "可使用",
  ready: "可使用",
  locked: "订单已锁定",
  used: "已使用",
  redeemed: "已使用",
  expired: "已过期",
};
async function claim(c: ParcelCoupon) {
  if (busy.value) return;
  busy.value = c.id;
  try {
    await parcelApi.claim(c.id);
    toast("领取成功");
    await refresh();
  } catch {
  } finally {
    busy.value = "";
  }
}
</script>
<template>
  <view class="page parcel-page">
    <view v-if="failed" class="card parcel-empty" @tap="refresh">
      优惠券加载失败，点击重试
    </view>
    <view v-else-if="loading" class="parcel-empty">加载中…</view>
    <template v-else>
      <view class="section-title">
        <text class="section-title__main">可领取</text>
      </view>
      <view v-for="c in available" :key="c.id" class="card parcel-card">
        <view class="parcel-head">
          <text class="parcel-title">{{ c.name }}</text>
          <text class="price">¥{{ money(c.amount) }}</text>
        </view>
        <text class="parcel-note">
          {{
            c.minSpend ? "满 ¥" + money(c.minSpend) + " 可用" : "无使用门槛"
          }}
          · 仅本校区快递代拿
        </text>
        <view class="parcel-actions">
          <button class="parcel-secondary" :disabled="!!busy" @tap="claim(c)">
            领取
          </button>
        </view>
      </view>
      <view v-if="!available.length" class="card parcel-empty">
        暂无可领取的代拿券
      </view>
      <view class="section-title">
        <text class="section-title__main">我的代拿券</text>
      </view>
      <view v-for="c in owned" :key="c.id" class="card parcel-card">
        <view class="parcel-head">
          <text class="parcel-title">{{ c.name }}</text>
          <text class="price">¥{{ money(c.amount) }}</text>
        </view>
        <text class="parcel-note">
          {{
            c.minSpend ? "满 ¥" + money(c.minSpend) + " 可用" : "无使用门槛"
          }}
          · {{ c.reason || states[c.status || "available"] || c.status }}
        </text>
        <text v-if="c.endsAt" class="parcel-note">
          有效至 {{ timeText(c.endsAt) }}
        </text>
      </view>
      <view v-if="!owned.length" class="card parcel-empty">
        还没有领取代拿券
      </view>
    </template>
  </view>
</template>
<style scoped lang="scss">
@import "./parcel.scss";
</style>
