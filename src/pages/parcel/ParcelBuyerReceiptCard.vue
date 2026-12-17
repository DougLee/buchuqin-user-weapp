<script setup lang="ts">
import type { OrderAction, ParcelOrder } from "../../api/parcel";

defineProps<{
  order: ParcelOrder;
  isBuyer: boolean;
  canConfirm: boolean;
  busy: boolean;
  showGzhGuide: boolean;
  isPickupOverdue: boolean;
  buyerInterventionMins: number;
}>();

const emit = defineEmits<{
  copyReceiptCode: [];
  confirmAction: [action: OrderAction, title: string, text: string];
  openGzh: [];
  call: [phone: string];
}>();
</script>

<template>
  <!-- 下单人专属：独立高亮 6 位收货码凭证卡（与取件码彻底分开，避免混淆） -->
  <view
    v-if="
      isBuyer &&
      order.receiptCode &&
      !['pending_payment', 'closed', 'completed'].includes(order.status)
    "
    class="parcel-card receipt-ticket"
  >
    <view class="receipt-ticket__head">
      <text class="receipt-ticket__tag">{{
        canConfirm ? "包裹已送达 · 请核对收货" : "收货凭证 · 切勿提前泄露"
      }}</text>
      <text class="receipt-ticket__copy" @tap="emit('copyReceiptCode')"
        >复制</text
      >
    </view>
    <text class="receipt-ticket__title">6 位收货码</text>
    <text class="receipt-ticket__code">{{ order.receiptCode }}</text>
    <text class="receipt-ticket__tip"
      >实际拿到包裹后，再将此 6 位码提供给跑腿员核销（与取件码无关）</text
    >
    <button
      v-if="canConfirm"
      class="primary-btn receipt-ticket__confirm"
      :disabled="busy"
      @tap="
        emit(
          'confirmAction',
          'confirm',
          '确认已收到包裹？',
          '请核对已经实际收到本单包裹。',
        )
      "
    >
      确认已收到包裹
    </button>
  </view>

  <slot name="after-receipt" />

  <view v-if="showGzhGuide" class="gzh-banner" @tap="emit('openGzh')">
    <view class="gzh-banner__copy">
      <text class="gzh-banner__title">关注服务号，实时接收订单进度</text>
      <text class="gzh-banner__sub"
        >接单、取件、送达、退款等节点第一时间微信通知</text
      >
    </view>
    <text class="gzh-banner__cta">去关注 ›</text>
  </view>

  <view v-if="isPickupOverdue" class="parcel-card overdue-card">
    <text class="overdue-card__title"
      >接单人超过 {{ buyerInterventionMins }} 分钟仍未取件</text
    >
    <text class="overdue-card__desc"
      >你可以将本单强制退回抢单大厅重新匹配跑腿员，或直接取消订单并原路退款。</text
    >
    <view class="parcel-actions" style="margin-top: 16rpx">
      <button
        class="primary-btn"
        :disabled="busy"
        @tap="
          emit(
            'confirmAction',
            'requeue',
            '强制退回抢单大厅？',
            '退回后原接单人将不再履约，本单会重新开放给其他跑腿员抢单，无需重新付款。',
          )
        "
      >
        强制退回大厅
      </button>
      <button
        class="parcel-danger"
        :disabled="busy"
        @tap="
          emit(
            'confirmAction',
            'cancel',
            '取消这笔订单？',
            '因接单人超时未取件，取消后已付金额将立即原路退回，有效跑腿券自动退回。',
          )
        "
      >
        取消并退款
      </button>
    </view>
  </view>

  <view v-if="isBuyer && order.runnerInfo" class="parcel-card runner-card">
    <view class="runner-card__body">
      <view class="runner-card__avatar"
        ><text>{{ order.runnerInfo.name.slice(0, 1) }}</text></view
      >
      <view class="runner-card__info">
        <text class="runner-card__label">接单跑腿员</text>
        <text class="runner-card__name">{{ order.runnerInfo.name }}</text>
        <text class="runner-card__sub">
          {{
            order.runnerInfo.phone
              ? "履约中可随时电话沟通取送进度"
              : "订单已完结，跑腿员联系方式已自动保护隐藏"
          }}
        </text>
      </view>
      <button
        v-if="order.runnerInfo.phone"
        class="parcel-secondary runner-card__call"
        @tap="emit('call', order.runnerInfo.phone)"
      >
        联系跑腿员
      </button>
    </view>
  </view>
</template>

<style scoped lang="scss">
@import "./parcel-tokens.scss";

