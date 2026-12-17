<script setup lang="ts">
export interface OrderTimelineStep {
  key: string;
  title: string;
  description?: string;
  timeText?: string;
  done?: boolean;
  images?: string[];
}

withDefaults(
  defineProps<{
    steps: OrderTimelineStep[];
    variant?: "day" | "night";
  }>(),
  {
    variant: "day",
  },
);

function preview(images: string[], current: string) {
  uni.previewImage({ urls: images, current });
}
</script>

<template>
  <view class="timeline card" :class="`timeline--${variant}`">
    <view
      v-for="(step, i) in steps"
      :key="step.key + String(i)"
      class="step"
      :class="{ 'step--done': step.done }"
    >
      <view class="step__rail">
        <view class="step__dot">{{ variant === "day" ? i + 1 : "" }}</view>
        <view v-if="i < steps.length - 1" class="step__line" />
      </view>
      <view>
        <text class="step__title">{{ step.title }}</text>
        <text v-if="variant === 'day' && step.description" class="step__desc">
          {{ step.description }}
        </text>
        <text v-if="step.timeText" class="step__time">{{ step.timeText }}</text>
        <text v-if="variant === 'night' && step.description" class="step__note">
          {{ step.description }}
        </text>
        <view v-if="step.images?.length" class="step__proof">
          <image
            v-for="url in step.images"
            :key="url"
            :src="url"
            mode="aspectFill"
            @tap="preview(step.images!, url)"
          />
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped lang="scss">
@import "../styles/theme.scss";
.timeline {
  padding: 32rpx;
}
.step {
  display: flex;
  gap: 24rpx;
  min-height: 132rpx;
  color: #667069;
}
.timeline--night .step {
  min-height: 110rpx;
}
.step--done {
  color: $ink;
}
.step__rail {
  display: flex;
  flex-direction: column;
  align-items: center;
}
.step__dot {
  width: 54rpx;
  height: 54rpx;
  border-radius: 50%;
  border: 3rpx solid $line;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 900;
}
.step--done .step__dot {
  background: $primary;
  color: #fff;
  border-color: $primary;
}
.timeline--night .step__dot {
  width: 26rpx;
  height: 26rpx;
  margin-top: 8rpx;
  background: #1e2520;
  border: 3rpx solid rgba(255, 224, 130, 0.6);
}
.step__line {
  width: 3rpx;
  flex: 1;
  background: $line;
}
.step--done .step__line {
  background: $primary;
}
.step__title,
.step__desc {
  display: block;
}
.step__title {
  font-weight: 900;
  font-size: 30rpx;
}
.timeline--night .step__title {
  color: $ink;
}
.step__desc {
  font-size: 23rpx;
  margin-top: 8rpx;
}
.step__time {
  display: block;
  font-size: 21rpx;
  color: #9aa39d;
  margin-top: 6rpx;
}
.step__note {
  display: block;
  margin-top: 12rpx;
  color: #637366;
  font-size: 26rpx;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
}
.step__proof {
  display: flex;
  flex-wrap: wrap;
  gap: 14rpx;
  margin: 20rpx 0;
}
.step__proof image {
  width: 144rpx;
  height: 144rpx;
  border-radius: 18rpx;
  border: 1px solid #dfe7db;
}
</style>
