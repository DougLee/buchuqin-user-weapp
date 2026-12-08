<script setup lang="ts">
import type { ParcelOrder, ParcelRole } from "../../api/parcel";
import {
  detail,
  money,
  statuses,
  modeLabels,
  sizeLabels,
  timeText,
} from "./ui";
defineProps<{ order: ParcelOrder; role?: ParcelRole }>();
</script>
<template>
  <view class="p-ticket" @tap="detail(order.id)">
    <view class="p-ticket__main">
      <view class="parcel-head">
        <text
          class="parcel-badge"
          :class="{
            'parcel-badge--warn':
              order.status === 'pending_payment' || order.status === 'waiting',
            'parcel-badge--muted':
              order.status === 'completed' || order.status === 'closed',
          }"
        >
          {{ statuses[order.status] }}
        </text>
        <text class="parcel-sub">
          {{
            !!order.runnerId &&
            role === "runner" &&
            order.pickupBy &&
            order.status === "accepted"
              ? "截止 " + timeText(order.pickupBy)
              : timeText(order.createdAt)
          }}
        </text>
      </view>
      <view class="p-route">
        <view class="p-stop">
          <view class="p-stop__dot p-stop__dot--pick" />
          <text class="p-stop__name p-stop__name--origin">{{ order.stationName }}</text>
        </view>
        <view class="p-stop">
          <view class="p-stop__dot p-stop__dot--drop" />
          <text class="p-stop__name">{{ order.buildingName }}</text>
        </view>
      </view>
      <view class="p-tags">
        <text class="p-tag p-tag--accent">{{ sizeLabels[order.size] }}</text>
        <text
          class="p-tag"
          :class="{ 'p-tag--room': order.mode === 'room' }"
        >
          {{ modeLabels[order.mode] }}
        </text>
        <text v-if="order.tip > 0" class="p-tag p-tag--tip">
          加价 +¥{{ money(order.tip) }}
        </text>
      </view>
      <text v-if="order.formerRunner" class="parcel-sub">
        已转派 · 本单跑腿收益 ¥0.00
      </text>
    </view>
    <view class="p-ticket__cut" />
    <view class="p-ticket__stub">
      <text class="p-ticket__stub-label">
        {{ role === "runner" ? "订单报酬" : "服务费" }}
      </text>
      <text v-if="!order.formerRunner" class="p-ticket__amount">
        <text class="p-ticket__yen">¥</text
        >{{ money(role === "runner" ? order.reward + order.tip : order.fee) }}
      </text>
      <text v-else class="parcel-sub">¥0.00</text>
      <view class="p-stub-btn p-stub-btn--ghost">
        {{
          order.actions?.includes("handoff-accept")
            ? "接手邀请"
            : order.actions?.includes("pickup")
              ? "去取件"
              : "查看进度"
        }}
      </view>
    </view>
  </view>
</template>
<style scoped lang="scss">
@import "./parcel.scss";
</style>
