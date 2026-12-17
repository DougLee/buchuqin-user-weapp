<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from "vue";
import { fenToYuan } from "../../../utils/money";
import { PROMO_TITLE } from "../../../utils/promotion";
import type { HomePromotion } from "../../../types";

const props = defineProps<{
  promotions: HomePromotion[];
  now: number;
  visible: boolean;
  seckillLabel?: string;
  clearanceLabel?: string;
}>();

const emit = defineEmits<{
  select: [type: string];
}>();

const promoTitle = (type: string) =>
  type === "seckill"
    ? props.seckillLabel || PROMO_TITLE.seckill
    : props.clearanceLabel || PROMO_TITLE.clearance;

/** 按 type 分组渲染（同组共用标题），组倒计时取最早结束的活动。
 *  IKB3NR：条目/分组按剩余时间过滤——归零那一秒本地即回落，不等下次 onShow。 */
const promoGroups = computed(() => {
  const groups: Array<{
    type: string;
    title: string;
    endsAt: string;
    items: HomePromotion[];
  }> = [];
  for (const type of ["seckill", "clearance"]) {
    // 先剔除本地时钟已归零的活动（后端窗口判断的兜底）
    const alive = props.promotions.filter(
      (x) => x.type === type && new Date(x.endsAt).getTime() > props.now,
    );
    if (!alive.length) continue;
    groups.push({
      type,
      title: promoTitle(type),
      endsAt: alive.reduce(
        (min, x) => (x.endsAt < min ? x.endsAt : min),
        alive[0].endsAt,
      ),
      items: alive,
    });
  }
  return groups;
});

/** 秒杀版块固定窗口（IKC1A9 → PM 0831 细化 → IKCN5W → 0902 终稿：一行 4 个、
 *  无倒计时、3s 自动换批（换批时整组从下往上滑入，见模板 :key=offset）；
 *  整卡点击跳分类页专区 */
const SECKILL_PAGE_SIZE = 4;
const SECKILL_ROTATE_MS = 3000;
const seckillOffset = ref(0);
const seckillItems = computed(() => {
  const g = promoGroups.value.find((x) => x.type === "seckill");
  return g ? g.items : [];
});
const seckillWindow = computed(() => {
  const items = seckillItems.value;
  if (items.length <= SECKILL_PAGE_SIZE) return items;
  const out: HomePromotion[] = [];
  for (let i = 0; i < SECKILL_PAGE_SIZE; i++)
    out.push(items[(seckillOffset.value + i) % items.length]);
  return out;
});
function nextSeckillBatch() {
  seckillOffset.value += SECKILL_PAGE_SIZE;
}
let seckillTicker: ReturnType<typeof setInterval> | undefined;
function stopSeckillRotation() {
  if (seckillTicker !== undefined) clearInterval(seckillTicker);
  seckillTicker = undefined;
}
function syncSeckillRotation() {
  if (!props.visible || seckillItems.value.length <= SECKILL_PAGE_SIZE) {
    stopSeckillRotation();
    return;
  }
  if (seckillTicker === undefined) {
    seckillTicker = setInterval(nextSeckillBatch, SECKILL_ROTATE_MS);
  }
}
watch(
  () => props.visible && seckillItems.value.length > SECKILL_PAGE_SIZE,
  syncSeckillRotation,
  { immediate: true },
);
onUnmounted(stopSeckillRotation);
</script>

<template>
  <!-- 促销模块卡（IKAHFG/ADR-0006）：秒杀/临期分组，横滑，无活动不占位。
       IKBW0K：倒计时移除（多活动结束时间不一，单一倒计时失真）；整卡改为
       分类页「限时秒杀」入口——点击秒杀商品/版块均跳分类页特殊分类 -->
  <view>
    <view
      v-for="g in promoGroups"
      :key="g.type"
      class="promo card"
      role="button"
      @tap="emit('select', g.type)"
    >
      <view class="promo__head">
        <!-- IKCN5W 终稿：倒计时移除（道哥 0902），头部只留标题 -->
        <text
          class="promo__title"
          :class="{ 'promo__title--hot': g.type === 'seckill' }"
          >{{ g.title }}</text
        >
      </view>
      <!-- IKCN5W：一行 4 个（去商品名，图即锚点）；仅当超过 4 个轮播时换批重建触发动画 -->
      <view
        v-if="g.type === 'seckill'"
        :key="seckillItems.length > SECKILL_PAGE_SIZE ? seckillOffset : 0"
        class="promo__grid"
      >
        <view
          v-for="item in seckillWindow"
          :key="
            (seckillItems.length > SECKILL_PAGE_SIZE ? seckillOffset + '-' : '') +
            item.id
          "
          class="promo__item promo__item--grid"
        >
          <image
            class="promo__image promo__image--grid"
            :src="item.product.image"
            mode="aspectFit"
            :alt="item.product.name"
          />
          <view class="promo__bottom promo__bottom--grid">
            <text class="price"
              ><text class="price__symbol">¥</text
              >{{ fenToYuan(item.product.price) }}</text
            >
            <text class="promo__strike"
              >¥{{ fenToYuan(item.product.originalPrice) }}</text
            >
          </view>
        </view>
      </view>
      <scroll-view
        v-else
        scroll-x
        class="promo__scroll"
        enhanced
        :show-scrollbar="false"
      >
        <view class="promo__row">
          <view v-for="item in g.items" :key="item.id" class="promo__item">
            <image
              class="promo__image"
              :src="item.product.image"
              mode="aspectFit"
              :alt="item.product.name"
            />
            <text class="promo__name">{{ item.product.name }}</text>
            <view class="promo__bottom">
              <text class="price"
                ><text class="price__symbol">¥</text
                >{{ fenToYuan(item.product.price) }}</text
              >
              <text class="promo__strike"
                >¥{{ fenToYuan(item.product.originalPrice) }}</text
              >
            </view>
          </view>
        </view>
      </scroll-view>
    </view>
  </view>
