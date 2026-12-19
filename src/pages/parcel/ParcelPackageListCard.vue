<script setup lang="ts">
import type { Entry, ParcelMode, ParcelPickupField, ParcelSize } from "../../api/parcel";
import { sizeLabels, sizeLimits } from "./ui";

export interface PackageDraftItem {
  size: ParcelSize | "";
  code: string;
  shot?: string;
}

defineProps<{
  packages: PackageDraftItem[];
  maxPackages: number;
  mode: ParcelMode | "";
  prices: Entry["service"]["prices"];
  immutable: boolean;
  hasPickupCodeField: boolean;
  pickupCodeLabel: string;
  pickupCodeRequired: boolean;
  otherStationFields: ParcelPickupField[];
  fieldValue: (key: string) => string;
  focusedField?: string;
  messageFor: (field: string) => string;
  ocrBusyIndex: number | null;
  ocrNote: string;
}>();

const emit = defineEmits<{
  add: [];
  remove: [index: number];
  setSize: [index: number, size: ParcelSize];
  codeInput: [index: number, event: unknown];
  pickShot: [index: number];
  removeShot: [index: number];
  previewShot: [path?: string];
  fieldInput: [key: string, event: unknown];
  blurField: [];
}>();

const sizes: ParcelSize[] = ["small", "medium", "large"];

function yuanClean(fen: number) {
  const s = (fen / 100).toFixed(2);
  return s.replace(/\.00$/, "").replace(/(\.\d)0$/, "$1");
}
</script>

