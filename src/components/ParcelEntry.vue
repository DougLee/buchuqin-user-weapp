<script setup lang="ts">
function openParcelHall() {
  uni.navigateTo({ url: "/pages/parcel/hall" });
}
</script>
<template>
  <view class="parcel-banner" role="button" @tap="openParcelHall">
    <view class="parcel-banner__glow" />
    <view class="parcel-banner__icon">
      <text class="parcel-banner__glyph">取</text>
    </view>
    <view class="parcel-banner__copy">
      <view class="parcel-banner__top">
        <text class="parcel-banner__title">快递代拿</text>
        <text class="parcel-banner__pill">顺路赚零花</text>
      </view>
      <text class="parcel-banner__hint">实时抢单大厅 · 发单送到楼下或寝室</text>
    </view>
    <view class="parcel-banner__cta">
      <text>去大厅</text>
      <text class="parcel-banner__arrow">›</text>
    </view>
  </view>
</template>
<style scoped lang="scss">
@import "../styles/theme.scss";

.parcel-banner {
  position: relative;
  overflow: hidden;
  margin: 18rpx 0 22rpx;
  padding: 24rpx 26rpx;
  border-radius: 26rpx;
  background: linear-gradient(135deg, #0b3b24 0%, #105c36 58%, #167c46 100%);
  box-shadow: 0 12rpx 28rpx rgba(11, 59, 36, 0.18);
  display: flex;
  align-items: center;
  gap: 20rpx;
}

.parcel-banner__glow {
  position: absolute;
  right: -40rpx;
  top: -50rpx;
  width: 220rpx;
  height: 220rpx;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(163, 240, 189, 0.22) 0%, rgba(163, 240, 189, 0) 70%);
  pointer-events: none;
}

.parcel-banner__icon {
  flex: none;
  width: 78rpx;
  height: 78rpx;
  border-radius: 22rpx;
  background: rgba(255, 255, 255, 0.14);
  border: 1px solid rgba(255, 255, 255, 0.22);
  display: flex;
  align-items: center;
  justify-content: center;
}

.parcel-banner__glyph {
  color: #e9ffef;
  font-size: 36rpx;
  font-weight: 800;
}

.parcel-banner__copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8rpx;
}

.parcel-banner__top {
  display: flex;
  align-items: center;
  gap: 12rpx;
}

.parcel-banner__title {
  color: #ffffff;
  font-size: 32rpx;
  font-weight: 800;
  letter-spacing: 0.5rpx;
}

.parcel-banner__pill {
  font-size: 20rpx;
  font-weight: 700;
  color: #fff6e5;
  background: rgba(255, 166, 77, 0.28);
  border: 1px solid rgba(255, 198, 128, 0.42);
  padding: 2rpx 12rpx;
  border-radius: 999rpx;
}

.parcel-banner__hint {
  color: rgba(233, 250, 238, 0.84);
  font-size: 23rpx;
  line-height: 1.35;
}

.parcel-banner__cta {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 4rpx;
  padding: 12rpx 22rpx;
  border-radius: 999rpx;
  background: #ffffff;
  color: #0b3b24;
  font-size: 24rpx;
  font-weight: 800;
  box-shadow: 0 4rpx 12rpx rgba(0, 0, 0, 0.12);
}

.parcel-banner__arrow {
  font-size: 28rpx;
  line-height: 1;
}
</style>
