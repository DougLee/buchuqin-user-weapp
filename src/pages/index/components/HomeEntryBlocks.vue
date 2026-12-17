<script setup lang="ts">
import { computed } from "vue";

const props = defineProps<{
  loading: boolean;
  wheelActive: boolean;
  hasGroup: boolean;
  parcelEntryEnabled: boolean;
  parcelWaitingCount: number;
  parcelMaxReward: number;
}>();

const emit = defineEmits<{
  wheel: [];
  group: [];
  parcel: [];
}>();

const parcelMaxRewardText = computed(() =>
  props.parcelMaxReward > 0
    ? (props.parcelMaxReward / 100).toFixed(2).replace(/\.?0+$/, "")
    : "",
);

const parcelWaitingBadge = computed(() =>
  props.parcelWaitingCount > 99
    ? "99+单待抢"
    : `${props.parcelWaitingCount}单待抢`,
);

const homeEntryCount = computed(
  () =>
    Number(props.wheelActive) +
    Number(props.hasGroup) +
    Number(props.parcelEntryEnabled),
);
</script>

<template>
  <!-- 首页双版块（IKD6FA）：左天天抽奖（进转盘页）+ 右楼栋福利群（弹二维码）。
       左卡转盘未配置/已下线时隐藏，右卡群码未配置时隐藏，都无则整块不渲染；
       卡片背景图走 COS（static.buchuqin.com，图自带右侧装饰，不再叠加 CSS 装饰） -->
  <!-- 2026-09-05 骨架屏：双卡区 loading 期间同构 shimmer 占位（与最终
       版块同栅格），数据到达零跳变；真卡见下方 v-if -->
  <view v-if="loading" class="homeblocks">
    <view
      v-for="n in 2"
      :key="n"
      class="homeblocks__card homeblocks__card--skeleton"
    />
  </view>
  <view
    v-else-if="homeEntryCount > 0"
    class="homeblocks"
    :class="`homeblocks--${homeEntryCount}`"
  >
    <template v-if="homeEntryCount === 3">
      <view
        v-if="wheelActive"
        class="homeblocks__tile homeblocks__tile--wheel"
        @tap="emit('wheel')"
      >
        <view class="homeblocks__tile-icon homeblocks__tile-icon--wheel">
          <text class="homeblocks__tile-glyph">奖</text>
        </view>
        <text class="homeblocks__tile-title">天天抽奖</text>
        <text class="homeblocks__tile-sub">每日抽券</text>
      </view>
      <view
        v-if="hasGroup"
        class="homeblocks__tile homeblocks__tile--group"
        @tap="emit('group')"
      >
        <view class="homeblocks__dot" />
        <view class="homeblocks__tile-icon homeblocks__tile-icon--group">
          <text class="homeblocks__tile-glyph">群</text>
        </view>
        <text class="homeblocks__tile-title">售后福利群</text>
        <text class="homeblocks__tile-sub">进群领福利</text>
      </view>
      <view
        v-if="parcelEntryEnabled"
        class="homeblocks__tile homeblocks__tile--parcel"
        @tap="emit('parcel')"
      >
        <text v-if="parcelWaitingCount > 0" class="homeblocks__tile-badge">{{
          parcelWaitingBadge
        }}</text>
        <view class="homeblocks__tile-icon homeblocks__tile-icon--parcel">
          <text class="homeblocks__tile-glyph">跑</text>
        </view>
        <text class="homeblocks__tile-title">跑腿服务</text>
        <text
          class="homeblocks__tile-sub"
          :class="{ 'homeblocks__tile-sub--hot': parcelWaitingCount > 0 }"
          >{{
            parcelWaitingCount > 0 && parcelMaxRewardText
              ? `最高 ¥${parcelMaxRewardText}`
              : "顺路帮拿"
          }}</text
        >
      </view>
    </template>
    <template v-else>
      <view
        v-if="wheelActive"
        class="homeblocks__card homeblocks__card--wheel"
        @tap="emit('wheel')"
      >
        <text class="homeblocks__title">天天抽奖</text>
        <text class="homeblocks__sub">每日 1 次 · 优惠券等你拿</text>
        <view class="homeblocks__cta">去试试手气 ›</view>
      </view>
      <view
        v-if="hasGroup"
        class="homeblocks__card homeblocks__card--group"
        @tap="emit('group')"
      >
        <view class="homeblocks__dot" />
        <text class="homeblocks__title">售后福利群</text>
        <text class="homeblocks__sub">进群领福利 · 优惠早知道</text>
        <view class="homeblocks__cta">一键加入 ›</view>
      </view>
      <view
        v-if="parcelEntryEnabled"
        class="homeblocks__card homeblocks__card--parcel"
        @tap="emit('parcel')"
      >
        <view class="homeblocks__parcel-head">
          <text class="homeblocks__title">跑腿服务</text>
          <text
            class="homeblocks__parcel-pill"
            :class="{ 'homeblocks__parcel-pill--hot': parcelWaitingCount > 0 }"
            >{{
              parcelWaitingCount > 0
                ? `${parcelWaitingCount} 单待抢`
                : "顺路赚零花"
            }}</text
          >
        </view>
        <text class="homeblocks__sub">{{
          parcelWaitingCount > 0 && parcelMaxRewardText
            ? `当前最高报酬 ¥${parcelMaxRewardText} · 顺路就能赚`
            : "顺路接单 · 2 元起送到寝室"
        }}</text>
        <view class="homeblocks__cta homeblocks__cta--parcel">{{
          parcelWaitingCount > 0 ? "去抢单 ›" : "抢单大厅 ›"
        }}</view>
      </view>
    </template>
  </view>
