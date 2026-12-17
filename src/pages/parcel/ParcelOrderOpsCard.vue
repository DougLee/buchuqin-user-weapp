<script setup lang="ts">
import type { OrderAction, ParcelOrder } from "../../api/parcel";
import { sizeLabels } from "./ui";

export type CorrectionFieldKey =
  | "pickupCode"
  | "pickupName"
  | "pickupPhone"
  | "contactName"
  | "contactPhone";

const props = defineProps<{
  order: ParcelOrder;
  isBuyer: boolean;
  isRunner: boolean;
  actions: OrderAction[];
  busy: boolean;
  canOrderAgain: boolean;
  isPickupOverdue: boolean;
  showCorrectForm: boolean;
  hasMultiPackages: boolean;
  correction: Record<CorrectionFieldKey, string>;
  correctionCodes: string[];
  correctionShot: string;
}>();

const emit = defineEmits<{
  goHall: [];
  pay: [];
  openCorrect: [];
  openReport: [];
  contactService: [];
  openCampusWechat: [];
  orderAgain: [];
  confirmAction: [action: OrderAction, title: string, text: string];
  correctionCodeInput: [index: number, event: unknown];
  updateCorrectionField: [key: CorrectionFieldKey, value: string];
  previewLocal: [path: string];
  pickCorrectShot: [];
  clearCorrectShot: [];
  submitCorrect: [];
}>();

const has = (a: OrderAction) => props.actions.includes(a);

const correctionTextFields: Array<{ key: CorrectionFieldKey; label: string }> = [
  { key: "pickupName", label: "取件人姓名" },
  { key: "pickupPhone", label: "取件手机号" },
  { key: "contactName", label: "收货人姓名" },
  { key: "contactPhone", label: "收货手机号" },
];

function onFieldInput(key: CorrectionFieldKey, e: unknown) {
  const detail = (e as { detail?: { value?: string }; target?: { value?: string } })?.detail;
  const raw = detail?.value ?? (e as { target?: { value?: string } })?.target?.value ?? "";
  emit("updateCorrectionField", key, String(raw).trim());
}
</script>

