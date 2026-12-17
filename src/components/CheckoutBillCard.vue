<script setup lang="ts">
import { fenToYuan } from "../utils/money";

withDefaults(
  defineProps<{
    productAmount: number;
    deliveryFee: number;
    discount: number;
    payableAmount: number;
    couponLabel: string;
    totalLabel?: string;
    thresholdAmount?: number;
  }>(),
  {
    totalLabel: "合计",
    thresholdAmount: 0,
  },
);
</script>

<template>
  <view class="bill card">
    <view>
      <text>
        商品金额<text v-if="thresholdAmount > 0">（¥{{ fenToYuan(thresholdAmount) }} 起送）</text>
      </text>
      <text>¥{{ fenToYuan(productAmount) }}</text>
    </view>
    <view>
      <text>配送费</text>
      <text>¥{{ fenToYuan(deliveryFee) }}</text>
    </view>
    <view class="bill__coupon">
      <text>{{ couponLabel }}</text>
      <text>−¥{{ fenToYuan(discount) }}</text>
    </view>
    <view class="bill__total">
      <text>{{ totalLabel }}</text>
      <text>¥{{ fenToYuan(payableAmount) }}</text>
    </view>
  </view>
</template>

<style scoped lang="scss">
@import "../styles/theme.scss";
.bill {
  margin-top: 22rpx;
  padding: 26rpx;
}
.bill > view {
  display: flex;
  justify-content: space-between;
  padding: 12rpx;
}
.bill__coupon {
  color: $primary-dark;
}
.bill__total {
  border-top: 2rpx dashed $line;
  margin-top: 12rpx;
  padding-top: 24rpx !important;
  font-weight: 900;
  font-size: 34rpx;
}
</style>
