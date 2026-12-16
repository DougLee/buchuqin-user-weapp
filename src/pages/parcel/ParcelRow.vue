<script setup lang="ts">
import { computed } from "vue";
import type { ParcelOrder, ParcelRole } from "../../api/parcel";
import {
  detail,
  money,
  statuses,
  modeLabels,
  sizeLabels,
  timeText,
} from "./ui";

const props = defineProps<{ order: ParcelOrder; role?: ParcelRole }>();

const ctaInfo = computed(() => {
  const acts = props.order.actions || [];
  if (acts.includes("pickup")) return { text: "去取件", tone: "pickup" };
  if (acts.includes("deliver")) return { text: "去送达", tone: "deliver" };
  if (acts.includes("verify")) return { text: "去核验", tone: "deliver" };
  if (acts.includes("pay")) return { text: "去支付", tone: "pay" };
  if (acts.includes("confirm")) return { text: "确认收货", tone: "confirm" };
  return { text: "查看进度", tone: props.role === "buyer" ? "progress-buyer" : "progress" };
});
</script>
<template>
  <view class="p-ticket" :class="role === 'buyer' ? 'row-ticket--buyer' : 'row-ticket--runner'" @tap="detail(order.id)">
    <view class="p-ticket__main">
      <view class="parcel-head">
        <text
          class="parcel-badge"
          :class="{
            'parcel-badge--warn':
              order.status === 'pending_payment' || order.status === 'waiting',
            'parcel-badge--muted':
              order.status === 'completed' || order.status === 'closed',
            'parcel-badge--buyer': role === 'buyer' && !['completed', 'closed', 'pending_payment', 'waiting'].includes(order.status),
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
          <view class="p-stop__dot p-stop__dot--pick" :class="{ 'row-dot--buyer': role === 'buyer' }" />
          <text class="p-stop__name p-stop__name--origin">{{ order.stationName }}</text>
        </view>
        <view class="p-stop">
          <view class="p-stop__dot p-stop__dot--drop" />
          <text class="p-stop__name">{{ order.buildingName }}</text>
        </view>
      </view>
      <view class="p-tags">
        <text v-if="order.urgent || (order.tip || 0) > 0" class="p-tag row-tag--urgent">加急</text>
        <text class="p-tag p-tag--accent">{{ (order.packageCount ?? 1) > 1 ? `共 ${order.packageCount} 件` : sizeLabels[order.size] }}</text>
        <text class="p-tag" :class="{ 'p-tag--room': order.mode === 'room' }">{{ modeLabels[order.mode] }}</text>
      </view>
    </view>
    <view class="p-ticket__cut" />
    <view class="p-ticket__stub">
      <text class="p-ticket__stub-label">{{ role === "runner" ? "订单报酬" : "服务费" }}</text>
      <text class="p-ticket__amount">
        <text class="p-ticket__yen">¥</text>{{ money(role === "runner" ? order.reward : Math.max(0, order.fee - order.discount) + (order.tip || 0)) }}
      </text>
      <view class="p-stub-btn" :class="`row-cta--${ctaInfo.tone}`">
        {{ ctaInfo.text }}
      </view>
    </view>
  </view>
</template>
<style scoped lang="scss">
@import "./parcel.scss";
.row-ticket--runner {
  border-left: 8rpx solid #10a34a;
}
.row-ticket--buyer {
  border-left: 8rpx solid #2563eb;
  border-color: #d6e4fb;
}
.row-dot--buyer {
  background: #2563eb !important;
}
.parcel-badge--buyer {
  background: #e8f0ff;
  color: #1d4ed8;
}
.row-tag--urgent {
  background: #fff0eb;
  color: #d9461e;
  border: 1px solid #f9c8b8;
  font-weight: 800;
}
.row-cta--pickup {
  background: linear-gradient(135deg, #f97316 0%, #ea580c 100%);
  color: #fff;
  border: none;
  font-weight: 800;
  box-shadow: 0 6rpx 14rpx rgba(234, 88, 12, 0.24);
}
.row-cta--deliver {
  background: linear-gradient(135deg, #10a34a 0%, #0b7a36 100%);
  color: #fff;
  border: none;
  font-weight: 800;
}
.row-cta--pay,
.row-cta--confirm {
  background: linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%);
  color: #fff;
  border: none;
  font-weight: 800;
}
.row-cta--progress {
  background: #edf6f0;
  color: #1c5935;
  border: 1px solid #c5e3cf;
}
.row-cta--progress-buyer {
  background: #eef4ff;
  color: #1e40af;
  border: 1px solid #c5d9fb;
}
</style>
