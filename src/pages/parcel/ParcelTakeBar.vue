<script setup lang="ts">
const props = defineProps<{
  active: "hall" | "orders" | "earnings";
  activeCount?: number;
}>();

function go(target: "hall" | "orders" | "earnings") {
  if (props.active === target) return;
  const url =
    target === "hall"
      ? "/pages/parcel/hall"
      : target === "orders"
        ? "/pages/parcel/orders?role=runner"
        : "/pages/parcel/earnings";
  uni.redirectTo({ url });
}
</script>
<template>
  <view class="take-bar" role="tablist">
    <view
      class="take-bar__item"
      :class="{ active: active === 'hall' }"
      role="tab"
      @tap="go('hall')"
    >
      <text>跑腿大厅</text>
    </view>
    <view
      class="take-bar__item"
      :class="{ active: active === 'orders' }"
      role="tab"
      @tap="go('orders')"
    >
      <text>我接的单</text>
      <text v-if="(activeCount ?? 0) > 0" class="take-bar__badge">
        {{ (activeCount ?? 0) > 99 ? "99+" : activeCount }}
      </text>
    </view>
    <view
      class="take-bar__item"
      :class="{ active: active === 'earnings' }"
      role="tab"
      @tap="go('earnings')"
    >
      <text>我的收益</text>
    </view>
  </view>
</template>
<style scoped lang="scss">
.take-bar {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8rpx;
  padding: 8rpx;
  border-radius: 22rpx;
  background: #e7f0ea;
  border: 1px solid #d5e6dc;
}

.take-bar__item {
  height: 70rpx;
  border-radius: 16rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8rpx;
  font-size: 26rpx;
  font-weight: 600;
  color: #4f665a;
  transition: background 0.14s ease, color 0.14s ease;
}

.take-bar__item.active {
  background: #ffffff;
  color: #07883b;
  font-weight: 800;
  box-shadow: 0 4rpx 14rpx rgba(7, 136, 59, 0.12);
}

.take-bar__badge {
  min-width: 30rpx;
  height: 30rpx;
  padding: 0 8rpx;
  border-radius: 999rpx;
  background: #f97316;
  color: #ffffff;
  font-size: 19rpx;
  font-weight: 800;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
}
</style>
