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
  <view class="card parcel-card" @tap="detail(order.id)">
    <view class="parcel-head">
      <text class="parcel-title">{{ order.stationName }}</text>
      <text class="parcel-badge">{{ statuses[order.status] }}</text>
    </view>
    <text class="parcel-line">
      {{ order.buildingName }} · {{ modeLabels[order.mode] }} ·
      {{ sizeLabels[order.size] }}
    </text>
    <view class="parcel-head">
      <text class="parcel-sub">
        {{
          !!order.runnerId &&
          role === "runner" &&
          order.pickupBy &&
          order.status === "accepted"
            ? "取件截止 " + timeText(order.pickupBy)
            : timeText(order.createdAt)
        }}
      </text>
      <text v-if="order.formerRunner" class="parcel-sub">
        已转派 · 本单代拿收益 ¥0.00
      </text>
      <text v-else class="price">
        {{ role === "runner" ? "订单报酬" : "服务费" }} ¥{{
          money(role === "runner" ? order.reward + order.tip : order.fee)
        }}
      </text>
    </view>
    <view class="parcel-actions">
      <text class="link-chip">
        {{
          order.actions?.includes("handoff-accept")
            ? "查看接手邀请"
            : order.actions?.includes("pickup")
              ? "去取件"
              : "查看进度"
        }}
      </text>
    </view>
  </view>
</template>
<style scoped lang="scss">
@import "./parcel.scss";
</style>
