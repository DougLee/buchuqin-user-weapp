<script setup lang="ts">
import { computed, ref } from "vue";
import { onShow } from "@dcloudio/uni-app";
import { parcelApi } from "../../api/parcel";
import { activeOrder, toast, visit } from "./ui";

const props = defineProps<{
  active: "hall" | "mine" | "tasks" | "earnings";
  badge?: number;
  canPublish?: boolean;
}>();

const fetchedBadge = ref(0);
const badgeCount = computed(() =>
  typeof props.badge === "number" ? props.badge : fetchedBadge.value,
);
const isMineActive = computed(() =>
  props.active === "mine" || props.active === "tasks" || props.active === "earnings",
);

onShow(async () => {
  if (typeof props.badge === "number") return;
  try {
    const running = await parcelApi.orders("runner", 1, true, true);
    fetchedBadge.value = running.list.filter(activeOrder).length;
  } catch {
    /* Badge lookup is best-effort and never blocks the page. */
  }
});

function switchTab(target: "hall" | "mine") {
  if (target === "hall" && props.active === "hall") return;
  if (target === "mine" && isMineActive.value) return;
  const url = target === "hall" ? "/pages/parcel/hall" : "/pages/parcel/orders?role=runner";
  uni.redirectTo({ url });
}

function publishOrder() {
  if (props.canPublish === false) {
    toast("当前暂未开放新单");
    return;
  }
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

      <view
        class="dock-publish"
        :class="{ 'is-disabled': canPublish === false }"
        role="button"
        @tap="publishOrder"
      >
        <view class="dock-publish__btn">
          <text class="dock-publish__plus">+</text>
          <text class="dock-publish__text">发布跑腿</text>
        </view>
      </view>

      <view
        class="dock-tab"
        :class="{ active: isMineActive }"
        role="tab"
        @tap="switchTab('mine')"
      >
        <view class="dock-tab__icon-box">
          <view class="ico-mine">
            <view class="ico-mine__head" />
            <view class="ico-mine__body" />
          </view>
          <text v-if="badgeCount > 0" class="dock-badge">
            {{ badgeCount > 99 ? "99+" : badgeCount }}
          </text>
        </view>
        <text class="dock-tab__text">我的</text>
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
  grid-template-columns: 1fr 1.35fr 1fr;
  align-items: center;
  gap: 10rpx;
  padding: 12rpx 14rpx;
  border-radius: 46rpx;
  background: rgba(255, 255, 255, 0.97);
  backdrop-filter: blur(16px);
  border: 1px solid #d8eadf;
  box-shadow: 0 20rpx 56rpx rgba(12, 24, 18, 0.14);
}

.dock-tab {
  min-height: 86rpx;
  border-radius: 34rpx;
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

.dock-publish {
  display: flex;
  align-items: center;
  justify-content: center;
}

.dock-publish__btn {
  width: 100%;
  min-height: 88rpx;
  padding: 0 22rpx;
  border-radius: 999rpx;
  background: linear-gradient(135deg, #10a34a 0%, #0a7d37 100%);
  color: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8rpx;
  box-shadow: 0 10rpx 24rpx rgba(16, 163, 74, 0.32);
}

.dock-publish.is-disabled .dock-publish__btn {
  background: #cbd8d0;
  color: #ffffff;
  box-shadow: none;
}

.dock-publish__plus {
  font-size: 36rpx;
  font-weight: 800;
  line-height: 1;
  margin-top: -2rpx;
}

.dock-publish__text {
  font-size: 27rpx;
  font-weight: 800;
  letter-spacing: 1rpx;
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

.ico-hall {
  width: 36rpx;
  height: 34rpx;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

.ico-hall__top {
  width: 36rpx;
  height: 10rpx;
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
  width: 21rpx;
  height: 17rpx;
  border: 3rpx solid currentColor;
  border-radius: 5rpx;
  box-sizing: border-box;
}

.ico-hall__plus {
  position: relative;
  width: 11rpx;
  height: 11rpx;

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

.ico-mine {
  width: 36rpx;
  height: 34rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
}

.ico-mine__head {
  width: 15rpx;
  height: 15rpx;
  border-radius: 50%;
  border: 3rpx solid currentColor;
  box-sizing: border-box;
}

.ico-mine__body {
  width: 30rpx;
  height: 14rpx;
  border: 3rpx solid currentColor;
  border-bottom: none;
  border-radius: 14rpx 14rpx 0 0;
  box-sizing: border-box;
}
</style>
