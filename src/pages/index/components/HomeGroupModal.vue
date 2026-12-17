<script setup lang="ts">
defineProps<{
  open: boolean;
  qrcode: string;
  tip?: string;
}>();

const emit = defineEmits<{
  close: [];
}>();
</script>

<template>
  <!-- 售后福利群弹窗（IKD6FA/IKQYUD 合并）：主动点卡与每日首进共用，长按识别进群 -->
  <view v-if="open && qrcode" class="gad-mask" @tap="emit('close')">
    <view class="gad" @tap.stop>
      <view class="gad__head">
        <view class="gad__badge" />
        <view class="gad__titles">
          <text class="gad__title">售后福利群</text>
          <text class="gad__sub">专属售后通道 · 福利优先享</text>
        </view>
        <text
          class="gad__close"
          role="button"
          aria-label="关闭"
          @tap="emit('close')"
          >✕</text
        >
      </view>
      <view class="gad__body">
        <image
          :src="qrcode"
          class="gad__qr"
          mode="aspectFit"
          show-menu-by-longpress
        />
        <text class="gad__hint">{{
          tip || "长按识别二维码 · 加入福利群"
        }}</text>
        <text class="gad__hint--sub"
          >售后进度提醒 · 专属优惠券第一时间掌握</text
        >
        <button class="gad__btn" @tap="emit('close')">我知道了</button>
      </view>
    </view>
  </view>
</template>

<style scoped lang="scss">
@import "../../../styles/theme.scss";

/* IKQYUD 每日福利群弹窗：居中大卡，与订单页福利群卡同语言 */
.gad-mask {
  position: fixed;
  inset: 0;
  z-index: 90;
  background: rgba(6, 46, 35, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 48rpx;
}
.gad {
  width: 100%;
  max-width: 580rpx;
  background: #fff;
  border-radius: 28rpx;
  overflow: hidden;
  animation: gad-pop 0.2s ease;
}
@keyframes gad-pop {
  from {
    opacity: 0;
    transform: scale(0.94);
  }
}
.gad__head {
  display: flex;
  align-items: center;
  gap: 16rpx;
  padding: 26rpx 28rpx;
  background: linear-gradient(135deg, $primary-dark, $primary);
  color: #fff;
}
.gad__badge {
  position: relative;
  width: 44rpx;
  height: 36rpx;
  border: 3rpx solid rgba(255, 255, 255, 0.95);
  border-radius: 12rpx;
  flex: 0 0 auto;
}
.gad__badge::after {
  content: "";
  position: absolute;
  right: -10rpx;
  bottom: -6rpx;
  width: 16rpx;
  height: 14rpx;
  border: 3rpx solid rgba(255, 255, 255, 0.95);
  border-radius: 6rpx 6rpx 6rpx 2rpx;
  background: linear-gradient(135deg, $primary-dark, $primary);
}
.gad__titles {
  display: flex;
  flex-direction: column;
  gap: 4rpx;
  flex: 1;
  min-width: 0;
}
.gad__title {
  font-size: 30rpx;
  font-weight: 800;
  letter-spacing: 2rpx;
}
.gad__sub {
  font-size: 21rpx;
  opacity: 0.85;
}
.gad__close {
  flex: 0 0 auto;
  padding: 6rpx 4rpx 6rpx 20rpx;
  font-size: 28rpx;
  color: rgba(255, 255, 255, 0.85);
}
.gad__body {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 34rpx 34rpx 30rpx;
}
.gad__qr {
  width: 400rpx;
  height: 400rpx;
  border-radius: 20rpx;
  border: 1rpx solid rgba(32, 74, 45, 0.08);
  background: #fafbfa;
}
.gad__hint {
  margin-top: 20rpx;
  font-size: 26rpx;
  font-weight: 700;
  color: #153628;
  letter-spacing: 1rpx;
}
.gad__hint--sub {
  margin-top: 8rpx;
  font-size: 22rpx;
  font-weight: 400;
  color: $muted;
  line-height: 1.6;
}
.gad__btn {
  margin-top: 26rpx;
  width: 100%;
  height: 84rpx;
  line-height: 84rpx;
  border-radius: 42rpx;
  background: linear-gradient(135deg, $primary-dark, $primary);
  color: #fff;
  font-size: 28rpx;
  font-weight: 700;
  border: none;
  box-shadow: 0 10rpx 24rpx rgba(7, 136, 59, 0.18);
}
.gad__btn::after {
  border: none;
}
</style>
