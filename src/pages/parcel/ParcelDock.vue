<script setup lang="ts">
import { computed, ref } from "vue";
import { onShow } from "@dcloudio/uni-app";
import { parcelApi } from "../../api/parcel";
import { activeOrder } from "./ui";

const props = defineProps<{
  active: "send" | "take" | "hall" | "mine" | "tasks" | "earnings";
  badge?: number;
  canPublish?: boolean;
}>();

const fetchedBadge = ref(0);
const badgeCount = computed(() =>
  typeof props.badge === "number" ? props.badge : fetchedBadge.value,
);
const isSendActive = computed(() => props.active === "send");
const isTakeActive = computed(() => !isSendActive.value);

onShow(async () => {
  if (typeof props.badge === "number") return;
  try {
    const running = await parcelApi.orders("runner", 1, true, true);
    fetchedBadge.value = running.list.filter(activeOrder).length;
  } catch {
    /* Badge lookup is best-effort and never blocks the page. */
  }
});

function switchTab(target: "send" | "take") {
  if (target === "send" && isSendActive.value) return;
  if (target === "take" && isTakeActive.value) return;
  const url = target === "send" ? "/pages/parcel/send" : "/pages/parcel/hall";
  uni.redirectTo({ url });
}
</script>
<template>
  <view class="dock-wrap">
    <view class="dock-capsule" role="tablist">
      <view
        class="dock-tab dock-tab--send"
        :class="{ active: isSendActive }"
        role="tab"
        @tap="switchTab('send')"
      >
        <view class="dock-tab__inner">
          <view class="ico-send">
            <view class="ico-send__box" />
            <view class="ico-send__arrow" />
          </view>
          <text class="dock-tab__text">发单</text>
        </view>
      </view>

      <view
        class="dock-tab dock-tab--take"
        :class="{ active: isTakeActive }"
        role="tab"
        @tap="switchTab('take')"
      >
        <view class="dock-tab__inner">
          <view class="dock-tab__icon-box">
            <view class="ico-take">
              <view class="ico-take__bag" />
              <view class="ico-take__bolt" />
            </view>
            <text v-if="badgeCount > 0" class="dock-badge">
              {{ badgeCount > 99 ? "99+" : badgeCount }}
            </text>
          </view>
          <text class="dock-tab__text">接单</text>
        </view>
      </view>
    </view>
  </view>
</template>
<style scoped lang="scss">
.dock-wrap {
  position: fixed;
  left: 36rpx;
  right: 36rpx;
  bottom: max(18rpx, calc(env(safe-area-inset-bottom) - 16rpx));
  z-index: 30;
}

.dock-capsule {
  display: grid;
  grid-template-columns: 1fr 1fr;
  align-items: center;
  gap: 14rpx;
  padding: 12rpx;
  border-radius: 50rpx;
  background: rgba(255, 255, 255, 0.97);
  backdrop-filter: blur(18px);
  border: 1px solid #d9e7df;
  box-shadow: 0 20rpx 56rpx rgba(12, 24, 18, 0.14);
}

.dock-tab {
  min-height: 92rpx;
  border-radius: 40rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #5d7066;
  transition: background 0.16s ease, color 0.16s ease, transform 0.12s ease;
}

.dock-tab:active {
  transform: scale(0.98);
}

.dock-tab__inner {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 14rpx;
}

.dock-tab--send.active {
  background: linear-gradient(135deg, #fb923c 0%, #f97316 100%);
  color: #ffffff;
  box-shadow: 0 10rpx 24rpx rgba(249, 115, 22, 0.3);
}

.dock-tab--take.active {
  background: linear-gradient(135deg, #10a34a 0%, #07883b 100%);
  color: #ffffff;
  box-shadow: 0 10rpx 24rpx rgba(7, 136, 59, 0.28);
}

.dock-tab__icon-box {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
}

.dock-tab__text {
  font-size: 30rpx;
  font-weight: 700;
  letter-spacing: 2rpx;
  line-height: 1;
}

/* 发单图标：包裹 + 上扬发送标 */
.ico-send {
  width: 34rpx;
  height: 34rpx;
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
}

.ico-send__box {
  width: 26rpx;
  height: 22rpx;
  border: 3.5rpx solid currentColor;
  border-radius: 6rpx;
  box-sizing: border-box;
  margin-top: 6rpx;
}

.ico-send__arrow {
  position: absolute;
  top: 0;
  left: 50%;
  width: 12rpx;
  height: 12rpx;
  border-top: 3.5rpx solid currentColor;
  border-right: 3.5rpx solid currentColor;
  transform: translateX(-50%) rotate(-45deg);
}

/* 接单图标：配送箱 + 闪电 */
.ico-take {
  width: 34rpx;
  height: 34rpx;
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
}

.ico-take__bag {
  width: 26rpx;
  height: 24rpx;
  border: 3.5rpx solid currentColor;
  border-radius: 7rpx;
  box-sizing: border-box;
}

.ico-take__bolt {
  position: absolute;
  width: 10rpx;
  height: 10rpx;
  border-radius: 999rpx;
  background: currentColor;
}

.dock-badge {
  position: absolute;
  top: -12rpx;
  right: -18rpx;
  min-width: 30rpx;
  height: 30rpx;
  padding: 0 8rpx;
  border-radius: 999rpx;
  background: #ef4444;
  color: #ffffff;
  font-size: 19rpx;
  font-weight: 800;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 2rpx solid #ffffff;
  box-sizing: border-box;
}
</style>
