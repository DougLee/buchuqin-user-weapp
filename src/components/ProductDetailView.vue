<script setup lang="ts">
import { fenToYuan } from "../utils/money";
import { countdownText, PROMO_TAG } from "../utils/promotion";

export interface ProductDetailPromo {
  type: string;
  endsAt: string;
}

export interface ProductDetailGuarantee {
  title: string;
  sub: string;
}

withDefaults(
  defineProps<{
    loading: boolean;
    error: boolean;
    hasProduct: boolean;
    gallery: string[];
    name: string;
    subtitle?: string;
    visualTag?: string;
    visualTagPromo?: boolean;
    price: number;
    originalPrice?: number;
    showOriginalPrice?: boolean;
    promo?: ProductDetailPromo | null;
    now: number;
    soldOut: boolean;
    stockHint?: string;
    limitText?: string;
    guarantees: ProductDetailGuarantee[];
    description?: string;
    extraNote?: string;
    storyEyebrow: string;
    storyTitle: string;
    storyDesc: string;
    cartCount?: number;
    ctaLabel: string;
    ctaDisabled: boolean;
  }>(),
  {
    subtitle: "",
    visualTag: "",
    visualTagPromo: false,
    originalPrice: 0,
    showOriginalPrice: true,
    promo: null,
    stockHint: "",
    limitText: "",
    description: "",
    extraNote: "",
    cartCount: 0,
  },
);

const emit = defineEmits<{
  (e: "retry"): void;
  (e: "service"): void;
  (e: "cart"): void;
  (e: "add"): void;
}>();
</script>

<template>
  <view v-if="error" class="detail-error card" @tap="emit('retry')">
    <text class="detail-error__title">商品加载失败</text>
    <text class="muted">网络异常或商品已下架，点击重试</text>
  </view>
  <view v-else-if="loading || !hasProduct" class="detail">
    <view class="visual detail-skeleton__visual" />
    <view class="content">
      <view class="card detail-skeleton__block" />
      <view class="card detail-skeleton__block detail-skeleton__block--short" />
    </view>
  </view>
  <view v-else class="detail">
    <view class="visual">
      <swiper
        class="visual__swiper"
        :indicator-dots="gallery.length > 1"
        indicator-color="rgba(21, 75, 38, 0.25)"
        indicator-active-color="#159447"
        :circular="gallery.length > 1"
      >
        <swiper-item v-for="(img, i) in gallery" :key="i">
          <image :src="img" mode="aspectFit" :alt="name" />
        </swiper-item>
      </swiper>
      <text
        v-if="visualTag"
        class="visual__tag"
        :class="{ 'visual__tag--promo': visualTagPromo }"
      >
        {{ visualTag }}
      </text>
    </view>
    <view class="content">
      <view class="card info">
        <text class="info__name">{{ name }}</text>
        <text class="info__sub">{{ subtitle }}</text>
        <view class="info__price">
          <text class="price">
            <text class="price__symbol">¥</text>{{ fenToYuan(price) }}
          </text>
          <text v-if="showOriginalPrice" class="original">
            ¥{{ fenToYuan(originalPrice) }}
          </text>
          <text v-if="promo" class="promo-count">
            {{ PROMO_TAG[promo.type] }} · 距结束 {{ countdownText(promo.endsAt, now) }}
          </text>
          <text v-if="soldOut" class="stock-flag stock-flag--out">已抢完</text>
          <text v-else-if="stockHint" class="stock-flag">{{ stockHint }}</text>
          <text v-if="limitText" class="stock-flag">{{ limitText }}</text>
        </view>
      </view>
      <view class="card guarantee">
        <view v-for="item in guarantees" :key="item.title">
          <text class="guarantee__title">{{ item.title }}</text>
          <text class="muted">{{ item.sub }}</text>
        </view>
      </view>
      <view v-if="promo?.type === 'clearance'" class="card clearance">
        <text class="clearance__title">临期特惠</text>
        <text class="clearance__text">
          本商品临近保质期，请在保质期内尽快食用；介意慎拍，售出后不支持以此为由退换。
        </text>
      </view>
      <view v-if="description" class="card desc">
        <text class="desc__title">商品介绍</text>
        <text class="desc__text">{{ description }}</text>
      </view>
      <view v-if="extraNote" class="card desc">
        <text class="desc__text">{{ extraNote }}</text>
      </view>
      <view class="story">
        <text class="story__eyebrow">{{ storyEyebrow }}</text>
        <text class="story__title">{{ storyTitle }}</text>
        <text class="muted">{{ storyDesc }}</text>
      </view>
    </view>
    <view class="bottom safe-bottom">
      <!-- #ifdef MP-WEIXIN -->
      <button class="service-mini" aria-label="客服" @tap="emit('service')">
        客服
      </button>
      <button class="service-mini" open-type="share" aria-label="分享">
        分享
      </button>
      <!-- #endif -->
      <!-- #ifndef MP-WEIXIN -->
      <button class="service-mini" aria-label="客服" @tap="emit('service')">
        客服
      </button>
      <!-- #endif -->
      <button class="bag" @tap="emit('cart')">
        购物车 {{ cartCount || "" }}
      </button>
      <button class="primary-btn" :disabled="ctaDisabled" @tap="emit('add')">
        {{ ctaLabel }}
      </button>
    </view>
  </view>
