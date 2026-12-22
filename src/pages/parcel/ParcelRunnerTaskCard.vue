<script setup lang="ts">
import type { ParcelOrder, PickupPhotoItem } from "../../api/parcel";
import ParcelCamera from "./ParcelCamera.vue";
import { maskPersonName, money, sizeLabels, timeText } from "./ui";

defineProps<{
  order: ParcelOrder;
  orderId: string;
  hasMultiPackages: boolean;
  showDifferentPickup: boolean;
  dropAddress: string;
  topScreenshotProofButtons: Array<{ id: string; label: string }>;
  activePhotoId: string;
  shownPhoto: string;
  canPickup: boolean;
  canDeliver: boolean;
  canRequestSurcharge?: boolean;
  canCancelSurcharge?: boolean;
  busy: boolean;
  current: boolean;
  verifyCode: string;
}>();

const emit = defineEmits<{
  call: [phone: string];
  showPhoto: [photoId: string];
  previewLocal: [path: string];
  pickupShot: [photo: string];
  pickupPhotos: [photos: PickupPhotoItem[]];
  deliverShot: [photo: string];
  viewScreenshot: [photoId: string];
  exception: [];
  openSurcharge: [];
  cancelSurcharge: [];
  "update:verifyCode": [value: string];
  verify: [];
}>();

function onVerifyInput(e: unknown) {
  const detail = (e as { detail?: { value?: string }; target?: { value?: string } })?.detail;
  const raw = detail?.value ?? (e as { target?: { value?: string } })?.target?.value ?? "";
  emit("update:verifyCode", String(raw).trim());
}
</script>