<template>
  <view class="parcel-card">
    <view class="card-bar-head">
      <view class="card-bar-head__left">
        <view class="card-bar-head__accent" />
        <text class="card-bar-head__title">包裹清单</text>
      </view>
      <text class="pkg-counter-text"
        >已选 {{ packages.length }} 件 · 最多 {{ maxPackages }} 件</text
      >
    </view>

    <view class="pkg-cards">
      <view
        v-for="(pkg, idx) in packages"
        :key="idx"
        class="pkg-card"
        :class="{
          'field-invalid':
            (idx === 0 && !!messageFor('size')) ||
            !!messageFor(idx === 0 ? 'pickupCode' : `pkg:${idx}`),
        }"
      >
        <view class="pkg-card__head">
          <view class="pkg-card__badge"
            ><text>{{ idx + 1 }}</text></view
          >
          <view class="pkg-card__title-wrap">
            <text class="pkg-card__title">{{
              pkg.size ? `${sizeLabels[pkg.size]}包裹` : `第 ${idx + 1} 件包裹`
            }}</text>
            <text class="pkg-card__meta">
              {{
                pkg.size
                  ? `${sizeLimits[pkg.size]}${mode ? ` · ¥${yuanClean(prices[pkg.size][mode])}/件` : ""}`
                  : "请选择小件 / 中件 / 大件"
              }}
            </text>
          </view>
          <view
            v-if="packages.length > 1 && !immutable"
            class="pkg-card__del"
            @tap="emit('remove', idx)"
          >
            <text>×</text>
          </view>
        </view>

        <!-- 子模块 1：规格选择 -->
        <view class="pkg-size-grid">
          <view
            v-for="s in sizes"
            :key="s"
            class="pkg-size-pill"
            :class="{ active: pkg.size === s, disabled: immutable }"
            @tap="emit('setSize', idx, s)"
          >
            <text class="pkg-size-pill__name">{{ sizeLabels[s] }}</text>
            <text class="pkg-size-pill__sub">
              {{ mode ? `¥${yuanClean(prices[s][mode])}/件` : sizeLimits[s] }}
            </text>
          </view>
        </view>
        <text
          v-if="idx === 0 && messageFor('size')"
          class="field-message"
          role="alert"
          >{{ messageFor("size") }}</text
        >

        <!-- 子模块 2：取件码输入 -->
        <template v-if="hasPickupCodeField">
          <label
            :id="idx === 0 ? 'parcel-pickupCode' : 'parcel-pkg-' + idx"
            class="parcel-row pkg-card__code-row"
          >
            <text class="p-label pkg-code-label"
              >{{ pickupCodeLabel }}{{ pickupCodeRequired ? "" : "（选填）" }}</text
            >
            <input
              :value="pkg.code"
              :disabled="immutable"
              :focus="focusedField === (idx === 0 ? 'pickupCode' : `pkg:${idx}`)"
              @input="emit('codeInput', idx, $event)"
              @blur="emit('blurField')"
              maxlength="120"
              placeholder="上传截图自动识别或手动填写"
            />
          </label>
          <text
            v-if="messageFor(idx === 0 ? 'pickupCode' : `pkg:${idx}`)"
            class="field-message"
            role="alert"
          >
            {{ messageFor(idx === 0 ? "pickupCode" : `pkg:${idx}`) }}
          </text>
        </template>

        <!-- 子模块 3：本件截图上传（必传，带 OCR 自动识别） -->
        <view
          :id="idx === 0 ? 'parcel-shot' : 'parcel-shot-' + idx"
          class="pkg-shot-bar"
          :class="{
            'field-invalid': !!messageFor(idx === 0 ? 'shot' : `shot:${idx}`),
          }"
        >
          <view
            v-if="!pkg.shot"
            class="pkg-shot-trigger"
            :class="{ disabled: immutable }"
            hover-class="pkg-shot-trigger--hover"
            @tap="emit('pickShot', idx)"
          >
            <view class="pkg-shot-trigger__left">
              <view class="pkg-shot-trigger__icon">
                <view class="pkg-shot-trigger__cam" />
              </view>
              <text class="pkg-shot-trigger__txt">上传本件取件截图</text>
            </view>
            <text class="pkg-shot-trigger__req">必传 · 自动识别</text>
          </view>
          <view v-else class="pkg-shot-preview">
            <view class="pkg-shot-thumb-wrap" @tap="emit('previewShot', pkg.shot)">
              <image class="pkg-shot-thumb" :src="pkg.shot" mode="aspectFill" />
              <text class="pkg-shot-zoom">放大</text>
            </view>
            <view class="pkg-shot-info">
              <text class="pkg-shot-status">{{
                ocrBusyIndex === idx
                  ? "正在识别取件码…"
                  : "已上传本件截图，点击缩略图可放大"
              }}</text>
              <view class="pkg-shot-ops">
                <text
                  v-if="!immutable"
                  class="pkg-shot-op"
                  @tap="emit('pickShot', idx)"
                  >重传</text
                >
                <text
                  v-if="!immutable"
                  class="pkg-shot-op pkg-shot-op--del"
                  @tap="emit('removeShot', idx)"
                  >删除</text
                >
              </view>
            </view>
          </view>
          <text
            v-if="messageFor(idx === 0 ? 'shot' : `shot:${idx}`)"
            class="field-message"
            role="alert"
          >
            {{ messageFor(idx === 0 ? "shot" : `shot:${idx}`) }}
          </text>
        </view>
      </view>
    </view>

    <text v-if="ocrNote" class="ocr-note">{{ ocrNote }}</text>

    <button
      v-if="hasPickupCodeField && packages.length < maxPackages"
      class="add-pkg-btn"
      hover-class="add-pkg-btn--hover"
      :disabled="immutable"
      @tap="emit('add')"
    >
      <view class="add-pkg-btn__icon" />
      <text class="add-pkg-btn__txt">添加新取件单</text>
    </button>

    <view v-for="f in otherStationFields" :key="f.key" style="margin-top: 12rpx">
      <label
        :id="'parcel-pf-' + f.key"
        class="parcel-row"
        :class="{ 'field-invalid': messageFor(`pf:${f.key}`) }"
      >
        <text class="p-label"
          >{{ f.label }}{{ f.required ? "" : "（选填）" }}</text
        >
        <input
          :value="fieldValue(f.key)"
          :disabled="immutable"
          :focus="focusedField === `pf:${f.key}`"
          @input="emit('fieldInput', f.key, $event)"
          @blur="emit('blurField')"
          maxlength="120"
          :placeholder="`填写${f.label}`"
        />
      </label>
      <text
        v-if="messageFor(`pf:${f.key}`)"
        class="field-message"
        role="alert"
      >
        {{ messageFor(`pf:${f.key}`) }}
      </text>
    </view>
  </view>