</template>

<style scoped lang="scss">
@import "../../../styles/theme.scss";

/* ---------- 首页双版块（IKD6FA）：左天天抽奖 + 右楼栋福利群 ---------- */
.homeblocks {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16rpx;
  margin-top: 20rpx;
}
.homeblocks--1 {
  grid-template-columns: 1fr;
}
.homeblocks--2 {
  grid-template-columns: 1fr 1fr;
}
.homeblocks--3 {
  grid-template-columns: repeat(3, 1fr);
  gap: 14rpx;
}
.homeblocks--1 .homeblocks__card {
  min-height: 156rpx;
  padding: 26rpx 30rpx;
}
.homeblocks__card--parcel {
  background: linear-gradient(135deg, #e5f6eb 0%, #f3fbf6 100%);
  border-color: #cfe6d7;
  box-shadow: 0 8rpx 24rpx rgba(15, 62, 34, 0.06);
}
.homeblocks__card--parcel .homeblocks__title {
  color: #0f331e;
}
.homeblocks__card--parcel .homeblocks__sub {
  color: #476855;
}
.homeblocks__parcel-head {
  display: flex;
  align-items: center;
  gap: 10rpx;
  flex-wrap: wrap;
}
.homeblocks__parcel-pill {
  font-size: 18rpx;
  font-weight: 700;
  color: #11803b;
  background: #ffffff;
  border: 1px solid #cce5d5;
  padding: 2rpx 12rpx;
  border-radius: 999rpx;
}
.homeblocks__parcel-pill--hot {
  color: #ffffff;
  background: linear-gradient(135deg, #ff6b2c 0%, #ef4444 100%);
  border-color: transparent;
  box-shadow: 0 4rpx 12rpx rgba(239, 68, 68, 0.24);
}
.homeblocks__tile-badge {
  position: absolute;
  top: 10rpx;
  right: 10rpx;
  padding: 3rpx 10rpx;
  border-radius: 999rpx;
  background: linear-gradient(135deg, #ff6b2c 0%, #ef4444 100%);
  color: #ffffff;
  font-size: 18rpx;
  font-weight: 800;
  line-height: 1.25;
  box-shadow: 0 4rpx 10rpx rgba(239, 68, 68, 0.26);
}
.homeblocks__tile-sub--hot {
  color: #d9480f !important;
  font-weight: 700;
}
.homeblocks__cta--parcel {
  display: inline-flex;
  align-items: center;
  padding: 6rpx 18rpx;
  border-radius: 999rpx;
  background: #169e4b;
  color: #ffffff !important;
  font-size: 20rpx;
}
/* 3 项并排：图标 + 文字轻巧金刚格 */
.homeblocks__tile {
  position: relative;
  border-radius: 26rpx;
  padding: 24rpx 12rpx 22rpx;
  background: #ffffff;
  border: 1px solid #e4ede7;
  box-shadow: 0 6rpx 20rpx rgba(15, 42, 26, 0.045);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 8rpx;
}
.homeblocks__tile:active {
  transform: scale(0.97);
  opacity: 0.92;
}
.homeblocks__tile-icon {
  width: 72rpx;
  height: 72rpx;
  border-radius: 22rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 4rpx;
}
.homeblocks__tile-icon--wheel {
  background: linear-gradient(145deg, #e2f7e4 0%, #c8f0cf 100%);
  color: #0f7a38;
}
.homeblocks__tile-icon--group {
  background: linear-gradient(145deg, #fff1e2 0%, #ffe0c2 100%);
  color: #c2570f;
}
.homeblocks__tile-icon--parcel {
  background: linear-gradient(145deg, #e5f6eb 0%, #c6eed6 100%);
  color: #169e4b;
}
.homeblocks__tile-glyph {
  font-size: 34rpx;
  font-weight: 900;
  line-height: 1;
}
.homeblocks__tile-title {
  font-size: 26rpx;
  font-weight: 800;
  color: #13221a;
  line-height: 1.2;
}
.homeblocks__tile-sub {
  font-size: 20rpx;
  color: #6f8076;
  line-height: 1.2;
}
.homeblocks__card {
  position: relative;
  /* 加高（道哥 25.png 反馈）：164→200rpx */
  min-height: 200rpx;
  border-radius: 28rpx;
  padding: 24rpx 24rpx;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  overflow: hidden;
  border: 2rpx solid rgba(21, 148, 71, 0.06);
}
/* 卡片背景图 v3（COS static.buchuqin.com）：v1 源图自带白边 → v2 裁边后右缘仍带
   一圈柔光渐变（贴边像描边）→ v3 在包围盒基础上四边再内缩 24px 切进纯填充区；
   图自带右侧装饰，right center/cover 保住装饰区，文字压左侧留白区，同色兜底 */
.homeblocks__card--wheel {
  background:
    url("https://static.buchuqin.com/app/public/home-card-wheel-v4.webp") right
      center / cover no-repeat,
    #e2f7e4;
  border-color: rgba(37, 185, 90, 0.28);
  box-shadow: 0 8rpx 24rpx rgba(7, 136, 59, 0.08);
}
.homeblocks__card--wheel .homeblocks__title,
.homeblocks__card--wheel .homeblocks__cta {
  color: $primary-dark;
}
.homeblocks__card--wheel .homeblocks__sub {
  color: #2f8a52;
}
.homeblocks__card--group {
  background:
    url("https://static.buchuqin.com/app/public/home-card-group-v4.webp") right
      center / cover no-repeat,
    #fff1e2;
  border-color: rgba(255, 122, 33, 0.24);
  box-shadow: 0 8rpx 24rpx rgba(217, 95, 16, 0.08);
}
.homeblocks__card--group .homeblocks__title,
.homeblocks__card--group .homeblocks__cta {
  color: #c2570f;
}
.homeblocks__card--group .homeblocks__sub {
  color: #b96f33;
}
.homeblocks__title {
  font-size: 30rpx;
  font-weight: 900;
  letter-spacing: 1rpx;
}
.homeblocks__sub {
  font-size: 20rpx;
  margin-top: 6rpx;
}
.homeblocks__cta {
  font-size: 18rpx;
  font-weight: 800;
  margin-top: 12rpx;
}
/* 右上红点：群卡暗示新福利 */
.homeblocks__dot {
  position: absolute;
  top: 18rpx;
  right: 22rpx;
  width: 16rpx;
  height: 16rpx;
  background: #ff4d2e;
  border-radius: 50%;
  border: 3rpx solid #fdf8ef;
}
/* 按压反馈：轻缩放不位移 */
.homeblocks__card:active {
  transform: scale(0.97);
  opacity: 0.92;
}
.homeblocks__card--skeleton {
  border: none;
  box-shadow: none;
  background: linear-gradient(90deg, #edf2ed, #fff, #edf2ed);
  animation: shimmer-pulse 1.2s infinite;
}
</style>