<template>
  <view class="parcel-card step-task-card">
    <template v-if="order.status === 'accepted'">
      <view class="step-task__head">
        <text class="step-task__kicker">第 1 步 · 待取件</text>
        <text v-if="order.pickupBy" class="step-task__deadline"
          >截止 {{ timeText(order.pickupBy) }}</text
        >
      </view>
      <text class="step-task__title">前往取件并拍照</text>
      <view class="step-task__box">
        <text class="step-task__sub">取件地点</text>
        <text class="step-task__place">{{ order.stationName }}</text>
        <text v-if="hasMultiPackages" class="step-task__meta"
          >共 {{ order.packages?.length }} 件包裹，请按下方逐件核对取件码并拍照</text
        >
        <view class="step-task__contact">
          <view class="step-task__contact-info">
            <text class="step-task__contact-name">收货人：{{ maskPersonName(order.contactName) }}</text>
            <text v-if="order.contactPhone" class="step-task__contact-phone">{{ order.contactPhone }}</text>
          </view>
          <button
            v-if="order.contactPhone"
            class="step-task__call"
            @tap="emit('call', order.contactPhone)"
          >
            拨打电话
          </button>
        </view>
        <view v-if="showDifferentPickup" class="step-task__contact">
          <view class="step-task__contact-info">
            <text class="step-task__contact-name">取件预留：{{ maskPersonName(order.pickupName || order.contactName) }}</text>
            <text v-if="order.pickupPhone" class="step-task__contact-phone">{{ order.pickupPhone }}</text>
          </view>
          <button
            v-if="order.pickupPhone"
            class="step-task__call"
            @tap="emit('call', order.pickupPhone)"
          >
            拨打电话
          </button>
        </view>
        <view v-if="order.remark" class="step-task__remark">
          <text class="step-task__remark-tag">备注</text>
          <text class="step-task__remark-text">{{ order.remark }}</text>
        </view>
        <view v-if="topScreenshotProofButtons.length" class="step-task__shots">
          <button
            v-for="sBtn in topScreenshotProofButtons"
            :key="sBtn.id"
            class="step-task__mini-btn"
            :class="{ 'proof-btn--active': activePhotoId === sBtn.id }"
            @tap="emit('showPhoto', sBtn.id)"
          >
            查看{{ sBtn.label }}
          </button>
        </view>
        <view
          v-if="
            shownPhoto &&
            topScreenshotProofButtons.some((b) => b.id === activePhotoId)
          "
          class="proof-box"
          @tap="emit('previewLocal', shownPhoto)"
        >
          <image class="proof" mode="aspectFit" :src="shownPhoto" />
          <text class="proof-hint">点击全屏查看（支持双指缩放）</text>
        </view>
      </view>
      <!-- 规格不符加价申请状态 / 入口 -->
      <view v-if="order.surcharge?.status === 'pending'" class="surcharge-wait-box">
        <text class="surcharge-wait__title">
          已发起规格加价 ¥{{ money(order.surcharge.amount) }}，等待消费者同意并支付
        </text>
        <text class="surcharge-wait__sub">
          {{
            order.surcharge.oldSize === order.surcharge.newSize
              ? `原${sizeLabels[order.surcharge.oldSize]}（超重/超大加价）`
              : `原${sizeLabels[order.surcharge.oldSize]} → 申请调整为${sizeLabels[order.surcharge.newSize]}`
          }}{{ order.surcharge.reason ? `（${order.surcharge.reason}）` : "" }}{{ order.surcharge.photos?.length ? ` · 已附 ${order.surcharge.photos.length} 张现场证明` : "" }}；消费者支付差额后即可拍照取件进入配送。
        </text>
        <button
          v-if="canCancelSurcharge"
          class="surcharge-wait__cancel"
          :disabled="busy"
          @tap="emit('cancelSurcharge')"
        >
          撤回加价申请
        </button>
      </view>
      <template v-else>
        <view v-if="order.surcharge?.status === 'rejected'" class="surcharge-reject-tip">
          <text>消费者已拒绝上次加价申请，可选择按原规格继续取件、退回大厅或反馈问题。</text>
        </view>
        <view v-else-if="order.surcharge?.status === 'paid'" class="surcharge-paid-card">
          <view class="surcharge-paid-card__head">
            <view class="surcharge-paid-card__icon"><text>✓</text></view>
            <view class="surcharge-paid-card__copy">
              <text class="surcharge-paid-card__title">
                消费者已补付差价 ¥{{ money(order.surcharge.amount) }}
              </text>
              <text class="surcharge-paid-card__sub">
                差额已到账，请立即拍照取件进入配送
              </text>
            </view>
          </view>
        </view>
        <view v-if="canRequestSurcharge && order.surcharge?.status !== 'paid'" class="surcharge-entry">
          <view class="surcharge-entry__copy">
            <text class="surcharge-entry__title">现场货物尺寸规格不符？</text>
            <text class="surcharge-entry__sub">可发起加价申请，消费者同意并支付差额后再进入配送</text>
          </view>
          <button class="surcharge-entry__btn" :disabled="busy" @tap="emit('openSurcharge')">
            发起加价
          </button>
        </view>
      </template>

      <ParcelCamera
        v-if="canPickup && order.surcharge?.status !== 'pending'"
        embedded
        :order-id="orderId"
        stage="pickup"
        :mode="order.mode"
        :packages="order.packages"
        :disabled="busy || !current"
        @ready="emit('pickupShot', $event)"
        @ready-multi="emit('pickupPhotos', $event)"
        @view-screenshot="emit('viewScreenshot', $event)"
        @exception="emit('exception')"
      />
    </template>

    <template v-else-if="order.status === 'delivering'">
      <view class="step-task__head">
        <text class="step-task__kicker">第 2 步 · 配送中</text>
        <text class="step-task__done-tag">✓ 已拍照取件</text>
      </view>
      <text class="step-task__title">送达地点并拍照交付</text>
      <view class="step-task__box">
        <text class="step-task__sub">{{
          order.mode === "downstairs" ? "送到楼下" : "送到寝室"
        }}</text>
        <text class="step-task__place">{{ dropAddress }}</text>
        <view class="step-task__contact">
          <view class="step-task__contact-info">
            <text class="step-task__contact-name">收货人：{{ maskPersonName(order.contactName) }}</text>
            <text v-if="order.contactPhone" class="step-task__contact-phone">{{ order.contactPhone }}</text>
          </view>
          <button
            v-if="order.contactPhone"
            class="step-task__call"
            @tap="emit('call', order.contactPhone)"
          >
            拨打电话
          </button>
        </view>
        <view v-if="order.remark" class="step-task__remark">
          <text class="step-task__remark-tag">备注</text>
          <text class="step-task__remark-text">{{ order.remark }}</text>
        </view>
      </view>
      <ParcelCamera
        v-if="canDeliver"
        embedded
        :order-id="orderId"
        stage="delivery"
        :mode="order.mode"
        :packages="order.packages"
        :disabled="busy || !current"
        @ready="emit('deliverShot', $event)"
        @exception="emit('exception')"
      />
    </template>

    <template v-else-if="order.status === 'delivered'">
      <view class="step-task__head">
        <text class="step-task__kicker">第 3 步 · 待核验</text>
        <text class="step-task__done-tag">✓ 已拍照送达</text>
      </view>
      <text class="step-task__title">输入 6 位收货码，完成订单</text>
      <text class="step-task__desc"
        >请向收货人索要本单 6 位收货码；核验通过后立即结算报酬 ¥{{
          money(order.reward)
        }}。</text
      >
      <view class="step-verify-box">
        <input
          :value="verifyCode"
          class="step-verify-input"
          type="number"
          maxlength="6"
          placeholder="输入 6 位收货码"
          @input="onVerifyInput"
        />
        <button
          class="primary-btn step-verify-btn"
          :disabled="busy || !verifyCode.trim()"
          @tap="emit('verify')"
        >
          核验收货码并完成
        </button>
      </view>
      <view class="step-task__box" style="margin-top: 18rpx">
        <view
          class="step-task__contact"
          style="margin-top: 0; padding-top: 0; border-top: none"
        >
          <view class="step-task__contact-info">
            <text class="step-task__contact-name">收货人：{{ maskPersonName(order.contactName) }}</text>
            <text v-if="order.contactPhone" class="step-task__contact-phone">{{ order.contactPhone }}</text>
          </view>
          <button
            v-if="order.contactPhone"
            class="step-task__call"
            @tap="emit('call', order.contactPhone)"
          >
            拨打电话
          </button>
        </view>
        <text class="step-task__foot-tip" style="display: block; margin-top: 10rpx"
          >若收货人未当面确认，送达满 24 小时后系统也将自动完成。</text
        >
      </view>
    </template>
  </view>