</template>

<style scoped lang="scss">
@import "../styles/theme.scss";
.detail {
  min-height: 100vh;
  background: $paper;
  padding-bottom: 170rpx;
}
.visual {
  height: 600rpx;
  background: radial-gradient(
    circle at 50% 45%,
    #fff 0,
    $primary-soft 58%,
    #d9f4df 100%
  );
  position: relative;
}
.visual__swiper,
.visual__swiper swiper-item,
.visual image {
  width: 100%;
  height: 100%;
}
.visual__swiper {
  height: 100%;
}
.visual__tag {
  position: absolute;
  left: 32rpx;
  bottom: 30rpx;
  background: $primary;
  color: #fff;
  padding: 12rpx 22rpx;
  border-radius: 28rpx;
  font-weight: 800;
}
.visual__tag--promo {
  background: $orange;
}
.content {
  padding: 0 28rpx;
  margin-top: -24rpx;
  position: relative;
}
.info {
  padding: 32rpx;
}
.info__name {
  display: block;
  font-size: 44rpx;
  font-weight: 900;
}
.info__sub {
  display: block;
  color: #667069;
  margin-top: 10rpx;
}
.info__price {
  display: flex;
  align-items: baseline;
  gap: 16rpx;
  margin-top: 28rpx;
  flex-wrap: wrap;
}
.info__price .price {
  font-size: 48rpx;
}
.original {
  text-decoration: line-through;
  color: #667069;
}
.promo-count {
  align-self: center;
  padding: 4rpx 14rpx;
  border-radius: 18rpx;
  font-size: 20rpx;
  font-weight: 800;
  color: $orange;
  background: $cream;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.stock-flag {
  align-self: center;
  padding: 4rpx 14rpx;
  border-radius: 18rpx;
  font-size: 20rpx;
  font-weight: 800;
  color: $orange;
  background: $cream;
}
.stock-flag--out {
  color: #fff;
  background: $orange;
}
.primary-btn[disabled] {
  opacity: 0.55;
}
.service-mini {
  width: 92rpx;
  height: 92rpx;
  border-radius: 50%;
  background: $paper;
  color: #8a938d;
  border: 2rpx solid $line;
  font-size: 20rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  margin: 0;
  flex-shrink: 0;
}
.guarantee {
  display: grid;
  grid-template-columns: 1fr 1fr;
  margin-top: 22rpx;
  padding: 26rpx;
  background: linear-gradient(135deg, #f3fff5, #fff);
}
.guarantee > view + view {
  border-left: 2rpx solid $line;
  padding-left: 28rpx;
}
.guarantee__title {
  display: block;
  font-weight: 800;
  margin-bottom: 6rpx;
  color: $primary-dark;
}
.clearance {
  margin-top: 22rpx;
  padding: 26rpx;
  background: linear-gradient(135deg, #fff8ec, #fff);
  border: 2rpx solid rgba(230, 162, 60, 0.35);
}
.clearance__title {
  display: block;
  font-size: 28rpx;
  font-weight: 900;
  color: #b1560f;
  margin-bottom: 12rpx;
}
.clearance__text {
  display: block;
  font-size: 25rpx;
  line-height: 1.8;
  color: $ink;
}
.desc {
  margin-top: 22rpx;
  padding: 26rpx;
}
.desc__title {
  display: block;
  font-size: 28rpx;
  font-weight: 900;
  margin-bottom: 12rpx;
}
.desc__text {
  display: block;
  font-size: 25rpx;
  line-height: 1.8;
  color: $ink;
  white-space: pre-line;
  word-break: break-all;
}
.story {
  padding: 48rpx 10rpx;
}
.story__eyebrow {
  color: $primary-dark;
  font-weight: 800;
}
.story__title {
  display: block;
  font-size: 38rpx;
  font-weight: 900;
  margin: 14rpx 0;
  line-height: 1.4;
}
.bottom {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  background: #fff;
  padding: 18rpx 28rpx;
  display: flex;
  gap: 18rpx;
  box-shadow: 0 -10rpx 30rpx rgba(21, 75, 38, 0.09);
  z-index: 20;
}
.bottom button {
  margin: 0;
  min-height: 92rpx;
}
.bag {
  width: 220rpx;
  border-radius: 46rpx;
  background: $primary-soft;
  color: $primary-dark;
  border: 2rpx solid rgba(37, 185, 90, 0.18);
  font-weight: 800;
}
.bottom .primary-btn {
  flex: 1;
}
.detail-error {
  margin: 28rpx;
  padding: 160rpx 30rpx;
  text-align: center;
}
.detail-error__title {
  display: block;
  font-weight: 900;
  color: $primary-dark;
  margin-bottom: 8rpx;
}
.detail-skeleton__visual {
  animation: shimmer-pulse 1.2s infinite;
}
.detail-skeleton__block {
  height: 260rpx;
  margin-top: 22rpx;
  animation: shimmer-pulse 1.2s infinite;
}
.detail-skeleton__block--short {
  height: 160rpx;
}
</style>
