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
    <view v-if="failed" class="parcel-card parcel-empty" @tap="refresh">
      <view class="parcel-empty__badge">!</view>
      <text class="parcel-empty__title">优惠券加载失败</text>
      <text class="parcel-sub">点击重试</text>
    </view>
    <view v-else-if="loading" class="parcel-card parcel-empty">
      <text class="parcel-sub">加载中…</text>
    </view>
    <template v-else>
      <view class="p-sec-bar" style="margin-top: 4rpx">
        <text class="p-sec-bar__title">可领取代拿券</text>
      </view>
      <view v-for="c in available" :key="c.id" class="cpn-card">
        <view class="cpn-card__left">
          <text class="cpn-card__val"
            ><text class="cpn-card__yen">¥</text>{{ money(c.amount) }}</text
          >
          <text class="cpn-card__cond">{{
            c.minSpend ? "满 ¥" + money(c.minSpend) + " 可用" : "无门槛"
          }}</text>
        </view>
        <view class="cpn-card__cut" />
        <view class="cpn-card__body">
          <text class="cpn-card__name">{{ c.name }}</text>
          <text class="parcel-sub">仅限本校区快递代拿</text>
        </view>
        <button
          class="cpn-card__btn"
          :disabled="!!busy"
          @tap="claim(c)"
        >
          {{ busy === c.id ? "领取中" : "领取" }}
        </button>
      </view>
      <view v-if="!available.length" class="parcel-card parcel-empty">
        <text class="parcel-sub">暂无可领取的代拿券</text>
      </view>

      <view class="p-sec-bar">
        <text class="p-sec-bar__title">我的代拿券</text>
      </view>
      <view
        v-for="c in owned"
        :key="c.id"
        class="cpn-card"
        :class="{
          'cpn-card--muted':
            ['used', 'redeemed', 'expired'].includes(c.status || '') ||
            !!c.reason,
        }"
      >
        <view class="cpn-card__left">
          <text class="cpn-card__val"
            ><text class="cpn-card__yen">¥</text>{{ money(c.amount) }}</text
          >
          <text class="cpn-card__cond">{{
            c.minSpend ? "满 ¥" + money(c.minSpend) + " 可用" : "无门槛"
          }}</text>
        </view>
        <view class="cpn-card__cut" />
        <view class="cpn-card__body">
          <text class="cpn-card__name">{{ c.name }}</text>
          <text class="parcel-sub">
            {{ c.reason || states[c.status || "available"] || c.status }}
          </text>
          <text v-if="c.endsAt" class="parcel-sub">
            有效至 {{ timeText(c.endsAt) }}
          </text>
        </view>
      </view>
      <view v-if="!owned.length" class="parcel-card parcel-empty">
        <text class="parcel-sub">还没有领取代拿券</text>
      </view>
    </template>
  </view>
</template>
<style scoped lang="scss">
@import "./parcel.scss";

.cpn-card {
  display: flex;
  align-items: center;
  background: #ffffff;
  border: 1px solid #e1ebe2;
  border-radius: 24rpx;
  margin-bottom: 18rpx;
  overflow: hidden;
  box-shadow: 0 8rpx 22rpx rgba(16, 42, 27, 0.045);
}

.cpn-card--muted {
  opacity: 0.62;
}

.cpn-card__left {
  flex: none;
  width: 196rpx;
  padding: 28rpx 16rpx;
  background: linear-gradient(145deg, #fff5eb 0%, #ffebd6 100%);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6rpx;
}

.cpn-card__val {
  font-size: 44rpx;
  font-weight: 800;
  color: $p-money;
  line-height: 1.05;
  font-variant-numeric: tabular-nums;
}

.cpn-card__yen {
  font-size: 24rpx;
  margin-right: 2rpx;
}

.cpn-card__cond {
  font-size: 21rpx;
  color: #9e4b15;
  font-weight: 600;
}

.cpn-card__cut {
  width: 2rpx;
  align-self: stretch;
  border-left: 2rpx dashed #e7d7c6;
}

.cpn-card__body {
  flex: 1;
  min-width: 0;
  padding: 22rpx 20rpx;
  display: flex;
  flex-direction: column;
  gap: 6rpx;
}

.cpn-card__name {
  font-size: 29rpx;
  font-weight: 800;
  color: $p-ink;
}

.cpn-card__btn {
  flex: none;
  margin: 0 22rpx 0 0;
  min-height: 64rpx;
  padding: 0 26rpx;
  border-radius: 999rpx;
  background: linear-gradient(135deg, $p-brand-bright 0%, $p-brand 100%);
  color: #ffffff;
  font-size: 24rpx;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
}

.cpn-card__btn::after {
  border: none;
}
</style>
