<script setup lang="ts">
import { bannerClickable, openBannerTarget } from "../../../utils/bannerLink";
import type { Banner } from "../../../types";

defineProps<{
  banners: Banner[];
  loading: boolean;
}>();

/** Banner 主题：预置键映射渐变，自定义 hex 走内联底色。 */
const BANNER_THEMES: Record<string, string> = {
  green: "linear-gradient(120deg, #07883b 0%, #25b95a 60%, #41ce69 100%)",
  orange: "linear-gradient(120deg, #e25c05 0%, #ff7a21 60%, #ffa24d 100%)",
  dark: "linear-gradient(120deg, #1e2520 0%, #2f4436 60%, #159447 100%)",
};

function bannerStyle(banner: Banner) {
  const theme = BANNER_THEMES[banner.color];
  if (theme) return { background: theme };
  // 自定义 hex：纯色底，文字白字可读
  return { background: banner.color || "#07883b" };
}

/**
 * Banner 点击分发（IKE9YC）：配置了站内跳转优先（tab 页 switchTab），
 * 否则走图文详情（IK9SNN/IKC1AD 老逻辑）——统一收口 utils/bannerLink。
 */
function openBanner(banner: Banner) {
  openBannerTarget(banner);
}

/** Banner 可点性（IKE9YC）：配了跳转或图文详情都可点（驱动按压反馈样式） */
const hasBannerDetail = (banner: Banner) => bannerClickable(banner);
</script>

<template>
  <swiper
    v-if="!loading && banners.length"
    class="hero"
    autoplay
    circular
    :interval="4000"
    :duration="400"
    indicator-dots
    indicator-color="rgba(255, 255, 255, 0.45)"
    indicator-active-color="#ffffff"
  >
    <swiper-item v-for="banner in banners" :key="banner.id">
      <view
        class="hero__slide"
        :class="{ 'hero__slide--link': hasBannerDetail(banner) }"
        :style="bannerStyle(banner)"
        @tap="openBanner(banner)"
      >
        <image
          v-if="banner.image"
          class="hero__bg"
          :src="banner.image"
          mode="scaleToFill"
        />
        <!-- IKDEUR 三修（道哥方案）：scaleToFill 严格铺满——图边缘完整展示、
             零裁切零留白，展示对称性完全由设计图决定；防变形由 admin 上传口
             自动裁切到 2.55:1 兜底 -->
        <!-- IKC1AD：用户端 Banner 只显示图片，标题/副标题/角标退为内部字段；
             文字仅在无图兜底帧（渐变底）保留，纯色块无字不可读 -->
        <view v-if="!banner.image && banner.badge" class="hero__mask" />
        <template v-if="!banner.image">
          <text v-if="banner.badge" class="hero__tag">{{ banner.badge }}</text>
          <text v-if="banner.title" class="hero__title">{{ banner.title }}</text>
          <text v-if="banner.subtitle" class="hero__sub">{{ banner.subtitle }}</text>
        </template>
      </view>
    </swiper-item>
  </swiper>
  <!-- 未配置 Banner 时不渲染营销内容；loading 期间保留同构骨架。 -->
  <view v-else-if="loading" class="hero hero--skeleton" />
</template>

<style scoped lang="scss">
@import "../../../styles/theme.scss";

.hero {
  aspect-ratio: 2.55/1;
  /* IKDEUR 五修（真凶落网）：实测 banner 渲染宽 = 视口 − 仅左 padding
     （右 padding 不参与 swiper 宽度计算，右侧贴边 25px）——工具端老内核
     对 swiper 组件 width:100% 的计算怪癖。视口锚定显式宽绕开百分比链，
     左右各 28rpx 数学必然对称 */
  width: calc(100vw - 56rpx);
  max-width: calc(100vw - 56rpx);
  border-radius: 28rpx;
  overflow: hidden;
  margin-top: 24rpx;
  background: $primary-soft;
  box-shadow: 0 12rpx 32rpx rgba(21, 117, 54, 0.1);
}
.hero__slide {
  position: relative;
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  padding: 44rpx 40rpx;
  display: flex;
  flex-direction: column;
  justify-content: center;
  overflow: hidden;
}
/* 真图 Banner：背景图铺满 + 底部深色渐变遮罩，文字置顶保证可读。
 * IKDEUK 二修：image 是微信原生组件（有内在尺寸），inset 定界对它不
 * 生效——上轮删掉显式宽高后图回落默认尺寸直接摆烂。稳妥写法 =
 * left/top 锚定 + 显式 width/height:100%（image 必须显式宽高），不写
 * right/bottom 避免过约束；swiper-item 已 overflow:hidden 兜底裁切 */
.hero__bg {
  position: absolute;
  left: 0;
  top: 0;
  width: 100%;
  height: 100%;
}
.hero__mask {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    180deg,
    rgba(7, 40, 20, 0.05) 0%,
    rgba(7, 40, 20, 0.35) 55%,
    rgba(7, 40, 20, 0.72) 100%
  );
}
.hero__slide > text {
  position: relative;
  z-index: 1;
}
/* 可点击 Banner（IK9SNN）：轻按压反馈 */
.hero__slide--link:active {
  opacity: 0.92;
}
.hero__tag {
  align-self: flex-start;
  font-size: 20rpx;
  font-weight: 700;
  color: rgba(255, 255, 255, 0.92);
  border: 1rpx solid rgba(255, 255, 255, 0.55);
  border-radius: 999rpx;
  padding: 6rpx 20rpx;
}
.hero__title {
  margin-top: 20rpx;
  font-size: 44rpx;
  font-weight: 900;
  color: #fff;
  letter-spacing: 2rpx;
}
.hero__sub {
  margin-top: 12rpx;
  font-size: 24rpx;
  color: rgba(255, 255, 255, 0.85);
}
.hero--skeleton {
  background: linear-gradient(90deg, #edf2ed, #fff, #edf2ed);
  animation: shimmer-pulse 1.2s infinite;
  box-shadow: none;
}
</style>
