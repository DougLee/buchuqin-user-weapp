<script setup lang="ts">
import { computed } from "vue";
import type { ParcelOrder, ParcelPackageItem } from "../../api/parcel";
import { money, sizeLabels } from "./ui";

const props = defineProps<{
  order: ParcelOrder;
  activePhotoId?: string;
  shownPhoto?: string;
  photoLoading?: boolean;
}>();

const emit = defineEmits<{
  (e: "viewPhoto", photoId: string): void;
  (e: "previewLocal", path: string): void;
}>();

interface PackageCardView {
  index: number;
  sizeLabel: string;
  fee?: number;
  code: string;
  screenshotId: string;
  waybillId: string;
  overviewId: string;
}

const packageCards = computed<PackageCardView[]>(() => {
  const o = props.order;
  const rawPkgs: ParcelPackageItem[] =
    o.packages && o.packages.length
      ? o.packages
      : [{ code: o.pickupCode || "", size: o.size, fee: o.fee }];
  const fallbackShots = o.pickupScreenshots?.length
    ? o.pickupScreenshots
    : o.pickupScreenshot
      ? [o.pickupScreenshot]
      : [];
  const pickupPhotos = o.pickupPhotos || [];
  return rawPkgs.map((pkg, idx) => {
    const shotId = pkg.screenshotId || (rawPkgs.length === 1 ? fallbackShots[0] || "" : fallbackShots[idx] || "");
    const waybill = pickupPhotos.find((p) => p.kind === "waybill" && p.packageIndex === idx)?.photoId || "";
    const overview =
      pickupPhotos.find((p) => p.kind === "overview" && p.packageIndex === idx)?.photoId ||
      (idx === 0 ? pickupPhotos.find((p) => p.kind === "overview" && p.packageIndex == null)?.photoId || "" : "") ||
      (idx === 0 && !pickupPhotos.length ? o.pickupPhoto || "" : "");
    return {
      index: idx,
      sizeLabel: sizeLabels[pkg.size] || pkg.size,
      fee: pkg.fee,
      code: pkg.code || "",
      screenshotId: shotId,
      waybillId: waybill,
      overviewId: overview,
    };
  });
});

const extraProofButtons = computed(() => {
  const o = props.order;
  const used = new Set(
    packageCards.value.flatMap((c) => [c.screenshotId, c.waybillId, c.overviewId]).filter(Boolean),
  );
  const extras: Array<{ id: string; label: string }> = [];
  const shots = o.pickupScreenshots?.length ? o.pickupScreenshots : o.pickupScreenshot ? [o.pickupScreenshot] : [];
  shots.forEach((id, i) => {
    if (!used.has(id)) extras.push({ id, label: `补充截图 #${i + 1}` });
  });
  (o.pickupPhotos || []).forEach((p, i) => {
    if (!used.has(p.photoId)) {
      extras.push({
        id: p.photoId,
        label: p.label || (p.kind === "overview" ? `全景图 #${i + 1}` : `面单 #${i + 1}`),
      });
    }
  });
  if (o.deliveryPhoto && !used.has(o.deliveryPhoto)) {
    extras.push({ id: o.deliveryPhoto, label: "送达现场照" });
  }
  return extras;
});