.parcel-card { background: #fff; border: 1px solid $p-border; border-radius: 26rpx; padding: 28rpx; margin-bottom: 22rpx; box-shadow: 0 8rpx 26rpx rgba(16, 42, 27, 0.045); }
.parcel-actions { display: flex; flex-wrap: wrap; gap: 14rpx; margin-top: 20rpx; }
.parcel-actions .primary-btn, .parcel-actions .parcel-secondary { margin: 0; flex: 1; min-width: 180rpx; }
.primary-btn, .parcel-secondary, .parcel-danger { margin: 0; border-radius: 999rpx; font-size: 27rpx; font-weight: 700; min-height: 78rpx; padding: 0 28rpx; display: inline-flex; align-items: center; justify-content: center; border: none; }
.primary-btn::after, .parcel-secondary::after, .parcel-danger::after { border: none; }
.primary-btn { background: linear-gradient(135deg, $p-brand-bright 0%, $p-brand 100%); color: #fff; box-shadow: 0 8rpx 20rpx rgba(22, 158, 75, 0.22); }
.primary-btn[disabled] { opacity: 0.55; box-shadow: none; }
.parcel-secondary { background: $p-brand-soft; color: $p-brand-ink; border: 1px solid #c3e4cf; }
.parcel-danger { background: #fff0ec; color: #c43214; border: 1px solid #f7cec4; }
.receipt-ticket { border: 2rpx solid #f3b562; background: linear-gradient(135deg, #fffaf0 0%, #fff4df 100%); box-shadow: 0 10rpx 28rpx rgba(217, 119, 6, 0.14); }
.receipt-ticket__head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10rpx; }
.receipt-ticket__tag { font-size: 21rpx; font-weight: 800; color: #b45309; background: #fde9c4; padding: 5rpx 14rpx; border-radius: 999rpx; }
.receipt-ticket__copy { font-size: 23rpx; font-weight: 700; color: #b45309; padding: 6rpx 16rpx; border-radius: 999rpx; background: #fff; border: 1px solid #f3c987; }
.receipt-ticket__title { display: block; font-size: 24rpx; font-weight: 700; color: #92400e; margin-top: 6rpx; }
.receipt-ticket__code { display: block; margin: 8rpx 0 10rpx; font-size: 62rpx; font-weight: 900; color: #c2410c; letter-spacing: 14rpx; font-variant-numeric: tabular-nums; line-height: 1.15; }
.receipt-ticket__tip { display: block; font-size: 22rpx; color: #9a5b13; line-height: 1.45; }
.receipt-ticket__confirm { width: 100%; min-height: 88rpx; font-size: 30rpx; font-weight: 800; margin: 18rpx 0 0; }
.gzh-banner { display: flex; align-items: center; justify-content: space-between; gap: 16rpx; margin-bottom: 22rpx; padding: 20rpx 24rpx; border-radius: 22rpx; background: linear-gradient(135deg, #e7f8ee 0%, #f5fcf7 100%); border: 1px solid #bce4c9; }
.gzh-banner__copy { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4rpx; }
.gzh-banner__title { font-size: 26rpx; font-weight: 800; color: $p-deep; }
.gzh-banner__sub { font-size: 22rpx; color: $p-sub; line-height: 1.4; }
.gzh-banner__cta { flex: none; font-size: 24rpx; font-weight: 700; color: #fff; background: $p-brand; padding: 10rpx 20rpx; border-radius: 999rpx; white-space: nowrap; }
.overdue-card { background: #fff9f2; border: 2rpx solid #f6d3a5; }
.overdue-card__title { display: block; font-size: 30rpx; font-weight: 800; color: #9a4f0a; }
.overdue-card__desc { display: block; margin-top: 8rpx; font-size: 24rpx; color: #7c4a15; line-height: 1.5; }
.runner-card { padding: 24rpx 26rpx; background: linear-gradient(135deg, #f5fcf7 0%, #ffffff 65%); border-color: #c8e7d3; }
.runner-card__body { display: flex; align-items: center; gap: 18rpx; }
.runner-card__avatar { width: 80rpx; height: 80rpx; border-radius: 50%; flex: none; background: linear-gradient(135deg, $p-brand-bright, $p-brand); color: #fff; font-size: 34rpx; font-weight: 800; display: flex; align-items: center; justify-content: center; }
.runner-card__info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4rpx; }
.runner-card__label { font-size: 21rpx; font-weight: 700; color: $p-brand; }
.runner-card__name { font-size: 30rpx; font-weight: 800; color: $p-deep; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.runner-card__sub { font-size: 22rpx; color: $p-sub; line-height: 1.4; }
.runner-card__call { flex: none; min-height: 68rpx; padding: 0 24rpx; font-size: 25rpx; }
</style>
