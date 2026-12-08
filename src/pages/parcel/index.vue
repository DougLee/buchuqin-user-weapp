<script setup lang="ts">
import { ref } from "vue";
import { parcelApi, type Entry, type ParcelOrder } from "../../api/parcel";
import { activeOrder, useRefresh, visit } from "./ui";
import ParcelRow from "./ParcelRow.vue";
import ParcelDock from "./ParcelDock.vue";
function serviceMessages() {
  uni.navigateTo({ url: "/pages/messages/index?businessType=parcel" });
}
const entry = ref<Entry>(),
  mine = ref<ParcelOrder[]>([]),
  tasks = ref<ParcelOrder[]>([]);
const clear = () => {
  entry.value = undefined;
  mine.value = [];
  tasks.value = [];
};
const { loading, failed, refresh } = useRefresh(async (current) => {
  const [config, buying, running] = await Promise.all([
    parcelApi.entry(),
    parcelApi.orders("buyer", 1, true),
    parcelApi.orders("runner", 1, true),
  ]);
  if (!current()) return;
  entry.value = config;
  mine.value = buying.list.filter(activeOrder);
  tasks.value = running.list.filter(activeOrder);
}, clear);
</script>
<template>
  <view class="page parcel-page parcel-page--hero parcel-page--dock">
    <view class="p-hero">
      <view class="p-hero__glow" />
      <view class="p-hero__top">
        <view>
          <text class="p-hero__title">我的代拿</text>
          <text class="p-hero__sub">
            {{
              entry?.service.openAt && entry?.service.closeAt
                ? `营业时间 ${entry.service.openAt}–${entry.service.closeAt}`
                : "管理你的发单、取送任务与收益"
            }}
          </text>
        </view>
        <view v-if="entry" class="p-hero__pill" @tap="visit('earnings')">
          <text>收益明细 ›</text>
        </view>
      </view>
      <view v-if="entry" class="mine-kpi-grid">
        <view class="mine-kpi" @tap="visit('orders', 'role=buyer')">
          <text class="mine-kpi__val">{{ mine.length + tasks.length }}</text>
          <text class="mine-kpi__label">进行中任务</text>
        </view>
        <view class="mine-kpi" @tap="visit('orders', 'role=buyer')">
          <text class="mine-kpi__val">{{ mine.length }}</text>
          <text class="mine-kpi__label">我发的单</text>
        </view>
        <view class="mine-kpi" @tap="visit('orders', 'role=runner')">
          <text class="mine-kpi__val">{{ tasks.length }}</text>
          <text class="mine-kpi__label">我接的单</text>
        </view>
      </view>
    </view>

    <view class="parcel-body p-hero-overlap">
      <view v-if="failed" class="parcel-card parcel-empty" @tap="refresh">
        <view class="parcel-empty__badge">!</view>
        <text class="parcel-empty__title">暂时无法加载</text>
        <text class="parcel-sub">点击重新获取服务状态</text>
      </view>
      <view v-else-if="loading" class="parcel-card parcel-empty">
        <text class="parcel-sub">正在查看校区服务…</text>
      </view>
      <template v-else-if="entry">
        <view class="hub-grid">
          <view class="hub-card hub-card--hall" @tap="visit('hall')">
            <text class="hub-card__kicker">顺路赚钱</text>
            <text class="hub-card__title">抢单大厅</text>
            <text class="hub-card__desc">查看可接快递单 ›</text>
          </view>
          <view
            class="hub-card hub-card--create"
            :class="{ 'hub-card--disabled': !entry.open || !entry.enabled }"
            @tap="entry.open && entry.enabled && visit('create')"
          >
            <text class="hub-card__kicker">同学帮取</text>
            <text class="hub-card__title">发单代拿</text>
            <text class="hub-card__desc">
              {{ entry.open && entry.enabled ? "10 秒快速下单 ›" : "当前暂未营业" }}
            </text>
          </view>
        </view>

        <view class="hub-tools">
          <view class="hub-tool" @tap="visit('coupons')">
            <text class="hub-tool__icon">券</text>
            <text class="hub-tool__name">代拿优惠券</text>
          </view>
          <view class="hub-tool" @tap="visit('earnings')">
            <text class="hub-tool__icon">¥</text>
            <text class="hub-tool__name">我的收益</text>
          </view>
          <view class="hub-tool" @tap="serviceMessages">
            <text class="hub-tool__icon">信</text>
            <text class="hub-tool__name">代拿消息</text>
          </view>
        </view>

        <view class="p-sec-bar">
          <text class="p-sec-bar__title">我下的单</text>
          <text class="p-sec-bar__link" @tap="visit('orders', 'role=buyer')">
            全部记录 ›
          </text>
        </view>
        <ParcelRow v-for="o in mine" :key="o.id" :order="o" role="buyer" />
        <view v-if="!mine.length" class="parcel-card hub-empty-slim">
          <text class="parcel-sub">暂无进行中的代拿订单</text>
        </view>

        <view class="p-sec-bar">
          <text class="p-sec-bar__title">我接的单</text>
          <text class="p-sec-bar__link" @tap="visit('orders', 'role=runner')">
            全部记录 ›
          </text>
        </view>
        <ParcelRow v-for="o in tasks" :key="o.id" :order="o" role="runner" />
        <view v-if="!tasks.length" class="parcel-card hub-empty-slim">
          <text class="parcel-sub">暂无进行中的取送任务</text>
        </view>
      </template>
    </view>
    <ParcelDock
      v-if="entry"
      active="mine"
      :can-create="entry.enabled && entry.open"
      :badge="mine.length + tasks.length"
    />
  </view>
