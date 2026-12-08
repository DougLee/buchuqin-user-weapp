<script setup lang="ts">
import { computed, ref } from "vue";
import { onShow } from "@dcloudio/uni-app";
import { parcelApi } from "../../api/parcel";
import { activeOrder } from "./ui";

const props = defineProps<{
  active: "hall" | "tasks" | "earnings";
  badge?: number;
}>();

const fetchedBadge = ref(0);
const badgeCount = computed(() =>
  typeof props.badge === "number" ? props.badge : fetchedBadge.value,
);

onShow(async () => {
  if (typeof props.badge === "number") return;
  try {
    const running = await parcelApi.orders("runner", 1, true);
    fetchedBadge.value = running.list.filter(activeOrder).length;
  } catch {
    /* Badge lookup is best-effort and never blocks the page. */
  }
});

function switchTab(target: "hall" | "tasks" | "earnings") {
  if (target === props.active) return;
  const url =
    target === "hall"
      ? "/pages/parcel/hall"
      : target === "tasks"
        ? "/pages/parcel/orders?role=runner"
        : "/pages/parcel/earnings";
  uni.redirectTo({ url });
}
</script>
<template>
  <view class="dock-wrap">
    <view class="dock-capsule" role="tablist">
      <view
        class="dock-tab"
        :class="{ active: active === 'hall' }"
        role="tab"
        @tap="switchTab('hall')"
      >
        <view class="ico-hall">
          <view class="ico-hall__top" />
          <view class="ico-hall__row">
            <view class="ico-hall__card" />
            <view class="ico-hall__plus" />
          </view>
        </view>
        <text class="dock-tab__text">抢单大厅</text>
      </view>

      <view
        class="dock-tab"
        :class="{ active: active === 'tasks' }"
        role="tab"
        @tap="switchTab('tasks')"
      >
        <view class="dock-tab__icon-box">
          <view class="ico-list">
            <view class="ico-list__line" />
            <view class="ico-list__line" />
            <view class="ico-list__line ico-list__line--short" />
          </view>
          <text v-if="badgeCount > 0" class="dock-badge">
            {{ badgeCount > 99 ? "99+" : badgeCount }}
          </text>
        </view>
        <text class="dock-tab__text">我的接单</text>
      </view>

      <view
        class="dock-tab"
        :class="{ active: active === 'earnings' }"
        role="tab"
        @tap="switchTab('earnings')"
      >
        <view class="ico-wallet">
          <text class="ico-wallet__yen">¥</text>
        </view>
        <text class="dock-tab__text">我的收益</text>
      </view>
    </view>
  </view>
</template>
<style scoped lang="scss">
.dock-wrap {
  position: fixed;
  left: 24rpx;
  right: 24rpx;
  bottom: max(16rpx, calc(env(safe-area-inset-bottom) - 18rpx));
  z-index: 30;
}

.dock-capsule {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  align-items: center;
  gap: 8rpx;
  padding: 12rpx 14rpx;
  border-radius: 44rpx;
  background: rgba(255, 255, 255, 0.96);
  backdrop-filter: blur(16px);
  border: 1px solid #d8eadf;
  box-shadow: 0 20rpx 56rpx rgba(12, 24, 18, 0.14);
}

.dock-tab {
  min-height: 86rpx;
  border-radius: 32rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6rpx;
  color: #64786c;
  transition: background 0.14s ease, color 0.14s ease;
}

.dock-tab.active {
  background: #e6f7ec;
  color: #0f7a38;
}

.dock-tab__icon-box {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
}

.dock-tab__text {
  font-size: 22rpx;
  font-weight: 600;
  line-height: 1.1;
}

.dock-tab.active .dock-tab__text {
  font-weight: 700;
}

.dock-badge {
  position: absolute;
  top: -10rpx;
  right: -24rpx;
  min-width: 32rpx;
  height: 32rpx;
  padding: 0 8rpx;
  box-sizing: border-box;
  border-radius: 999rpx;
  background: #e2642a;
  color: #ffffff;
  font-size: 20rpx;
  font-weight: 700;
  line-height: 32rpx;
  text-align: center;
  font-variant-numeric: tabular-nums;
}

/* Crisp CSS vector icons matching C1 */
.ico-hall {
  width: 38rpx;
  height: 36rpx;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

.ico-hall__top {
  width: 38rpx;
  height: 11rpx;
  border: 3rpx solid currentColor;
  border-radius: 5rpx;
  box-sizing: border-box;
}

.ico-hall__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.ico-hall__card {
  width: 22rpx;
  height: 18rpx;
  border: 3rpx solid currentColor;
  border-radius: 5rpx;
  box-sizing: border-box;
}

.ico-hall__plus {
  position: relative;
  width: 12rpx;
  height: 12rpx;

  &::before,
  &::after {
    content: "";
    position: absolute;
    background: currentColor;
    border-radius: 2rpx;
  }

  &::before {
    left: 0;
    right: 0;
    top: 50%;
    height: 3rpx;
    transform: translateY(-50%);
  }

  &::after {
    top: 0;
    bottom: 0;
    left: 50%;
    width: 3rpx;
    transform: translateX(-50%);
  }
}

.ico-list {
  width: 34rpx;
  height: 36rpx;
  border: 3rpx solid currentColor;
  border-radius: 8rpx;
  padding: 7rpx 6rpx;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

.ico-list__line {
  height: 3rpx;
  width: 100%;
  background: currentColor;
  border-radius: 2rpx;
}

.ico-list__line--short {
  width: 65%;
}

.ico-wallet {
  width: 36rpx;
  height: 36rpx;
  border: 3rpx solid currentColor;
  border-radius: 10rpx;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
}

.ico-wallet__yen {
  font-size: 22rpx;
  font-weight: 800;
  line-height: 1;
}
</style>
