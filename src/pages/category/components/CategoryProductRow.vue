<script setup lang="ts">
import { fenToYuan } from "../../../utils/money";
import type { Product } from "../../../types";

defineProps<{
  product: Product;
  quantity: number;
  closedNow: boolean;
  seckillLocked: boolean;
  isSeckillSeg: boolean;
}>();

const emit = defineEmits<{
  open: [id: string];
  setQty: [product: Product, qty: number, seckill: boolean];
  seckillOnly: [];
}>();
</script>

<template>
  <view class="item card" @tap="emit('open', product.id)">
    <image
      class="item__image"
      :src="product.image"
      mode="aspectFit"
      lazy-load
      :alt="product.name"
    />
    <view class="item__main">
      <text class="item__name">{{ product.name }}</text>
      <text class="item__sub">{{ product.subtitle }}</text>
      <view class="item__bottom">
        <view class="item__pricegrp">
          <text class="price"
            ><text class="price__symbol">¥</text
            >{{ fenToYuan(product.price) }}</text
          >
          <!-- IKBW0K：秒杀商品带划线原价（活动期 originalPrice=原价） -->
          <text v-if="product.originalPrice" class="item__strike"
            >¥{{ fenToYuan(product.originalPrice) }}</text
          >
        </view>
        <!-- 计数器（IK9AWL）：数量>0 时展开 − n ＋，数字不再是隐形加号；
             IKG8FF 秒杀限购：达到 limit 上限后 ＋ 禁用 -->
        <view v-if="quantity" class="counter" @tap.stop>
          <button
            class="counter__btn counter__btn--minus"
            aria-label="减少一件"
            @tap.stop="emit('setQty', product, quantity - 1, isSeckillSeg)"
          >
            −
          </button>
          <text class="counter__num">{{ quantity }}</text>
          <button
            class="counter__btn"
            :class="{
              'counter__btn--cap':
                product.seckillLimit && quantity >= product.seckillLimit.limit,
              'add--closed': closedNow,
            }"
            :disabled="
              closedNow ||
              (!!product.seckillLimit && quantity >= product.seckillLimit.limit)
            "
            aria-label="增加一件"
            @tap.stop="emit('setQty', product, quantity + 1, isSeckillSeg)"
          >
            ＋
          </button>
        </view>
        <!-- IKG1C：闭店时 ＋ 置灰禁买，优先于已抢购 -->
        <button
          v-else-if="closedNow"
          class="add add--closed"
          disabled
          aria-label="已打烊"
        >
          ＋
        </button>
        <!-- IKG8FF：已抢购的秒杀商品置灰文案，不再给加购热区 -->
        <button
          v-else-if="product.seckillLimit?.purchased"
          class="add add--bought"
          disabled
          aria-label="已抢购"
        >
          已抢
        </button>
        <!-- IKGNMV：一单一秒杀——置灰改为可点 toast（2026-09-19 道哥） -->
        <button
          v-else-if="seckillLocked"
          class="add add--bought"
          aria-label="一单限一个"
          @tap.stop="emit('seckillOnly')"
        >
          限一
        </button>
        <button
          v-else
          class="add"
          aria-label="加入购物车"
          @tap.stop="emit('setQty', product, quantity + 1, isSeckillSeg)"
        >
          ＋
        </button>
      </view>
    </view>
  </view>
</template>

<style scoped lang="scss">
@import "../../../styles/theme.scss";

.item {
  display: flex;
  padding: 18rpx;
  margin-bottom: 18rpx;
  border-radius: 24rpx;
}
.item__image {
  width: 150rpx;
  height: 150rpx;
  border-radius: 20rpx;
  background: $primary-soft;
  flex-shrink: 0;
}
.item__main {
  flex: 1;
  margin-left: 18rpx;
  min-width: 0;
}
.item__name {
  display: block;
  font-size: 26rpx;
  font-weight: 800;
  line-height: 1.4;
}
.item__sub {
  display: block;
  color: $muted;
  font-size: 22rpx;
  margin-top: 4rpx;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.item__bottom {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 16rpx;
}
/* IKBW0K：促销价 + 划线原价左组（原价来自活动期 originalPrice） */
.item__pricegrp {
  display: flex;
  align-items: baseline;
  min-width: 0;
}
.item__strike {
  margin-left: 10rpx;
  font-size: 20rpx;
  color: $muted;
  text-decoration: line-through;
}
/* 触控热区（IK9AWL）：64rpx 视觉 + 透明外圈 ::after ≈ 88rpx 命中 */
.add,
.counter__btn {
  margin: 0;
  width: 64rpx;
  height: 64rpx;
  line-height: 60rpx;
  padding: 0;
  border-radius: 50%;
  background: $primary;
  color: #fff;
  font-weight: 900;
  font-size: 34rpx;
  box-shadow: none;
  position: relative;
}
.add::after,
.counter__btn::after {
  content: "";
  position: absolute;
  left: -12rpx;
  top: -12rpx;
  right: -12rpx;
  bottom: -12rpx;
}
.counter {
  display: flex;
  align-items: center;
  gap: 6rpx;
}
.counter__btn--minus {
  background: $primary-soft;
  color: $primary-dark;
}
/* IKG8FF：秒杀限购达到上限的 ＋ 与已抢购按钮——灰化禁用态；
   IKG1C：闭店态加购按钮同款灰化（.add--closed） */
.counter__btn--cap,
.add--bought,
.add--closed {
  background: #e5e7e5;
  color: $muted;
}
.add--bought {
  font-size: 20rpx;
  font-weight: 700;
}
.counter__num {
  min-width: 40rpx;
  text-align: center;
  font-size: 28rpx;
  font-weight: 900;
}
</style>