const otherPickupFields = computed(() => {
  const fields = props.order.pickupFields || [];
  return fields.filter((f) => f.key !== "pickupCode" && !!f.value);
});
</script>
<template>
  <view class="parcel-card pkg-unified-card">
    <view class="pkg-unified__head">
      <text class="parcel-card-title" style="margin-bottom: 0">包裹取件信息</text>
      <text class="pkg-unified__count">共 {{ packageCards.length }} 件</text>
    </view>

    <view class="pkg-unified__list">
      <view v-for="pkg in packageCards" :key="pkg.index" class="pkg-uitem">
        <view class="pkg-uitem__top">
          <view class="pkg-uitem__left">
            <view class="pkg-uitem__idx"><text>{{ pkg.index + 1 }}</text></view>
            <text class="pkg-uitem__size">{{ pkg.sizeLabel }}</text>
            <text v-if="typeof pkg.fee === 'number' && packageCards.length > 1" class="pkg-uitem__fee">¥{{ money(pkg.fee) }}</text>
          </view>
          <text v-if="pkg.code" class="pkg-uitem__code">{{ pkg.code }}</text>
          <text v-else class="pkg-uitem__code pkg-uitem__code--empty">见取件截图</text>
        </view>
        <view v-if="pkg.screenshotId || pkg.waybillId || pkg.overviewId" class="pkg-uitem__photos">
          <button
            v-if="pkg.screenshotId"
            class="pkg-photo-btn"
            :class="{ 'is-active': activePhotoId === pkg.screenshotId }"
            @tap="emit('viewPhoto', pkg.screenshotId)"
          >
            取件截图
          </button>
          <button
            v-if="pkg.waybillId"
            class="pkg-photo-btn"
            :class="{ 'is-active': activePhotoId === pkg.waybillId }"
            @tap="emit('viewPhoto', pkg.waybillId)"
          >
            面单照
          </button>
          <button
            v-if="pkg.overviewId"
            class="pkg-photo-btn"
            :class="{ 'is-active': activePhotoId === pkg.overviewId }"
            @tap="emit('viewPhoto', pkg.overviewId)"
          >
            全景照
          </button>
        </view>
      </view>
    </view>

    <view v-if="otherPickupFields.length" class="pkg-unified__extra-fields">
      <view v-for="pf in otherPickupFields" :key="pf.key" class="parcel-row">
        <text class="p-label">{{ pf.label }}</text>
        <text class="p-val">{{ pf.value }}</text>
      </view>
    </view>

    <view v-if="extraProofButtons.length" class="pkg-unified__extras">
      <button
        v-for="btn in extraProofButtons"
        :key="btn.id"
        class="pkg-photo-btn pkg-photo-btn--deliver"
        :class="{ 'is-active': activePhotoId === btn.id }"
        @tap="emit('viewPhoto', btn.id)"
      >
        {{ btn.label }}
      </button>
    </view>

    <text v-if="photoLoading" class="parcel-note" style="margin-top: 14rpx">正在加载照片…</text>
    <view v-else-if="shownPhoto" class="pkg-unified__preview" @tap="emit('previewLocal', shownPhoto)">
      <image class="pkg-unified__img" mode="aspectFit" :src="shownPhoto" />
      <text class="pkg-unified__hint">点击全屏查看（支持双指缩放）</text>
    </view>
  </view>
</template>
<style scoped lang="scss">
@import "./parcel.scss";
.pkg-unified__head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 16rpx; }
.pkg-unified__count { font-size: 23rpx; font-weight: 700; color: $p-brand; background: #e8f7ee; padding: 4rpx 16rpx; border-radius: 999rpx; }
.pkg-unified__list { display: flex; flex-direction: column; gap: 14rpx; }
.pkg-uitem { padding: 18rpx 20rpx; border-radius: 18rpx; background: #f7fbf8; border: 1px solid #dcebe1; display: flex; flex-direction: column; gap: 12rpx; }
.pkg-uitem__top { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; flex-wrap: wrap; }
.pkg-uitem__left { display: flex; align-items: center; gap: 10rpx; }
.pkg-uitem__idx { width: 40rpx; height: 40rpx; border-radius: 10rpx; background: $p-brand; color: #fff; font-size: 22rpx; font-weight: 800; display: flex; align-items: center; justify-content: center; flex: none; }
.pkg-uitem__size { font-size: 24rpx; font-weight: 700; color: $p-deep; }
.pkg-uitem__fee { font-size: 22rpx; font-weight: 700; color: $p-money; }
.pkg-uitem__code { font-size: 30rpx; font-weight: 800; color: $p-deep; letter-spacing: 2rpx; font-variant-numeric: tabular-nums; }
.pkg-uitem__code--empty { font-size: 23rpx; font-weight: 600; color: $p-sub; letter-spacing: 0; }
.pkg-uitem__photos { display: flex; flex-wrap: wrap; gap: 10rpx; padding-top: 10rpx; border-top: 1px dashed #dfebe3; }
.pkg-photo-btn { margin: 0; padding: 0 20rpx; height: 56rpx; line-height: 56rpx; border-radius: 999rpx; background: #fff; border: 1px solid #c5e0ce; color: $p-deep; font-size: 22rpx; font-weight: 700; }
.pkg-photo-btn::after { border: none; }
.pkg-photo-btn.is-active { background: #dff4e6; border-color: $p-brand; color: $p-brand-ink; }
.pkg-photo-btn--deliver { background: #eef7ff; border-color: #bddbff; color: #1d4ed8; }
.pkg-unified__extra-fields { margin-top: 12rpx; }
.pkg-unified__extras { display: flex; flex-wrap: wrap; gap: 10rpx; margin-top: 14rpx; }
.pkg-unified__preview { margin-top: 16rpx; }
.pkg-unified__img { width: 100%; height: 380rpx; border-radius: 18rpx; background: #f4f7f5; display: block; }
.pkg-unified__hint { display: block; margin-top: 8rpx; text-align: center; font-size: 22rpx; color: $p-sub; }
</style>
