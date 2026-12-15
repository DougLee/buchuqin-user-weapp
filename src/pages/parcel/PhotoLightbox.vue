<script setup lang="ts">
import { computed, ref, watch } from "vue";

const props = defineProps<{
  visible: boolean;
  urls: string[];
  initialIndex?: number;
}>();
const emit = defineEmits<{
  (e: "close"): void;
}>();

const index = ref(0);
const scale = ref(1);
const renderKey = ref(0);

const safeList = computed(() => props.urls.filter(Boolean));
const currentUrl = computed(() => safeList.value[index.value] || safeList.value[0] || "");

watch(
  () => [props.visible, props.initialIndex, props.urls.length] as const,
  ([open, init]) => {
    if (!open) return;
    const maxIdx = Math.max(0, safeList.value.length - 1);
    index.value = Math.max(0, Math.min(maxIdx, Number(init) || 0));
    scale.value = 1;
    renderKey.value++;
  },
  { immediate: true },
);

function resetZoom() {
  scale.value = 1;
  renderKey.value++;
}
function toggleZoom() {
  scale.value = scale.value > 1.2 ? 1 : 2.2;
}
function prev() {
  if (safeList.value.length <= 1) return;
  index.value = (index.value - 1 + safeList.value.length) % safeList.value.length;
  resetZoom();
}
function next() {
  if (safeList.value.length <= 1) return;
  index.value = (index.value + 1) % safeList.value.length;
  resetZoom();
}
function onScale(e: { detail?: { scale?: number } }) {
  if (typeof e?.detail?.scale === "number") scale.value = e.detail.scale;
}
function close() {
  emit("close");
}
</script>
<template>
  <view v-if="visible && currentUrl" class="plb-mask" @tap="close" @touchmove.stop.prevent>
    <view class="plb-top" @tap.stop>
      <text class="plb-count">{{ safeList.length > 1 ? `${index + 1} / ${safeList.length}` : "双指缩放或点击放大" }}</text>
      <view class="plb-top__ops">
        <text class="plb-btn" @tap="toggleZoom">{{ scale > 1.2 ? "还原" : "放大" }}</text>
        <text class="plb-close" @tap="close">✕</text>
      </view>
    </view>

    <movable-area class="plb-stage" :scale-area="true" @tap.stop="toggleZoom">
      <movable-view
        :key="`${renderKey}-${index}`"
        class="plb-view"
        direction="all"
        :scale="true"
        :scale-min="1"
        :scale-max="4"
        :scale-value="scale"
        :out-of-bounds="true"
        @scale="onScale"
      >
        <image class="plb-img" :src="currentUrl" mode="aspectFit" />
      </movable-view>
    </movable-area>

    <view class="plb-bottom" @tap.stop>
      <button v-if="safeList.length > 1" class="plb-nav" @tap="prev">‹ 上一张</button>
      <text class="plb-tip">双指可自由缩放 · 拖动查看细节</text>
      <button v-if="safeList.length > 1" class="plb-nav" @tap="next">下一张 ›</button>
    </view>
  </view>
</template>
<style scoped lang="scss">
.plb-mask {
  position: fixed;
  inset: 0;
  z-index: 999;
  background: rgba(8, 12, 10, 0.94);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}
.plb-top {
  padding: calc(env(safe-area-inset-top) + 20rpx) 28rpx 16rpx;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
  z-index: 2;
}
.plb-count {
  font-size: 25rpx;
  font-weight: 700;
  color: rgba(255, 255, 255, 0.9);
  font-variant-numeric: tabular-nums;
}
.plb-top__ops {
  display: flex;
  align-items: center;
  gap: 14rpx;
}
.plb-btn {
  padding: 8rpx 22rpx;
  border-radius: 999rpx;
  background: rgba(255, 255, 255, 0.16);
  color: #fff;
  font-size: 24rpx;
  font-weight: 700;
}
.plb-close {
  width: 60rpx;
  height: 60rpx;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.18);
  color: #fff;
  font-size: 28rpx;
  display: flex;
  align-items: center;
  justify-content: center;
}
.plb-stage {
  flex: 1;
  width: 100%;
  min-height: 0;
  overflow: hidden;
}
.plb-view {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}
.plb-img {
  width: 100%;
  height: 100%;
}
.plb-bottom {
  padding: 18rpx 28rpx calc(env(safe-area-inset-bottom) + 28rpx);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
  z-index: 2;
}
.plb-tip {
  flex: 1;
  text-align: center;
  font-size: 22rpx;
  color: rgba(255, 255, 255, 0.72);
}
.plb-nav {
  margin: 0;
  padding: 0 24rpx;
  height: 64rpx;
  line-height: 64rpx;
  border-radius: 999rpx;
  background: rgba(255, 255, 255, 0.16);
  color: #fff;
  font-size: 24rpx;
  font-weight: 700;
  border: none;
}
.plb-nav::after {
  border: none;
}
</style>