</template>

<style scoped lang="scss">
@import "./parcel-tokens.scss";

.parcel-card { background: #fff; border: 1px solid $p-border; border-radius: 26rpx; padding: 28rpx; margin-bottom: 22rpx; box-shadow: 0 8rpx 26rpx rgba(16, 42, 27, 0.045); }
.primary-btn { margin: 0; border-radius: 999rpx; font-size: 27rpx; font-weight: 700; min-height: 78rpx; padding: 0 28rpx; display: inline-flex; align-items: center; justify-content: center; border: none; background: linear-gradient(135deg, $p-brand-bright 0%, $p-brand 100%); color: #fff; box-shadow: 0 8rpx 20rpx rgba(22, 158, 75, 0.22); }
.primary-btn::after { border: none; }
.primary-btn[disabled] { opacity: 0.55; box-shadow: none; }
.proof-btn--active { background: #dff4e6 !important; color: $p-deep !important; border-color: $p-brand !important; }
.proof-box { margin-top: 16rpx; }
.proof { width: 100%; height: 380rpx; border-radius: 18rpx; background: #f4f7f5; display: block; }
.proof-hint { display: block; margin-top: 8rpx; text-align: center; font-size: 22rpx; color: $p-sub; }
.step-task-card { border: 2rpx solid #b7e3c6; background: linear-gradient(180deg, #f8fdf9 0%, #ffffff 32%); box-shadow: 0 12rpx 32rpx rgba(22, 158, 75, 0.1); }
.step-task__head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10rpx; }
.step-task__kicker { font-size: 21rpx; font-weight: 800; color: $p-brand; background: #e5f7ec; padding: 4rpx 14rpx; border-radius: 999rpx; letter-spacing: 1rpx; }
.step-task__deadline { font-size: 22rpx; font-weight: 700; color: #b45309; }
.step-task__done-tag { font-size: 22rpx; font-weight: 700; color: $p-brand; }
.step-task__title { display: block; font-size: 34rpx; font-weight: 800; color: $p-deep; line-height: 1.3; }
.step-task__desc { display: block; margin-top: 10rpx; font-size: 24rpx; color: $p-sub; line-height: 1.5; }
.step-task__box { margin-top: 18rpx; padding: 20rpx 22rpx; border-radius: 20rpx; background: #fff; border: 1px solid $p-border; }
.step-task__sub { display: block; font-size: 21rpx; font-weight: 700; color: $p-sub; }
.step-task__place { display: block; margin-top: 6rpx; font-size: 32rpx; font-weight: 800; color: $p-ink; line-height: 1.35; }
.step-task__contact { margin-top: 16rpx; padding-top: 14rpx; border-top: 1px dashed #e2ece6; display: flex; align-items: center; justify-content: space-between; gap: 14rpx; }
.step-task__contact-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6rpx; }
.step-task__contact-name { font-size: 32rpx; font-weight: 800; color: $p-deep; line-height: 1.3; }
.step-task__contact-phone { font-size: 30rpx; font-weight: 800; color: #166534; font-variant-numeric: tabular-nums; letter-spacing: 0.5rpx; line-height: 1.25; }
.step-task__meta { display: block; margin-top: 10rpx; font-size: 24rpx; color: $p-sub; }
.step-task__contact .step-task__meta { margin-top: 0; flex: 1; min-width: 0; }
.step-task__call { flex: none; margin: 0; padding: 0 26rpx; height: 66rpx; line-height: 66rpx; border-radius: 999rpx; background: #e7f8ee; color: $p-brand; font-size: 26rpx; font-weight: 800; border: 1px solid #bce4c9; }
.step-task__call::after, .step-task__mini-btn::after { border: none; }
.step-task__mini-btn { margin: 14rpx 0 0; padding: 0 22rpx; height: 58rpx; line-height: 58rpx; border-radius: 999rpx; background: #f3f7f4; color: $p-deep; font-size: 23rpx; font-weight: 700; border: 1px solid $p-border; display: inline-flex; align-items: center; justify-content: center; }
.step-verify-box { margin-top: 20rpx; display: flex; flex-direction: column; gap: 16rpx; }
.step-verify-input { height: 96rpx; padding: 0 26rpx; border-radius: 20rpx; background: #fff; border: 2rpx solid #b7e3c6; font-size: 40rpx; font-weight: 800; color: $p-deep; text-align: center; letter-spacing: 10rpx; font-variant-numeric: tabular-nums; }
.step-verify-btn { width: 100%; min-height: 88rpx; font-size: 30rpx; font-weight: 800; margin: 0; }
.step-task__foot-tip { font-size: 22rpx; color: $p-sub; line-height: 1.45; }
.step-task__shots { display: flex; flex-wrap: wrap; gap: 10rpx; margin-top: 10rpx; }
.step-task__shots .step-task__mini-btn { margin-top: 0; }
.step-task__remark { margin-top: 14rpx; padding: 12rpx 16rpx; border-radius: 14rpx; background: #fff7ed; border: 1px solid #fed7aa; display: flex; align-items: flex-start; gap: 10rpx; }
.step-task__remark-tag { flex: none; padding: 2rpx 10rpx; border-radius: 8rpx; background: #f97316; color: #fff; font-size: 20rpx; font-weight: 800; line-height: 1.4; }
.step-task__remark-text { flex: 1; font-size: 24rpx; color: #9a3412; font-weight: 600; line-height: 1.45; word-break: break-all; }
.surcharge-wait-box { margin-top: 18rpx; padding: 22rpx; border-radius: 20rpx; background: #fff7ed; border: 2rpx solid #fb923c; }
.surcharge-wait__title { display: block; font-size: 27rpx; font-weight: 800; color: #c2410c; line-height: 1.4; }
.surcharge-wait__sub { display: block; margin-top: 8rpx; font-size: 23rpx; color: #9a3412; line-height: 1.5; }
.surcharge-wait__cancel { margin: 16rpx 0 0; height: 68rpx; line-height: 68rpx; border-radius: 999rpx; background: #ffffff; border: 1px solid #fdba74; color: #c2410c; font-size: 25rpx; font-weight: 700; }
.surcharge-wait__cancel::after, .surcharge-entry__btn::after { border: none; }
.surcharge-reject-tip { margin-top: 14rpx; padding: 14rpx 18rpx; border-radius: 16rpx; background: #fef2f2; border: 1px solid #fecaca; font-size: 23rpx; color: #b91c1c; line-height: 1.45; }
.surcharge-paid-card { margin-top: 16rpx; padding: 24rpx 24rpx; border-radius: 22rpx; background: linear-gradient(135deg, #dcfce7 0%, #ecfdf5 100%); border: 2rpx solid #34d399; box-shadow: 0 8rpx 22rpx rgba(16, 185, 129, 0.14); }
.surcharge-paid-card__head { display: flex; align-items: center; gap: 18rpx; }
.surcharge-paid-card__icon { flex: none; width: 56rpx; height: 56rpx; border-radius: 999rpx; background: linear-gradient(135deg, #10b981 0%, #059669 100%); color: #ffffff; font-size: 32rpx; font-weight: 900; display: flex; align-items: center; justify-content: center; box-shadow: 0 6rpx 14rpx rgba(5, 150, 105, 0.25); }
.surcharge-paid-card__copy { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6rpx; }
.surcharge-paid-card__title { font-size: 31rpx; font-weight: 900; color: #065f46; line-height: 1.3; }
.surcharge-paid-card__sub { font-size: 25rpx; font-weight: 700; color: #047857; line-height: 1.4; }
.surcharge-entry { margin-top: 16rpx; padding: 18rpx 20rpx; border-radius: 18rpx; background: #fff7ed; border: 1px solid #fed7aa; display: flex; align-items: center; justify-content: space-between; gap: 14rpx; }
.surcharge-entry__copy { flex: 1; min-width: 0; }
.surcharge-entry__title { display: block; font-size: 25rpx; font-weight: 800; color: #9a3412; }
.surcharge-entry__sub { display: block; margin-top: 4rpx; font-size: 21rpx; color: #b45309; line-height: 1.4; }
.surcharge-entry__btn { flex: none; margin: 0; padding: 0 24rpx; height: 64rpx; line-height: 64rpx; border-radius: 999rpx; background: linear-gradient(135deg, #fb923c 0%, #ea580c 100%); color: #fff; font-size: 24rpx; font-weight: 800; border: none; }
</style>