<template>
  <view class="parcel-card ops-card">
    <text class="parcel-card-title">{{ isRunner ? "其他操作" : "订单操作" }}</text>

    <view v-if="has('accept') || has('pay')" class="ops-group ops-group--primary">
      <button
        v-if="has('accept')"
        class="primary-btn ops-full-btn"
        @tap="emit('goHall')"
      >
        去大厅接这单
      </button>
      <button
        v-if="has('pay')"
        class="primary-btn ops-full-btn"
        :disabled="busy"
        @tap="emit('pay')"
      >
        继续支付
      </button>
    </view>

    <!-- 买家端分组：1) 补正取件资料 + 反馈问题；2) 联系客服（电话+微信）；3) 最底部取消订单 -->
    <template v-if="isBuyer">
      <view v-if="has('correct') || has('report')" class="ops-group">
        <text class="ops-group__label">资料与反馈</text>
        <view class="ops-group__row">
          <button
            v-if="has('correct')"
            class="parcel-secondary ops-btn"
            @tap="emit('openCorrect')"
          >
            补正取件资料
          </button>
          <button
            v-if="has('report')"
            class="parcel-chip ops-btn"
            @tap="emit('openReport')"
          >
            {{ order.status === "completed" ? "申请售后" : "反馈问题" }}
          </button>
        </view>
      </view>

      <view class="ops-group">
        <text class="ops-group__label">联系客服</text>
        <view class="ops-group__row">
          <button class="parcel-chip ops-btn" @tap="emit('contactService')">
            客服电话
          </button>
          <button
            class="parcel-chip parcel-chip--wx ops-btn"
            @tap="emit('openCampusWechat')"
          >
            客服微信
          </button>
        </view>
      </view>

      <view
        v-if="
          (canOrderAgain && order.status !== 'waiting') ||
          has('requeue') ||
          has('cancel')
        "
        class="ops-group ops-group--bottom"
      >
        <button
          v-if="canOrderAgain && order.status !== 'waiting'"
          class="parcel-secondary ops-full-btn"
          @tap="emit('orderAgain')"
        >
          再下一单
        </button>
        <button
          v-if="has('requeue')"
          class="parcel-secondary ops-full-btn"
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
          v-if="has('cancel')"
          class="parcel-danger ops-full-btn"
          :disabled="busy"
          @tap="
            emit(
              'confirmAction',
              'cancel',
              '取消这笔订单？',
              isPickupOverdue
                ? '因接单人超时未取件，取消后已付金额将立即原路退回，有效跑腿券自动退回。'
                : order.status === 'accepted'
                  ? '接单 3 分钟内可免费取消，已付金额将立即原路退回，有效跑腿券自动退回。'
                  : '已付金额将立即原路退回，有效跑腿券自动退回。',
            )
          "
        >
          {{
            isPickupOverdue
              ? "超时取消并退款"
              : order.status === "accepted"
                ? "取消订单（3分钟内）"
                : "取消订单"
          }}
        </button>
      </view>
    </template>

    <!-- 配送端分组：1) 联系客服（反馈问题 + 客服电话 + 客服微信）；2) 退回大厅独立分组 -->
    <template v-else-if="isRunner">
      <view class="ops-group">
        <text class="ops-group__label">联系客服</text>
        <view class="ops-group__row">
          <button
            v-if="has('report')"
            class="parcel-chip ops-btn"
            @tap="emit('openReport')"
          >
            {{ order.status === "completed" ? "申请售后" : "反馈问题" }}
          </button>
          <button class="parcel-chip ops-btn" @tap="emit('contactService')">
            客服电话
          </button>
          <button
            class="parcel-chip parcel-chip--wx ops-btn"
            @tap="emit('openCampusWechat')"
          >
            客服微信
          </button>
        </view>
      </view>

      <view v-if="has('release')" class="ops-group ops-group--bottom">
        <text class="ops-group__label">无法继续配送</text>
        <button
          class="parcel-secondary ops-full-btn"
          :disabled="busy"
          @tap="
            emit(
              'confirmAction',
              'release',
              '退回抢单大厅？',
              '未取件前可将本单退回大厅给其他同学接单（每日最多主动退单 2 次）。',
            )
          "
        >
          退回大厅
        </button>
      </view>
    </template>

    <view v-if="showCorrectForm" class="detail-subform">
      <template v-if="hasMultiPackages && order.packages">
        <label
          v-for="(pkg, idx) in order.packages"
          :key="'cc-' + idx"
          class="parcel-row"
        >
          <text class="p-label"
            >包裹 #{{ idx + 1 }}（{{ sizeLabels[pkg.size] }}）</text
          >
          <input
            :value="correctionCodes[idx]"
            maxlength="80"
            :placeholder="`填写包裹 #${idx + 1} 取件码`"
            @input="emit('correctionCodeInput', idx, $event)"
          />
        </label>
      </template>
      <label v-else class="parcel-row">
        <text class="p-label">取件码</text>
        <input
          :value="correction.pickupCode"
          maxlength="120"
          @input="onFieldInput('pickupCode', $event)"
        />
      </label>
      <label
        v-for="f in correctionTextFields"
        :key="f.key"
        class="parcel-row"
      >
        <text class="p-label">{{ f.label }}</text>
        <input
          :value="correction[f.key]"
          maxlength="120"
          @input="onFieldInput(f.key, $event)"
        />
      </label>
      <view v-if="correctionShot" class="p-shot-preview" style="margin-top: 16rpx">
        <view
          class="p-shot-thumb-wrap"
          @tap="emit('previewLocal', correctionShot)"
        >
          <image class="p-shot-thumb" :src="correctionShot" mode="aspectFill" />
          <text class="p-shot-zoom">点击放大</text>
        </view>
        <view class="p-shot-body">
          <text class="p-shot-title">已选择补正截图</text>
          <text class="p-shot-status"
            >点击缩略图可放大核对，点「保存补正」提交</text
          >
          <view class="p-shot-ops">
            <button class="p-shot-act" @tap="emit('pickCorrectShot')">
              更换截图
            </button>
            <button
              class="p-shot-act p-shot-act--ghost"
              @tap="emit('clearCorrectShot')"
            >
              移除
            </button>
          </view>
        </view>
      </view>
      <view class="parcel-actions">
        <button class="parcel-secondary" @tap="emit('pickCorrectShot')">
          {{ correctionShot ? "重新选择截图" : "补充短信截图" }}
        </button>
        <button
          class="primary-btn"
          :disabled="busy"
          @tap="emit('submitCorrect')"
        >
          保存补正
        </button>
      </view>
    </view>
  </view>
</template>

<style scoped lang="scss">
@import "./parcel-tokens.scss";

