<script setup lang="ts">
import { ref } from "vue";
import { parcelApi, type Entry, type ParcelOrder } from "../../api/parcel";
import { activeOrder, useRefresh, visit } from "./ui";
import ParcelRow from "./ParcelRow.vue";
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
  <view class="page parcel-page">
    <view v-if="failed" class="card parcel-empty" @tap="refresh">
      暂时无法加载，点击重试
    </view>
    <view v-else-if="loading" class="parcel-empty">正在查看校区服务…</view>
    <template v-else-if="entry">
      <view class="card parcel-card">
        <view class="parcel-head">
          <text class="parcel-title">快递代拿</text>
          <text class="parcel-badge">
            {{
              entry.enabled ? (entry.open ? "营业中" : "已打烊") : "暂停新单"
            }}
          </text>
        </view>
        <text
          v-if="entry.service.openAt && entry.service.closeAt"
          class="parcel-note"
        >
          营业时间 {{ entry.service.openAt }}–{{ entry.service.closeAt }}
        </text>
        <view class="parcel-actions">
          <button
            class="primary-btn parcel-entry-button"
            :disabled="!entry.open || !entry.enabled"
            @tap="visit('create')"
          >
            下单
          </button>
          <button
            class="parcel-secondary parcel-entry-button"
            @tap="visit('hall')"
          >
            抢单
          </button>
        </view>
      </view>
      <view class="section-title">
        <text class="section-title__main">我下的单</text>
        <text class="link-chip" @tap="visit('orders', 'role=buyer')">
          全部记录
        </text>
      </view>
      <ParcelRow v-for="o in mine" :key="o.id" :order="o" role="buyer" />
      <view v-if="!mine.length" class="card parcel-empty">
        没有进行中的代拿订单
      </view>
      <view class="section-title">
        <text class="section-title__main">我接的单</text>
        <text class="link-chip" @tap="visit('orders', 'role=runner')">
          全部记录
        </text>
      </view>
      <ParcelRow v-for="o in tasks" :key="o.id" :order="o" role="runner" />
      <view v-if="!tasks.length" class="card parcel-empty">
        没有进行中的取送任务
      </view>
      <view class="parcel-actions">
        <button class="parcel-secondary" @tap="visit('coupons')">
          代拿优惠券
        </button>
        <button class="parcel-secondary" @tap="visit('earnings')">
          我的代拿收益
        </button>
        <button class="parcel-secondary" @tap="serviceMessages">
          代拿消息
        </button>
      </view>
    </template>
  </view>
</template>
<style scoped lang="scss">
@import "./parcel.scss";
</style>
