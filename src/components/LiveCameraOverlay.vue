<script setup lang="ts">
import { ref, watch } from "vue";

const props = defineProps<{
  visible: boolean;
  title?: string;
  hint?: string;
  doneLabel?: string;
  fallbackLabel?: string;
  statusBanner?: string;
}>();

const emit = defineEmits<{
  capture: [path: string];
  fallback: [];
  close: [];
}>();

const flash = ref<"auto" | "on" | "off">("auto");
const taking = ref(false);
const initFailed = ref(false);

function tip(title: string) {
  uni.showToast({ title, icon: "none" });
}

watch(
  () => props.visible,
  (open) => {
    if (open) {
      taking.value = false;
      initFailed.value = false;
    }
  },
);

function cycleFlash() {
  flash.value = flash.value === "auto" ? "on" : flash.value === "on" ? "off" : "auto";
}

function onCameraError() {
  initFailed.value = true;
  tip("未开启摄像头权限，已切换系统相机");
  emit("fallback");
}

function shoot() {
  if (taking.value || initFailed.value) return;
  taking.value = true;
  try {
    const ctx = uni.createCameraContext();
    ctx.takePhoto({
      quality: "normal",
      success: (res) => {
        taking.value = false;
        const path = res?.tempImagePath || "";
        if (path) emit("capture", path);
        else tip("拍照未返回图片，请重试");
      },
      fail: () => {
        taking.value = false;
        tip("拍照失败，已切换系统相机");
        emit("fallback");
      },
    });
  } catch {
    taking.value = false;
    emit("fallback");
  }
}
</script>
<template>
  <view v-if="visible" class="live-cam-overlay" @touchmove.stop.prevent>
    <camera
      class="live-cam__view"
      device-position="back"
      :flash="flash"
      resolution="medium"
      @error="onCameraError"
    />
    <view class="live-cam__top">
      <view class="live-cam__top-bar">
        <view class="live-cam__pill" @tap="emit('close')">
          <text>取消</text>
        </view>
        <text class="live-cam__title">{{ title || "现场拍照" }}</text>
        <view class="live-cam__pill" @tap="cycleFlash">
          <text>闪光:{{ flash === "auto" ? "自动" : flash === "on" ? "开" : "关" }}</text>
        </view>
      </view>
      <view v-if="statusBanner" class="live-cam__banner">
        <text>{{ statusBanner }}</text>
      </view>
      <view v-if="hint" class="live-cam__hint">
        <text>{{ hint }}</text>
      </view>
      <view class="live-cam__privacy">
        <text>小程序内直拍，不占用手机相册</text>
      </view>
    </view>

    <view class="live-cam__bottom">
      <view class="live-cam__side" @tap="emit('fallback')">
        <text class="live-cam__side-txt">{{ fallbackLabel || "系统相机" }}</text>
      </view>
      <view class="live-cam__shutter" :class="{ busy: taking }" @tap="shoot">
        <view class="live-cam__shutter-inner" />
      </view>
      <view class="live-cam__side" :class="{ 'live-cam__side--done': !!doneLabel }" @tap="emit('close')">
        <text class="live-cam__side-txt">{{ doneLabel || "返回" }}</text>
      </view>
    </view>
  </view>
</template>
<style scoped lang="scss">
.live-cam-overlay {
  position: fixed;
  inset: 0;
  z-index: 95;
  background: #000000;
  display: flex;
  flex-direction: column;
}
.live-cam__view {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.live-cam__top {
  position: relative;
  z-index: 2;
  padding: calc(env(safe-area-inset-top) + 24rpx) 28rpx 20rpx;
  background: linear-gradient(180deg, rgba(0, 0, 0, 0.72) 0%, rgba(0, 0, 0, 0) 100%);
}
.live-cam__top-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
}
.live-cam__title {
  font-size: 30rpx;
  font-weight: 800;
  color: #ffffff;
}
.live-cam__pill {
  padding: 10rpx 22rpx;
  border-radius: 999rpx;
  background: rgba(255, 255, 255, 0.2);
  color: #ffffff;
  font-size: 24rpx;
  font-weight: 700;
}
.live-cam__banner {
  margin-top: 16rpx;
  padding: 10rpx 20rpx;
  border-radius: 999rpx;
  background: rgba(16, 185, 129, 0.92);
  color: #ffffff;
  font-size: 24rpx;
  font-weight: 800;
  text-align: center;
  align-self: center;
}
.live-cam__hint {
  margin-top: 20rpx;
  padding: 14rpx 20rpx;
  border-radius: 16rpx;
  background: rgba(15, 23, 42, 0.62);
  color: #ffffff;
  font-size: 25rpx;
  font-weight: 600;
  text-align: center;
  line-height: 1.45;
}
.live-cam__privacy {
  margin-top: 12rpx;
  text-align: center;
  font-size: 22rpx;
  color: rgba(255, 255, 255, 0.85);
}
.live-cam__bottom {
  position: relative;
  z-index: 2;
  margin-top: auto;
  padding: 32rpx 40rpx calc(env(safe-area-inset-bottom) + 44rpx);
  background: linear-gradient(0deg, rgba(0, 0, 0, 0.78) 0%, rgba(0, 0, 0, 0) 100%);
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.live-cam__side {
  min-width: 140rpx;
  height: 76rpx;
  border-radius: 999rpx;
  background: rgba(255, 255, 255, 0.18);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 22rpx;
  box-sizing: border-box;
}
.live-cam__side--done {
  background: linear-gradient(135deg, #16a34a 0%, #15803d 100%);
}
.live-cam__side-txt {
  font-size: 25rpx;
  font-weight: 700;
  color: #ffffff;
}
.live-cam__shutter {
  width: 144rpx;
  height: 144rpx;
  border-radius: 50%;
  border: 8rpx solid #ffffff;
  padding: 10rpx;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
}
.live-cam__shutter.busy {
  opacity: 0.55;
}
.live-cam__shutter-inner {
  width: 100%;
  height: 100%;
  border-radius: 50%;
  background: #ffffff;
}
</style>
