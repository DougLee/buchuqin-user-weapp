<script setup lang="ts">
defineProps<{
  hint: string;
  priceText: string;
  buttonText: string;
  disabled: boolean;
}>();

const emit = defineEmits<{
  (e: "submit"): void;
}>();
</script>

<template>
  <view class="submit safe-bottom">
    <view>
      <text class="muted">{{ hint }}</text>
      <text class="submit__price">¥{{ priceText }}</text>
    </view>
    <button class="primary-btn" :disabled="disabled" @tap="emit('submit')">
      {{ buttonText }}
    </button>
  </view>
</template>

<style scoped lang="scss">
.submit {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  background: #fff;
  padding: 18rpx 28rpx;
  display: flex;
  align-items: center;
  justify-content: space-between;
  box-shadow: 0 -10rpx 30rpx rgba(21, 75, 38, 0.09);
  z-index: 20;
}
.submit__price {
  display: block;
  font-size: 40rpx;
  font-weight: 900;
  color: #ff4d18;
}
.submit .primary-btn {
  width: 300rpx;
  margin: 0;
}
</style>
