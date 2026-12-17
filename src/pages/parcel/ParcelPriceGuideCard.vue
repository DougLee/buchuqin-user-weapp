<script setup lang="ts">
import { computed } from "vue";
import type { Entry, ParcelSize } from "../../api/parcel";

const props = defineProps<{
  prices?: Entry["service"]["prices"];
}>();

const emit = defineEmits<{
  service: [];
}>();

function yuanClean(fen: number) {
  const s = (fen / 100).toFixed(2);
  return s.replace(/\.00$/, "").replace(/(\.\d)0$/, "$1");
}

function priceRangeText(size: ParcelSize) {
  const row = props.prices?.[size];
  const vals = [row?.downstairs, row?.room].filter(
    (v): v is number => typeof v === "number" && v >= 0,
  );
  if (!vals.length) return "详见报价";
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  return lo === hi
    ? `基础代取 ${yuanClean(lo)} 元/件`
    : `基础代取 ${yuanClean(lo)}–${yuanClean(hi)} 元/件`;
}

const guideRows = computed(() => [
  {
    key: "small",
    name: "小件",
    desc: "文件、小盒子、小袋子、春秋衣物",
    price: priceRangeText("small"),
    tone: "blue",
  },
  {
    key: "medium",
    name: "中件",
    desc: "鞋盒、牛奶、冬款衣物、大娃娃",
    price: priceRangeText("medium"),
    tone: "amber",
  },
  {
    key: "large",
    name: "大件",
    desc: "大件行李、电竞椅、床垫、大箱子",
    price: priceRangeText("large"),
    tone: "green",
  },
]);
</script>

<template>
  <!-- 模块 8：校园快递代取价目表 -->
  <view class="parcel-card guide-card">
    <view class="guide-card__head">
      <text class="guide-card__title">校园快递代取价目表</text>
      <text class="guide-card__sub">不用跑太远，宿舍楼下帮你取</text>
    </view>
    <view class="guide-list">
      <view v-for="g in guideRows" :key="g.key" class="guide-row">
        <view class="guide-row__icon" :class="`guide-row__icon--${g.tone}`">
          <view class="guide-bag" />
        </view>
        <view class="guide-row__info">
          <text class="guide-row__name">{{ g.name }}</text>
          <text class="guide-row__desc">{{ g.desc }}</text>
        </view>
        <text class="guide-row__price">{{ g.price }}</text>
      </view>
      <view class="guide-row guide-row--service" @tap="emit('service')">
        <view class="guide-row__icon guide-row__icon--slate">
          <view class="guide-bag" />
        </view>
        <view class="guide-row__info">
          <text class="guide-row__name">超重超大件</text>
          <text class="guide-row__desc">哑铃、小型冰箱、小型洗衣机</text>
        </view>
        <text class="guide-row__price guide-row__price--link">详询客服 ›</text>
      </view>
    </view>
    <text class="guide-card__note"
      >重量和最长边按较高档计费；超 5 公斤、到付、需本人验身份及冷链件暂不承接。</text
    >
  </view>
</template>

<style scoped lang="scss">
@import "./parcel-tokens.scss";

.parcel-card { background: #fff; border: 1px solid $p-border; border-radius: 26rpx; padding: 28rpx; margin-bottom: 22rpx; box-shadow: 0 8rpx 26rpx rgba(16, 42, 27, 0.045); }
.guide-card { padding: 28rpx 24rpx 24rpx; }
.guide-card__head { text-align: center; margin-bottom: 22rpx; }
.guide-card__title { display: block; font-size: 32rpx; font-weight: 800; color: #0c6b3d; }
.guide-card__sub { display: block; margin-top: 6rpx; font-size: 23rpx; color: $p-sub; }
.guide-list { display: flex; flex-direction: column; gap: 14rpx; }
.guide-row { display: flex; align-items: center; gap: 18rpx; padding: 20rpx 22rpx; border-radius: 22rpx; background: linear-gradient(90deg, #dffdf1 0%, #effef8 100%); }
.guide-row__icon { width: 72rpx; height: 72rpx; border-radius: 18rpx; background: #fff; display: flex; align-items: center; justify-content: center; flex: none; box-shadow: 0 4rpx 12rpx rgba(12, 107, 61, 0.08); }
.guide-bag { width: 32rpx; height: 32rpx; border-radius: 8rpx; border: 4rpx solid currentColor; position: relative; box-sizing: border-box; }
.guide-bag::before { content: ""; position: absolute; top: -10rpx; left: 50%; transform: translateX(-50%); width: 16rpx; height: 10rpx; border: 4rpx solid currentColor; border-bottom: none; border-radius: 8rpx 8rpx 0 0; box-sizing: border-box; }
.guide-row__icon--blue { color: #2563eb; }
.guide-row__icon--amber { color: #d97706; }
.guide-row__icon--green { color: #0f766e; }
.guide-row__icon--slate { color: #64748b; }
.guide-row__info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4rpx; }
.guide-row__name { font-size: 28rpx; font-weight: 800; color: $p-deep; }
.guide-row__desc { font-size: 22rpx; color: $p-sub; line-height: 1.4; }
.guide-row__price { flex: none; font-size: 25rpx; font-weight: 800; color: #0c6b3d; white-space: nowrap; }
.guide-row__price--link { color: $p-brand; }
.guide-card__note { display: block; margin-top: 16rpx; font-size: 21rpx; color: $p-sub; line-height: 1.5; text-align: center; }
</style>