</template>
<style scoped lang="scss">
@import "./parcel.scss";

.mine-kpi-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 14rpx;
  margin-top: 22rpx;
}

.mine-kpi {
  background: #ffffff;
  border: 1px solid $p-border;
  border-radius: 22rpx;
  padding: 18rpx 20rpx;
  display: flex;
  flex-direction: column;
  gap: 4rpx;
}

.mine-kpi__val {
  font-size: 36rpx;
  font-weight: 800;
  color: $p-deep;
  line-height: 1.15;
  font-variant-numeric: tabular-nums;
}

.mine-kpi__label {
  font-size: 21rpx;
  color: $p-sub;
}

.hub-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 18rpx;
  margin-bottom: 18rpx;
}

.hub-card {
  padding: 26rpx 24rpx;
  border-radius: 26rpx;
  display: flex;
  flex-direction: column;
  gap: 8rpx;
  box-shadow: 0 10rpx 26rpx rgba(16, 42, 27, 0.08);
}

.hub-card--hall {
  background: linear-gradient(145deg, $p-brand-bright 0%, $p-brand 100%);
  color: #ffffff;
}

.hub-card--create {
  background: #ffffff;
  border: 1px solid #d5e8db;
  color: $p-ink;
}

.hub-card--disabled {
  opacity: 0.56;
}

.hub-card__kicker {
  font-size: 21rpx;
  font-weight: 700;
  opacity: 0.78;
}

.hub-card__title {
  font-size: 34rpx;
  font-weight: 800;
}

.hub-card__desc {
  font-size: 23rpx;
  opacity: 0.85;
  margin-top: 4rpx;
}

.hub-tools {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 14rpx;
  padding: 20rpx 16rpx;
  border-radius: 24rpx;
  background: #ffffff;
  border: 1px solid $p-border;
  box-shadow: 0 6rpx 20rpx rgba(16, 42, 27, 0.04);
}

.hub-tool {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10rpx;
}

.hub-tool__icon {
  width: 68rpx;
  height: 68rpx;
  border-radius: 20rpx;
  background: $p-brand-soft;
  color: $p-brand-ink;
  font-size: 30rpx;
  font-weight: 800;
  display: flex;
  align-items: center;
  justify-content: center;
}

.hub-tool__name {
  font-size: 24rpx;
  font-weight: 700;
  color: $p-ink;
}

.hub-empty-slim {
  padding: 34rpx 24rpx;
  text-align: center;
}
</style>