.parcel-card { background: #fff; border: 1px solid $p-border; border-radius: 26rpx; padding: 28rpx; margin-bottom: 22rpx; box-shadow: 0 8rpx 26rpx rgba(16, 42, 27, 0.045); }
.parcel-card-title { display: flex; align-items: center; gap: 12rpx; font-size: 30rpx; font-weight: 800; color: $p-ink; margin-bottom: 16rpx; &::before { content: ""; width: 8rpx; height: 28rpx; border-radius: 999rpx; background: linear-gradient(180deg, $p-brand-bright, $p-brand); } }
.parcel-row { display: flex; align-items: center; justify-content: space-between; gap: 16rpx; padding: 20rpx 0; border-bottom: 1px solid #edf2ee; min-height: 84rpx; font-size: 28rpx; color: $p-ink; }
.parcel-row:last-child { border-bottom: 0; padding-bottom: 4rpx; }
.parcel-row input { flex: 1; min-width: 0; text-align: right; padding: 0 4rpx; height: 76rpx; font-size: 28rpx; color: $p-ink; }
.p-label { color: $p-sub; font-size: 27rpx; flex: none; }
.parcel-actions { display: flex; flex-wrap: wrap; gap: 14rpx; margin-top: 20rpx; }
.parcel-actions .primary-btn, .parcel-actions .parcel-secondary { margin: 0; flex: 1; min-width: 180rpx; }
.primary-btn, .parcel-secondary, .parcel-danger, .parcel-chip { margin: 0; border-radius: 999rpx; font-size: 27rpx; font-weight: 700; min-height: 78rpx; padding: 0 28rpx; display: inline-flex; align-items: center; justify-content: center; border: none; }
.primary-btn::after, .parcel-secondary::after, .parcel-danger::after, .parcel-chip::after { border: none; }
.primary-btn { background: linear-gradient(135deg, $p-brand-bright 0%, $p-brand 100%); color: #fff; box-shadow: 0 8rpx 20rpx rgba(22, 158, 75, 0.22); }
.primary-btn[disabled] { opacity: 0.55; box-shadow: none; }
.parcel-secondary { background: $p-brand-soft; color: $p-brand-ink; border: 1px solid #c3e4cf; }
.parcel-danger { background: #fff0ec; color: #c43214; border: 1px solid #f7cec4; }
.parcel-chip { background: #edf3ee; color: $p-ink; min-height: 68rpx; padding: 0 22rpx; font-size: 24rpx; font-weight: 600; }
.p-shot-preview { display: flex; align-items: flex-start; gap: 16rpx; padding: 16rpx; border-radius: 18rpx; background: #f5f9f6; border: 2rpx solid #dfece3; }
.p-shot-thumb-wrap { position: relative; width: 136rpx; height: 136rpx; border-radius: 14rpx; overflow: hidden; flex-shrink: 0; background: #e7efe9; }
.p-shot-thumb { width: 100%; height: 100%; display: block; }
.p-shot-zoom { position: absolute; left: 0; right: 0; bottom: 0; padding: 4rpx 0; text-align: center; font-size: 18rpx; font-weight: 700; color: #fff; background: rgba(15, 23, 42, 0.62); }
.p-shot-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6rpx; }
.p-shot-title { font-size: 26rpx; font-weight: 800; color: $p-deep; }
.p-shot-status { font-size: 22rpx; color: $p-brand; line-height: 1.45; }
.p-shot-ops { display: flex; gap: 10rpx; margin-top: 4rpx; }
.p-shot-act { margin: 0; padding: 0 20rpx; height: 50rpx; line-height: 50rpx; font-size: 22rpx; font-weight: 700; color: $p-brand; background: #eaf7ef; border-radius: 999rpx; border: none; }
.p-shot-act::after { border: none; }
.p-shot-act--ghost { color: $p-sub; background: #eef2ef; }
.detail-subform { margin-top: 20rpx; padding-top: 16rpx; border-top: 1px dashed #d8e4db; }
.parcel-chip--wx { background: #e8f7ee; color: $p-brand-ink; border: 1px solid #c3e4cf; }
.ops-card { display: flex; flex-direction: column; gap: 18rpx; }
.ops-group { display: flex; flex-direction: column; gap: 12rpx; padding: 18rpx; border-radius: 18rpx; background: #f7faf8; border: 1px solid #e4ede7; }
.ops-group--primary { padding: 0; background: transparent; border: none; }
.ops-group--bottom { background: #fff9f8; border-color: #f4dcd8; gap: 12rpx; }
.ops-group__label { font-size: 22rpx; font-weight: 700; color: $p-sub; }
.ops-group__row { display: flex; flex-wrap: wrap; gap: 12rpx; }
.ops-btn { flex: 1; min-width: 180rpx; margin: 0; }
.ops-full-btn { width: 100%; margin: 0; }
</style>