</template>

<style scoped lang="scss">
@import "./parcel-tokens.scss";

.parcel-card { background: #fff; border: 1px solid $p-border; border-radius: 26rpx; padding: 28rpx; margin-bottom: 22rpx; box-shadow: 0 8rpx 26rpx rgba(16, 42, 27, 0.045); }
.parcel-row { display: flex; align-items: center; justify-content: space-between; gap: 16rpx; padding: 20rpx 0; border-bottom: 1px solid #edf2ee; min-height: 84rpx; font-size: 28rpx; color: $p-ink; }
.parcel-row:last-child { border-bottom: 0; padding-bottom: 4rpx; }
.parcel-row input { flex: 1; min-width: 0; text-align: right; padding: 0 4rpx; height: 76rpx; font-size: 28rpx; color: $p-ink; }
.p-label { color: $p-sub; font-size: 27rpx; flex: none; }
.card-bar-head { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; margin-bottom: 16rpx; }
.card-bar-head__left { display: flex; align-items: center; gap: 12rpx; }
.card-bar-head__accent { width: 8rpx; height: 30rpx; border-radius: 999rpx; background: $p-brand; }
.card-bar-head__title { font-size: 30rpx; font-weight: 800; color: $p-deep; }
.pkg-counter-text { font-size: 24rpx; font-weight: 700; color: $p-brand; }
.pkg-cards { display: flex; flex-direction: column; gap: 18rpx; }
.pkg-card { padding: 22rpx; border-radius: 22rpx; background: #fbfdfb; border: 2rpx solid #dfe9e2; }
.pkg-card__head { display: flex; align-items: center; gap: 16rpx; margin-bottom: 16rpx; }
.pkg-card__badge { width: 52rpx; height: 52rpx; border-radius: 14rpx; background: #e8f6ee; color: $p-brand; font-size: 26rpx; font-weight: 800; display: flex; align-items: center; justify-content: center; flex: none; }
.pkg-card__title-wrap { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4rpx; }
.pkg-card__title { font-size: 29rpx; font-weight: 800; color: $p-deep; line-height: 1.25; }
.pkg-card__meta { font-size: 22rpx; color: $p-sub; line-height: 1.3; }
.pkg-card__del { width: 56rpx; height: 56rpx; border-radius: 16rpx; background: #ffeceb; color: #e5484d; font-size: 34rpx; font-weight: 700; display: flex; align-items: center; justify-content: center; flex: none; }
.pkg-size-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10rpx; margin-bottom: 10rpx; }
.pkg-size-pill { padding: 14rpx 8rpx; border-radius: 16rpx; background: #fff; border: 2rpx solid #e0e9e3; display: flex; flex-direction: column; align-items: center; gap: 4rpx; }
.pkg-size-pill.active { background: #eaf7ef; border-color: $p-brand; box-shadow: 0 4rpx 12rpx rgba(7, 136, 59, 0.1); }
.pkg-size-pill.disabled { opacity: 0.6; }
.pkg-size-pill__name { font-size: 26rpx; font-weight: 800; color: $p-ink; }
.pkg-size-pill.active .pkg-size-pill__name { color: $p-deep; }
.pkg-size-pill__sub { font-size: 20rpx; font-weight: 700; color: $p-money; }
.pkg-card__code-row { border-bottom: 1px solid #edf3ee; padding: 14rpx 0; }
.pkg-code-label { font-size: 30rpx; font-weight: 900; color: #111827; }
.pkg-shot-bar { margin-top: 14rpx; }
.pkg-shot-trigger { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; min-height: 82rpx; padding: 12rpx 18rpx; border-radius: 16rpx; background: #fff7ed; border: 2rpx dashed #fb923c; box-sizing: border-box; transition: background-color 0.15s ease; }
.pkg-shot-trigger--hover, .pkg-shot-trigger:active { background: #ffedd5; }
.pkg-shot-trigger.disabled { opacity: 0.55; }
.pkg-shot-trigger__left { display: flex; align-items: center; gap: 14rpx; min-width: 0; }
.pkg-shot-trigger__icon { width: 48rpx; height: 48rpx; border-radius: 12rpx; background: #ffedd5; display: flex; align-items: center; justify-content: center; flex: none; }
.pkg-shot-trigger__cam { position: relative; width: 28rpx; height: 20rpx; border: 3rpx solid #ea580c; border-radius: 5rpx; box-sizing: border-box; margin-top: 3rpx; }
.pkg-shot-trigger__cam::before { content: ""; position: absolute; top: -6rpx; left: 50%; transform: translateX(-50%); width: 12rpx; height: 4rpx; border-radius: 3rpx 3rpx 0 0; background: #ea580c; }
.pkg-shot-trigger__cam::after { content: ""; position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); width: 8rpx; height: 8rpx; border-radius: 50%; background: #ea580c; }
.pkg-shot-trigger__txt { font-size: 25rpx; font-weight: 700; color: #c2410c; }
.pkg-shot-trigger__req { flex: none; font-size: 20rpx; font-weight: 800; color: #fff; background: #ea580c; padding: 6rpx 14rpx; border-radius: 999rpx; white-space: nowrap; }
.pkg-shot-preview { display: flex; align-items: center; gap: 16rpx; padding: 12rpx 14rpx; border-radius: 16rpx; background: #f3faf5; border: 1px solid #d5ecdc; }
.pkg-shot-thumb-wrap { position: relative; width: 108rpx; height: 108rpx; border-radius: 14rpx; overflow: hidden; flex: none; background: #e6f0ea; }
.pkg-shot-thumb { width: 100%; height: 100%; display: block; }
.pkg-shot-zoom { position: absolute; left: 0; right: 0; bottom: 0; text-align: center; font-size: 18rpx; font-weight: 700; color: #fff; background: rgba(15, 23, 42, 0.58); padding: 2rpx 0; }
.pkg-shot-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 10rpx; }
.pkg-shot-status { font-size: 22rpx; color: $p-deep-mid; line-height: 1.4; }
.pkg-shot-ops { display: flex; align-items: center; gap: 18rpx; }
.pkg-shot-op { font-size: 22rpx; font-weight: 700; color: $p-brand; }
.pkg-shot-op--del { color: #b53216; }
.ocr-note { display: block; margin-top: 14rpx; padding: 12rpx 16rpx; border-radius: 14rpx; background: #edf8f1; color: $p-deep-mid; font-size: 22rpx; font-weight: 600; line-height: 1.45; }
.add-pkg-btn { width: 100%; margin: 20rpx 0 0; min-height: 88rpx; padding: 0 24rpx; border-radius: 999rpx; background: linear-gradient(180deg, #effbf3 0%, #e1f5e8 100%); border: 2rpx solid $p-brand; color: $p-brand-ink; font-size: 28rpx; font-weight: 800; line-height: 1; display: flex; align-items: center; justify-content: center; gap: 12rpx; box-shadow: 0 6rpx 16rpx rgba(22, 158, 75, 0.12); box-sizing: border-box; }
.add-pkg-btn::after { border: none; }
.add-pkg-btn--hover, .add-pkg-btn:active { background: #d6f1e0; box-shadow: none; }
.add-pkg-btn[disabled] { opacity: 0.55; box-shadow: none; background: #edf5ef; color: $p-brand-ink; border-color: $p-border-strong; }
.add-pkg-btn__icon { position: relative; width: 38rpx; height: 38rpx; border-radius: 50%; background: $p-brand; flex: none; }
.add-pkg-btn__icon::before, .add-pkg-btn__icon::after { content: ""; position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); background: #fff; border-radius: 999rpx; }
.add-pkg-btn__icon::before { width: 18rpx; height: 4rpx; }
.add-pkg-btn__icon::after { width: 4rpx; height: 18rpx; }
.add-pkg-btn__txt { font-size: 28rpx; font-weight: 800; color: $p-brand-ink; line-height: 1; }
.field-invalid { background: #fff6ef; box-shadow: inset 6rpx 0 $p-money; padding-left: 14rpx; border-radius: 12rpx; }
.field-message { color: #b53216; font-size: 23rpx; font-weight: 600; display: block; margin: 6rpx 0 12rpx; }
</style>
