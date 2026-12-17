<script setup lang="ts">
import type { ParcelQuote } from "../../api/parcel";
import { money, sizeLabels } from "./ui";

defineProps<{
  open: boolean;
  quote?: ParcelQuote;
  packageCount: number;
  safePayable: number;
}>();

const emit = defineEmits<{
  close: [];
}>();
</script>

<template>
  <!-- 费用明细弹层 -->
  <template v-if="open && quote">
    <view class="p-mask" style="z-index: 40" @tap="emit('close')" />
    <view class="fee-sheet">
      <view class="fee-sheet__head">
        <text class="fee-sheet__title"
          >费用明细{{ packageCount > 1 ? `（共 ${packageCount} 件）` : "" }}</text
        >
        <text class="fee-sheet__close" @tap="emit('close')">收起</text>
      </view>
      <template v-if="quote.packages && quote.packages.length > 1">
        <view
          v-for="(p, i) in quote.packages"
          :key="i"
          class="fee-sheet__row"
        >
          <text class="fee-sheet__label"
            >包裹 #{{ i + 1 }} · {{ sizeLabels[p.size] }}</text
          >
          <text class="fee-sheet__val">¥{{ money(p.fee || 0) }}</text>
        </view>
      </template>
      <view class="fee-sheet__row">
        <text class="fee-sheet__label">基础服务费</text>
        <text class="fee-sheet__val">¥{{ money(quote.fee) }}</text>
      </view>
      <view v-if="(quote.urgentFee || 0) > 0" class="fee-sheet__row">
        <text class="fee-sheet__label">加急配送费（100%归跑腿员）</text>
        <text class="fee-sheet__val">+¥{{ money(quote.urgentFee || 0) }}</text>
      </view>
      <view class="fee-sheet__row">
        <text class="fee-sheet__label">优惠券（仅抵基础费）</text>
        <text class="fee-sheet__val" :class="{ 'is-discount': quote.discount > 0 }">{{
          quote.discount > 0 ? "-¥" + money(quote.discount) : "¥0.00"
        }}</text>
      </view>
      <view class="fee-sheet__row fee-sheet__row--total">
        <text class="fee-sheet__label">合计应付</text>
        <text class="fee-sheet__total">¥{{ money(safePayable) }}</text>
      </view>
    </view>
  </template>
</template>

<style scoped lang="scss">
@import "./parcel-tokens.scss";

.p-mask { position: fixed; inset: 0; background: rgba(15, 23, 42, 0.45); z-index: 55; }
.fee-sheet { position: fixed; left: 20rpx; right: 20rpx; bottom: calc(210rpx + env(safe-area-inset-bottom)); background: #fff; border-radius: 26rpx; padding: 26rpx 28rpx 22rpx; box-shadow: 0 18rpx 44rpx rgba(15, 23, 42, 0.16); z-index: 45; }
.fee-sheet__head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 16rpx; }
.fee-sheet__title { font-size: 28rpx; font-weight: 800; color: $p-deep; }
.fee-sheet__close { font-size: 24rpx; font-weight: 700; color: $p-sub; padding: 4rpx 8rpx; }
.fee-sheet__row { display: flex; align-items: center; justify-content: space-between; padding: 12rpx 0; }
.fee-sheet__row--total { margin-top: 8rpx; padding-top: 18rpx; border-top: 2rpx solid #edf3ee; }
.fee-sheet__label { font-size: 26rpx; color: $p-sub; }
.fee-sheet__val { font-size: 27rpx; font-weight: 700; color: $p-ink; font-variant-numeric: tabular-nums; }
.fee-sheet__val.is-discount { color: $p-money; }
.fee-sheet__total { font-size: 34rpx; font-weight: 800; color: $p-money; font-variant-numeric: tabular-nums; }
</style>
