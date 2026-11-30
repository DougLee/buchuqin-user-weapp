<script setup lang="ts">
function openParcel() {
  uni.navigateTo({ url: "/pages/parcel/index" });
}
</script>
<template>
  <view class="parcel-entry card" role="button" @tap="openParcel">
    <text class="parcel-entry__title">快递代拿</text>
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
}
.parcel-entry__title {
  color: $ink;
  font-size: 30rpx;
  font-weight: 800;
}
</style>
