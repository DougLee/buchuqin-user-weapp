<script setup lang="ts">
function openParcelHall() {
  uni.navigateTo({ url: "/pages/parcel/hall" });
}
</script>
<template>
  <view class="parcel-banner" role="button" @tap="openParcelHall">
    <view class="parcel-banner__copy">
      <view class="parcel-banner__top">
        <text class="parcel-banner__title">校园快递代拿</text>
        <text class="parcel-banner__pill">顺路赚零花</text>
      </view>
      <text class="parcel-banner__hint">顺路帮拿赚服务费 · 2 元起送到楼下或寝室</text>
    </view>
    <view class="parcel-banner__cut" />
    <view class="parcel-banner__cta">
      <text>抢单大厅</text>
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
  padding: 26rpx 24rpx 26rpx 28rpx;
  border-radius: 30rpx;
  background: linear-gradient(135deg, #e5f6eb 0%, #f3fbf6 100%);
  border: 1px solid #d1e7d8;
  box-shadow: 0 8rpx 24rpx rgba(15, 62, 34, 0.06);
  display: flex;
  align-items: center;
  gap: 20rpx;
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
  color: #0f331e;
  font-size: 32rpx;
  font-weight: 800;
  letter-spacing: -0.5rpx;
}

.parcel-banner__pill {
  font-size: 20rpx;
  font-weight: 700;
  color: #11803b;
  background: #ffffff;
  border: 1px solid #cce5d5;
  padding: 3rpx 14rpx;
  border-radius: 999rpx;
}

.parcel-banner__hint {
  color: #476855;
  font-size: 23rpx;
  line-height: 1.4;
}

.parcel-banner__cut {
  flex: none;
  width: 2rpx;
  height: 68rpx;
  border-left: 3rpx dashed rgba(16, 125, 58, 0.24);
}

.parcel-banner__cta {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 4rpx;
  padding: 14rpx 22rpx;
  border-radius: 999rpx;
  background: #169e4b;
  color: #ffffff;
  font-size: 24rpx;
  font-weight: 700;
  box-shadow: 0 6rpx 16rpx rgba(22, 158, 75, 0.22);
}

.parcel-banner__arrow {
  font-size: 28rpx;
  line-height: 1;
}
</style>
