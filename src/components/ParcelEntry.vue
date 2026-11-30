<script setup lang="ts">
function openParcel() {
  uni.navigateTo({ url: "/pages/parcel/index" });
}
</script>
<template>
  <view class="parcel-entry card" role="button" @tap="openParcel">
    <view class="parcel-entry__copy">
      <text class="parcel-entry__title">快递代拿</text>
      <text class="parcel-entry__hint">找人取快递，也可以帮人取件</text>
    </view>
    <text class="link-chip">进入</text>
  </view>
</template>
<style scoped lang="scss">
@import "../styles/theme.scss";
.parcel-entry {
  margin: 20rpx 0;
  min-height: 96rpx;
  padding: 20rpx 26rpx;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20rpx;
}
.parcel-entry__copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4rpx;
}
.parcel-entry__title {
  color: $ink;
  font-size: 30rpx;
  font-weight: 800;
}
.parcel-entry__hint {
  color: $muted;
  font-size: 24rpx;
}
</style>