</template>

<style scoped lang="scss">
@import "../../../styles/theme.scss";

/* ---------- 促销模块卡（IKAHFG/ADR-0006）：形态对齐分类横滑条 ---------- */
.promo {
  position: relative;
  margin-top: 22rpx;
  overflow: hidden;
}
.promo::after {
  content: "";
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  width: 48rpx;
  background: linear-gradient(90deg, rgba(255, 255, 255, 0), #fff);
  pointer-events: none;
}
.promo__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 26rpx 28rpx 8rpx;
}
.promo__title {
  font-size: 30rpx;
  font-weight: 900;
}
/* 秒杀标题红色强调（截图促销调，与价格色呼应） */
.promo__title--hot {
  color: #ff4d18;
}
/* 倒计时/「超值购 ›」均已随 IKCN5W 终稿移除（道哥 0902） */
.promo__scroll {
  width: 100%;
  white-space: nowrap;
}
.promo__scroll ::-webkit-scrollbar {
  display: none;
  width: 0;
  height: 0;
}
.promo__row {
  display: inline-flex;
  gap: 20rpx;
  padding: 16rpx 28rpx 24rpx;
}
.promo__item {
  flex-shrink: 0;
  width: 176rpx;
}
/* IKCN5W 0902 定稿：3 列风格（干净图+价无卡底）+ 一行 4 个——图缩小到
   132rpx、margin 20rpx（flex 等分，不用 grid gap：部分微信内核不认） */
.promo__grid {
  display: flex;
  padding: 24rpx 28rpx 28rpx;
}
.promo__item--grid {
  flex: 1;
  width: auto;
  min-width: 0;
  margin-left: 30rpx;
  animation: seckill-rise 0.32s ease both;
  transition: opacity 0.15s ease;
}
.promo__item--grid:first-child {
  margin-left: 0;
}
.promo__item--grid:active {
  opacity: 0.88;
}
@keyframes seckill-rise {
  from {
    transform: translateY(48rpx);
    opacity: 0;
  }
  to {
    transform: translateY(0);
    opacity: 1;
  }
}
@media (prefers-reduced-motion: reduce) {
  .promo__item--grid {
    animation: none;
  }
}
.promo__image--grid {
  display: block;
  width: 100%;
  /* 126rpx：道哥手调 100 偏小（aspectFit 扁框两侧灰边吃图）与不挤的平衡点 */
  height: 126rpx;
  border-radius: 12rpx;
  background: #f7f8f7;
}
.promo__bottom--grid {
  display: block;
  margin-top: 8rpx;
}
.promo__bottom--grid .price {
  display: block;
  font-size: 26rpx;
  font-weight: 900;
}
.promo__bottom--grid .price__symbol {
  font-size: 16rpx;
}
.promo__bottom--grid .promo__strike {
  display: block;
  margin-top: 2rpx;
  font-size: 16rpx;
}
/* 右上角「换一组」icon 已随 IKCN5W 移除（自动轮换 + 上滑过渡承担“换”的感知） */
.promo__image {
  width: 130rpx;
  height: 130rpx;
  border-radius: 20rpx;
  background: $primary-soft;
  display: block;
}
.promo__name {
  display: block;
  font-size: 24rpx;
  font-weight: 700;
  margin-top: 10rpx;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.promo__bottom {
  display: flex;
  align-items: baseline;
  gap: 8rpx;
  margin-top: 4rpx;
}
.promo__bottom .price {
  color: #ff4d18;
}
.promo__strike {
  text-decoration: line-through;
  color: $muted;
  font-size: 20rpx;
}
</style>
