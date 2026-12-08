<script setup lang="ts">
import { computed, ref } from "vue";
import { onShow } from "@dcloudio/uni-app";
import { parcelApi } from "../../api/parcel";
import { activeOrder, visit } from "./ui";

const props = defineProps<{
  active: "hall" | "mine";
  canCreate?: boolean;
  badge?: number;
}>();

const fetchedBadge = ref(0);
const badgeCount = computed(() =>
  typeof props.badge === "number" ? props.badge : fetchedBadge.value,
);

onShow(async () => {
  if (typeof props.badge === "number") return;
  try {
    const [buying, running] = await Promise.all([
      parcelApi.orders("buyer", 1, true),
      parcelApi.orders("runner", 1, true),
    ]);
    fetchedBadge.value =
      buying.list.filter(activeOrder).length +
      running.list.filter(activeOrder).length;
  } catch {
    /* Badge lookup is best-effort and never blocks the hall. */
  }
});

function switchTab(target: "hall" | "mine") {
  if (target === props.active) return;
  const url =
    target === "hall" ? "/pages/parcel/hall" : "/pages/parcel/index";
  uni.redirectTo({ url });
}

function openCreate() {
  if (props.canCreate === false) return;
  visit("create");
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

      <button
        class="dock-cta"
        :class="{ 'dock-cta--off': canCreate === false }"
        :disabled="canCreate === false"
        @tap="openCreate"
      >
        <view class="ico-plus" />
        <text>{{ canCreate === false ? "暂停发单" : "发单找人拿" }}</text>
      </button>

      <view
        class="dock-tab"
        :class="{ active: active === 'mine' }"
        role="tab"
        @tap="switchTab('mine')"
      >
        <view class="dock-tab__icon-box">
          <view class="ico-user">
            <view class="ico-user__head" />
            <view class="ico-user__body" />
          </view>
          <text v-if="badgeCount > 0" class="dock-badge">
            {{ badgeCount > 99 ? "99+" : badgeCount }}
          </text>
        </view>
        <text class="dock-tab__text">我的代拿</text>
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
  pointer-events: none;
}

.dock-capsule {
  pointer-events: auto;
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: 12rpx;
  padding: 14rpx 16rpx;
  border-radius: 44rpx;
  background: rgba(255, 255, 255, 0.96);
  backdrop-filter: blur(16px);
  border: 1px solid #d8eadf;
  box-shadow: 0 20rpx 56rpx rgba(12, 24, 18, 0.14);
}

.dock-tab {
  min-height: 88rpx;
  border-radius: 28rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6rpx;
  color: #64786c;
}

.dock-tab.active {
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

.dock-cta {
  margin: 0;
  height: 88rpx;
  padding: 0 36rpx;
  border-radius: 30rpx;
  background: #169e4b;
  color: #ffffff;
  font-size: 28rpx;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 10rpx;
  border: none;
  box-shadow: 0 12rpx 28rpx rgba(22, 158, 75, 0.28);
  white-space: nowrap;
}

.dock-cta::after {
  border: none;
}

.dock-cta--off {
  opacity: 0.48;
  box-shadow: none;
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

.ico-user {
  width: 36rpx;
  height: 36rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  padding-top: 2rpx;
  box-sizing: border-box;
}

.ico-user__head {
  width: 15rpx;
  height: 15rpx;
  border: 3rpx solid currentColor;
  border-radius: 50%;
  box-sizing: border-box;
}

.ico-user__body {
  width: 30rpx;
  height: 14rpx;
  border: 3rpx solid currentColor;
  border-bottom: none;
  border-radius: 16rpx 16rpx 0 0;
  box-sizing: border-box;
}

.ico-plus {
  position: relative;
  width: 22rpx;
  height: 22rpx;
  flex: none;

  &::before,
  &::after {
    content: "";
    position: absolute;
    background: #ffffff;
    border-radius: 3rpx;
  }

  &::before {
    left: 0;
    right: 0;
    top: 50%;
    height: 4rpx;
    transform: translateY(-50%);
  }

  &::after {
    top: 0;
    bottom: 0;
    left: 50%;
    width: 4rpx;
    transform: translateX(-50%);
  }
}
</style>
