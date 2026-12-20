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
  const st = props.order.status;
  // 已完成、已关闭订单不显示「查看进度」按钮，点击卡片本身即可进入详情
  if (st === "completed" || st === "closed") return null;
  const acts = props.order.actions || [];
  if (acts.includes("pay-surcharge")) return { text: "补付差价", tone: "pay" };
  if (props.role === "buyer" && props.order.roomDowngradeSuggested) {
    return { text: "切楼下退差", tone: "pickup" };
  }
  if (acts.includes("pickup")) return { text: "去取件", tone: "pickup" };
  if (acts.includes("deliver")) return { text: "去送达", tone: "deliver" };
  if (acts.includes("verify")) return { text: "去核验", tone: "verify" };
  if (acts.includes("pay")) return { text: "去支付", tone: "pay" };
  if (acts.includes("confirm")) return { text: "确认收货", tone: "confirm" };
  if (st === "waiting") return { text: "等待接单", tone: "waiting" };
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
      <text v-if="role === 'buyer' && order.surcharge?.status === 'pending'" class="row-alert">
        需补规格差价 ¥{{ money(order.surcharge.amount) }}，请点击处理
      </text>
      <text v-else-if="role === 'buyer' && order.roomDowngradeSuggested" class="row-alert">
        楼上运力不足，可切换送到楼下并自动退差额
      </text>
      <text v-if="role === 'buyer' && order.runnerInfo?.name" class="row-runner">
        接单人：{{ order.runnerInfo.name }}
      </text>
    </view>
    <view class="p-ticket__cut" />
    <view class="p-ticket__stub row-stub">
      <text class="p-ticket__stub-label">{{ role === "runner" ? "订单报酬" : "服务费" }}</text>
      <text class="p-ticket__amount">
        <text class="p-ticket__yen">¥</text>{{ money(role === "runner" ? order.reward : Math.max(0, order.fee - order.discount) + (order.tip || 0)) }}
      </text>
      <view v-if="ctaInfo" class="row-cta" :class="`row-cta--${ctaInfo.tone}`">
        {{ ctaInfo.text }}
      </view>
      <text v-else class="row-detail-link">订单详情 ›</text>
    </view>
  </view>
</template>
<style scoped lang="scss">
@import "./parcel.scss";
.row-ticket--runner {
  border-left: 8rpx solid #10a34a;
}
.row-ticket--buyer {
  border-left: 8rpx solid #f97316;
  border-color: #fde2c4;
}
.row-dot--buyer {
  background: #f97316 !important;
}
.parcel-badge--buyer {
  background: #ffedd5;
  color: #c2410c;
}
.row-alert {
  display: block;
  margin-top: 10rpx;
  padding: 6rpx 12rpx;
  border-radius: 10rpx;
  background: #fff7ed;
  border: 1px solid #fdba74;
  font-size: 22rpx;
  font-weight: 700;
  color: #c2410c;
}
.row-tag--urgent {
  background: #fff0eb;
  color: #d9461e;
  border: 1px solid #f9c8b8;
  font-weight: 800;
}
.row-runner {
  display: block;
  margin-top: 10rpx;
  font-size: 23rpx;
  font-weight: 600;
  color: #355070;
}
.row-stub {
  min-width: 196rpx;
}
.row-cta {
  margin-top: 14rpx;
  min-width: 156rpx;
  height: 60rpx;
  padding: 0 26rpx;
  border-radius: 999rpx;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 24rpx;
  font-weight: 800;
  letter-spacing: 1rpx;
  box-sizing: border-box;
  white-space: nowrap;
}
.row-cta--pickup {
  background: linear-gradient(135deg, #f97316 0%, #ea580c 100%);
  color: #fff;
  box-shadow: 0 6rpx 16rpx rgba(234, 88, 12, 0.26);
}
.row-cta--deliver {
  background: linear-gradient(135deg, #10a34a 0%, #0b7a36 100%);
  color: #fff;
  box-shadow: 0 6rpx 16rpx rgba(16, 163, 74, 0.24);
}
.row-cta--verify {
  background: linear-gradient(135deg, #0d9488 0%, #0f766e 100%);
  color: #fff;
  box-shadow: 0 6rpx 16rpx rgba(13, 148, 136, 0.24);
}
.row-cta--pay {
  background: linear-gradient(135deg, #ef4444 0%, #dc2626 100%);
  color: #fff;
  box-shadow: 0 6rpx 16rpx rgba(220, 38, 38, 0.24);
}
.row-cta--confirm {
  background: linear-gradient(135deg, #fb923c 0%, #ea580c 100%);
  color: #fff;
  box-shadow: 0 6rpx 16rpx rgba(234, 88, 12, 0.24);
}
.row-cta--waiting {
  background: #fff7ed;
  color: #c2410c;
  border: 1px solid #fed7aa;
}
.row-cta--progress {
  background: #edf6f0;
  color: #1c5935;
  border: 1px solid #c5e3cf;
}
.row-cta--progress-buyer {
  background: #fff7ed;
  color: #c2410c;
  border: 1px solid #fed7aa;
}
.row-detail-link {
  margin-top: 16rpx;
  font-size: 23rpx;
  font-weight: 700;
  color: #64748b;
  letter-spacing: 0.5rpx;
}
</style>
