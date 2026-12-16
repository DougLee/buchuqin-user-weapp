<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import { choosePhoto, uploadParcelPhoto } from "./media";
import PhotoLightbox from "./PhotoLightbox.vue";
import { sizeLabels, toast } from "./ui";
import type { ParcelMode, ParcelPackageItem, PickupPhotoItem } from "../../api/parcel";

const props = defineProps<{
  orderId: string;
  stage: "pickup" | "delivery";
  mode: ParcelMode;
  packages?: ParcelPackageItem[];
  disabled: boolean;
  embedded?: boolean;
}>();
const emit = defineEmits<{
  (e: "ready", id: string): void;
  (e: "readyMulti", photos: PickupPhotoItem[]): void;
  (e: "viewScreenshot", photoId: string): void;
  (e: "exception"): void;
}>();

interface SlotSpec {
  key: string;
  kind: "overview" | "waybill";
  packageIndex?: number;
  code?: string;
  sizeLabel?: string;
  screenshotId?: string;
  title: string;
  tip: string;
}

const pickup = computed(() => props.stage === "pickup");
const pkgList = computed<ParcelPackageItem[]>(() =>
  props.packages && props.packages.length ? props.packages : [{ code: "", size: "small" }],
);
// 方案 A：顺应驿站找件真实动线——先逐件核对取件码拍面单打勾（防漏件），全部找齐后最后合拍 1 张全景图
const pickupSlots = computed<SlotSpec[]>(() => [
  ...pkgList.value.map((pkg, idx) => ({
    key: `waybill-${idx}`,
    kind: "waybill" as const,
    packageIndex: idx,
    code: pkg.code || "",
    sizeLabel: sizeLabels[pkg.size] || "",
    screenshotId: pkg.screenshotId || "",
    title: pkgList.value.length > 1 ? `${idx + 1}. 包裹 #${idx + 1} 面单照（必拍）` : "1. 快递面单照（必拍）",
    tip: pkg.code
      ? "找到该件后对准面单近拍，拍清取件码/单号即可打勾核对"
      : "对准快递面单，拍清取件码/单号与收件信息",
  })),
  {
    key: "overview",
    kind: "overview",
    title: pkgList.value.length > 1 ? `${pkgList.value.length + 1}. 全部 ${pkgList.value.length} 件全景图（必拍）` : "2. 包裹全景图（必拍）",
    tip:
      pkgList.value.length > 1
        ? `全部 ${pkgList.value.length} 件找齐后平放同框，拍清件数与外箱完好状态`
        : "拍清整个包裹外箱与封口完好状态",
  },
]);
const nextPendingSlotKey = computed(() => pickupSlots.value.find((s) => !slotLocals[s.key])?.key || "");

// 多图槽位状态（pickup 模式）
const slotLocals = reactive<Record<string, string>>({});
const slotRemotes = reactive<Record<string, string>>({});
const slotUploadFailed = ref(false);
const uploadProgress = reactive({ done: 0, total: 0 });

// 单图状态（delivery 模式）
const local = ref("");
const remote = ref("");
const busy = ref(false);
const details = ref(false);
const uploadFailed = ref(false);
const lightboxOpen = ref(false);
const lightboxUrls = ref<string[]>([]);
const lightboxIndex = ref(0);

const prompt = computed(() => {
  if (pickup.value) {
    return pkgList.value.length > 1
      ? `先逐件找到包裹拍面单核对（共 ${pkgList.value.length} 件），全部找齐后最后合拍 1 张全景图`
      : "先拍 1 张面单近照，再拍 1 张包裹全景图（共 2 张）";
  }
  const countTip = pkgList.value.length > 1 ? `请确保全部 ${pkgList.value.length} 件包裹同框入镜，` : "";
  return props.mode === "room"
    ? `${countTip}拍清包裹和寝室门牌，避开人脸与寝室内部`
    : `${countTip}拍清包裹和楼下交接点，避开人脸与面单`;
});
const capturedCount = computed(() => pickupSlots.value.filter((s) => !!slotLocals[s.key]).length);
const allPickupReady = computed(() => capturedCount.value === pickupSlots.value.length);

const identity = () => `${String(uni.getStorageSync("token") || "")}:${props.orderId}:${props.stage}`;
let capturedFor = "";

function resetAll() {
  local.value = "";
  remote.value = "";
  uploadFailed.value = false;
  slotUploadFailed.value = false;
  for (const k of Object.keys(slotLocals)) delete slotLocals[k];
  for (const k of Object.keys(slotRemotes)) delete slotRemotes[k];
}
watch(() => [props.orderId, props.stage], resetAll);

async function takeSlot(slot: SlotSpec) {
  if (busy.value || props.disabled) return;
  try {
    const path = await choosePhoto(true);
    if (path) {
      slotLocals[slot.key] = path;
      delete slotRemotes[slot.key];
      capturedFor = identity();
      slotUploadFailed.value = false;
    }
  } catch {}
}

function previewSlot(key: string) {
  const path = slotLocals[key];
  if (!path) return;
  const urls = pickupSlots.value.map((s) => slotLocals[s.key]).filter((p): p is string => !!p);
  lightboxUrls.value = urls.length ? urls : [path];
  lightboxIndex.value = Math.max(0, lightboxUrls.value.indexOf(path));
  lightboxOpen.value = true;
}

async function submitPickupPhotos() {
  if (!allPickupReady.value || busy.value || props.disabled || capturedFor !== identity()) return;
  busy.value = true;
  slotUploadFailed.value = false;
  const slots = pickupSlots.value;
  uploadProgress.done = slots.filter((s) => !!slotRemotes[s.key]).length;
  uploadProgress.total = slots.length;
  try {
    const result: PickupPhotoItem[] = new Array(slots.length);
    let cursor = 0;
    const worker = async () => {
      while (cursor < slots.length) {
        const i = cursor++;
        const slot = slots[i]!;
        const localPath = slotLocals[slot.key];
        if (!localPath) throw new Error(`请先拍摄${slot.title}`);
        let uploadedId = slotRemotes[slot.key];
        if (!uploadedId) {
          uploadedId = await uploadParcelPhoto(props.orderId, localPath, "pickup");
          slotRemotes[slot.key] = uploadedId;
          uploadProgress.done++;
        }
        result[i] = {
          kind: slot.kind,
          photoId: uploadedId,
          ...(slot.packageIndex !== undefined ? { packageIndex: slot.packageIndex } : {}),
        };
      }
    };
    const concurrency = Math.min(3, slots.length);
    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    if (capturedFor === identity()) emit("readyMulti", result);
  } catch {
    slotUploadFailed.value = true;
    toast("部分照片未上传成功，原照片已保留，请重试");
  } finally {
    busy.value = false;
  }
}

async function take() {
  if (busy.value) return;
  try {
    const path = await choosePhoto(true);
    if (path) {
      local.value = path;
      capturedFor = identity();
      remote.value = "";
      uploadFailed.value = false;
    }
  } catch {}
}
function preview() {
  if (!local.value) return;
  lightboxUrls.value = [local.value];
  lightboxIndex.value = 0;
  lightboxOpen.value = true;
}
async function usePhoto() {
  if (!local.value || busy.value || props.disabled || capturedFor !== identity()) return;
  busy.value = true;
  uploadFailed.value = false;
  try {
    remote.value = remote.value || (await uploadParcelPhoto(props.orderId, local.value, props.stage));
    if (capturedFor === identity()) emit("ready", remote.value);
  } catch {
    uploadFailed.value = true;
    toast("未上传成功，原照片已保留");
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <view :class="embedded ? 'cam-embed' : 'parcel-card'">
    <view v-if="!embedded" class="parcel-card-title">
      <text class="parcel-title">{{ pickup ? "取件拍照" : "交付拍照" }}</text>
    </view>
    <view class="cam-guide">
      <text class="cam-guide__text">{{ prompt }}</text>
    </view>

    <!-- 取件模式：按找件动线（先逐件面单核对 → 最后 1 张全部全景图）+ 示意图 -->
    <template v-if="pickup">
      <view class="slot-list">
        <view
          v-for="slot in pickupSlots"
          :key="slot.key"
          class="slot-card"
          :class="{ 'is-done': !!slotLocals[slot.key], 'is-next': !slotLocals[slot.key] && nextPendingSlotKey === slot.key }"
        >
          <view class="slot-card__head">
            <text class="slot-card__title">{{ slot.title }}</text>
            <text class="slot-card__status" :class="{ 'is-done': !!slotLocals[slot.key], 'is-next': !slotLocals[slot.key] && nextPendingSlotKey === slot.key }">
              {{ slotLocals[slot.key] ? "✓ 已核对" : nextPendingSlotKey === slot.key ? "待拍这张" : "待拍摄" }}
            </text>
          </view>
          <view v-if="slot.kind === 'waybill' && (slot.code || slot.sizeLabel || slot.screenshotId)" class="slot-pkg-bar">
            <text v-if="slot.sizeLabel" class="slot-pkg-bar__size">{{ slot.sizeLabel }}</text>
            <text v-if="slot.code" class="slot-pkg-bar__code">取件码 {{ slot.code }}</text>
            <text v-if="slot.screenshotId" class="slot-pkg-bar__shot" @tap.stop="emit('viewScreenshot', slot.screenshotId)">查看本件截图</text>
          </view>
          <text class="slot-card__tip">{{ slot.tip }}</text>

          <view v-if="!slotLocals[slot.key]" class="slot-empty" @tap="takeSlot(slot)">
            <!-- 示意图（纯 CSS 矢量框图，零外链、离线秒显） -->
            <view class="cam-diagram" :class="`cam-diagram--${slot.kind}`">
              <view class="cam-corner cam-corner--tl" />
              <view class="cam-corner cam-corner--tr" />
              <view class="cam-corner cam-corner--bl" />
              <view class="cam-corner cam-corner--br" />
              <template v-if="slot.kind === 'overview'">
                <view class="dia-boxes">
                  <view class="dia-box dia-box--lg"><view class="dia-tape" /></view>
                  <view class="dia-box dia-box--sm"><view class="dia-tape" /></view>
                </view>
                <text class="dia-caption">示意：全部包裹完整入镜</text>
              </template>
              <template v-else>
                <view class="dia-label">
                  <view class="dia-bars"><view /><view /><view /><view /><view /></view>
                  <view class="dia-code-line">取件码 / 单号清晰</view>
                  <view class="dia-meta-line" />
                </view>
                <text class="dia-caption">示意：近拍快递面单文字</text>
              </template>
            </view>
            <view class="slot-shoot-btn"><text>点击拍照</text></view>
          </view>

          <view v-else class="slot-preview-row">
            <view class="slot-thumb-wrap" @tap="previewSlot(slot.key)">
              <image class="slot-thumb" :src="slotLocals[slot.key]" mode="aspectFill" />
              <text class="slot-zoom">放大核对</text>
            </view>
            <view class="slot-preview-ops">
              <text class="slot-ready-text">照片已拍摄，可点击左侧放大确认清晰度</text>
              <button class="parcel-secondary slot-retake" :disabled="disabled || busy" @tap="takeSlot(slot)">重拍这张</button>
            </view>
          </view>
        </view>
      </view>

      <text v-if="slotUploadFailed" class="parcel-note">部分照片未上传成功，网络恢复后可点击下方重试。</text>
      <button
        class="primary-btn cam-cta"
        style="margin-top: 18rpx"
        :disabled="disabled || busy || !allPickupReady"
        @tap="submitPickupPhotos"
      >
        {{
          busy
            ? `正在上传取件照（${uploadProgress.done}/${uploadProgress.total || pickupSlots.length}）…`
            : slotUploadFailed
              ? "重新提交取件照"
              : allPickupReady
                ? `提交全部取件照（${capturedCount}/${pickupSlots.length}），完成取件`
                : `请拍齐全部照片（已拍 ${capturedCount}/${pickupSlots.length} 张）`
        }}
      </button>
    </template>

    <!-- 交付模式：单张交付现场照 -->
    <template v-else>
      <template v-if="!local">
        <button class="primary-btn cam-cta" :disabled="disabled" @tap="take">到达后拍照交付</button>
      </template>
      <template v-else>
        <view class="preview-wrap" @tap="preview">
          <image class="preview" :src="local" mode="aspectFit" />
          <text class="preview-hint">点击放大核对</text>
        </view>
        <text v-if="uploadFailed" class="parcel-note">上传未成功，网络恢复后可以重试。</text>
        <view class="parcel-actions">
          <button class="parcel-secondary" :disabled="disabled || busy" @tap="take">重拍</button>
          <button class="primary-btn" :disabled="disabled || busy" @tap="usePhoto">
            {{ busy ? "上传中…" : uploadFailed ? "重新上传" : "提交照片，确认送达" }}
          </button>
        </view>
      </template>
    </template>

    <view class="cam-links">
      <text class="link-chip" @tap="details = !details">{{ details ? "收起拍照要求" : "查看拍照要求" }}</text>
      <text class="link-chip" @tap="emit('exception')">无法拍照？报异常</text>
    </view>
    <text v-if="details" class="parcel-note">
      {{
        pickup
          ? "取件需至少拍摄 1 张全部包裹全景图 + 每件快递各 1 张面单近照（仅本单收货人与运营可鉴权查看，保护隐私）。包裹破损请及时反馈异常。"
          : "拍清包裹与交接位置/寝室门牌，避开无关人脸与寝室内部；请勿摆拍。"
      }}
    </text>
    <PhotoLightbox :visible="lightboxOpen" :urls="lightboxUrls" :initial-index="lightboxIndex" @close="lightboxOpen = false" />
  </view>
</template>
<style scoped lang="scss">
@import "./parcel.scss";
.cam-embed { margin-top: 18rpx; }
.cam-guide { padding: 14rpx 18rpx; border-radius: 16rpx; background: #f3faf5; border: 1px solid #d5ecdc; margin-bottom: 16rpx; }
.cam-guide__text { font-size: 24rpx; color: $p-deep-mid; line-height: 1.45; font-weight: 600; }
.cam-cta { width: 100%; min-height: 88rpx; font-size: 29rpx; font-weight: 800; }
.slot-list { display: flex; flex-direction: column; gap: 16rpx; }
.slot-card { padding: 18rpx 20rpx; border-radius: 20rpx; background: #fff; border: 2rpx solid #dceae0; }
.slot-card.is-next { border-color: $p-brand; box-shadow: 0 8rpx 20rpx rgba(22, 158, 75, 0.12); }
.slot-card.is-done { border-color: #9ad8b0; background: #f9fdfb; }
.slot-card__head { display: flex; align-items: center; justify-content: space-between; gap: 10rpx; }
.slot-card__title { font-size: 26rpx; font-weight: 800; color: $p-deep; }
.slot-card__status { font-size: 21rpx; font-weight: 700; color: #b45309; background: #fff4e5; padding: 4rpx 14rpx; border-radius: 999rpx; }
.slot-card__status.is-next { color: #fff; background: $p-brand; }
.slot-card__status.is-done { color: $p-brand; background: #e6f7ec; }
.slot-pkg-bar { margin-top: 10rpx; padding: 10rpx 14rpx; border-radius: 12rpx; background: #f2f9f4; border: 1px dashed #a7d9b8; display: flex; align-items: center; gap: 12rpx; flex-wrap: wrap; }
.slot-pkg-bar__size { font-size: 21rpx; font-weight: 700; color: $p-brand; background: #fff; padding: 3rpx 12rpx; border-radius: 999rpx; }
.slot-pkg-bar__code { font-size: 28rpx; font-weight: 800; color: $p-deep; letter-spacing: 2rpx; font-variant-numeric: tabular-nums; flex: 1; }
.slot-pkg-bar__shot { font-size: 21rpx; font-weight: 700; color: $p-brand; background: #fff; border: 1px solid #b8e0c7; padding: 4rpx 14rpx; border-radius: 999rpx; }
.slot-card__tip { display: block; margin-top: 6rpx; font-size: 22rpx; color: $p-sub; line-height: 1.4; }
.slot-empty { margin-top: 14rpx; display: flex; align-items: center; gap: 16rpx; padding: 16rpx; border-radius: 16rpx; background: #f5f9f6; border: 2rpx dashed #b7d9c3; }
.cam-diagram { position: relative; flex: 1; min-height: 132rpx; padding: 16rpx 18rpx; border-radius: 14rpx; background: #fff; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8rpx; box-sizing: border-box; }
.cam-corner { position: absolute; width: 16rpx; height: 16rpx; border-color: $p-brand; border-style: solid; }
.cam-corner--tl { top: 8rpx; left: 8rpx; border-width: 4rpx 0 0 4rpx; border-radius: 4rpx 0 0 0; }
.cam-corner--tr { top: 8rpx; right: 8rpx; border-width: 4rpx 4rpx 0 0; border-radius: 0 4rpx 0 0; }
.cam-corner--bl { bottom: 8rpx; left: 8rpx; border-width: 0 0 4rpx 4rpx; border-radius: 0 0 0 4rpx; }
.cam-corner--br { bottom: 8rpx; right: 8rpx; border-width: 0 4rpx 4rpx 0; border-radius: 0 0 4rpx 0; }
.dia-boxes { display: flex; align-items: flex-end; gap: 10rpx; }
.dia-box { position: relative; border-radius: 8rpx; border: 3rpx solid #c48f56; background: #f7e6ce; }
.dia-box--lg { width: 64rpx; height: 50rpx; }
.dia-box--sm { width: 44rpx; height: 36rpx; }
.dia-tape { position: absolute; top: 0; left: 50%; transform: translateX(-50%); width: 16rpx; height: 14rpx; background: #d6a46c; }
.dia-label { width: 156rpx; padding: 8rpx 10rpx; border-radius: 8rpx; border: 2rpx solid #cbd5e1; background: #f8fafc; display: flex; flex-direction: column; gap: 5rpx; box-sizing: border-box; }
.dia-bars { display: flex; gap: 4rpx; height: 14rpx; align-items: stretch; }
.dia-bars view { flex: 1; background: #334155; border-radius: 2rpx; }
.dia-code-line { font-size: 17rpx; font-weight: 800; color: $p-brand; text-align: center; background: #e8f7ee; border-radius: 4rpx; padding: 2rpx 4rpx; }
.dia-meta-line { height: 6rpx; width: 70%; background: #cbd5e1; border-radius: 3rpx; }
.dia-caption { font-size: 19rpx; color: $p-sub; font-weight: 600; }
.slot-shoot-btn { flex: none; padding: 0 24rpx; height: 68rpx; line-height: 68rpx; border-radius: 999rpx; background: $p-brand; color: #fff; font-size: 24rpx; font-weight: 800; white-space: nowrap; }
.slot-preview-row { margin-top: 14rpx; display: flex; align-items: center; gap: 16rpx; }
.slot-thumb-wrap { position: relative; width: 140rpx; height: 140rpx; border-radius: 14rpx; overflow: hidden; flex: none; background: #edf3ee; }
.slot-thumb { width: 100%; height: 100%; display: block; }
.slot-zoom { position: absolute; left: 0; right: 0; bottom: 0; text-align: center; font-size: 18rpx; font-weight: 700; color: #fff; background: rgba(15, 23, 42, 0.6); padding: 3rpx 0; }
.slot-preview-ops { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 10rpx; }
.slot-ready-text { font-size: 22rpx; color: $p-sub; line-height: 1.4; }
.slot-retake { min-height: 58rpx; padding: 0 24rpx; font-size: 23rpx; }
.preview-wrap { position: relative; margin-bottom: 8rpx; }
.preview { width: 100%; height: 280rpx; border-radius: 18rpx; overflow: hidden; background: #f2f5f3; display: block; }
.preview-hint { position: absolute; right: 14rpx; bottom: 14rpx; padding: 6rpx 14rpx; border-radius: 999rpx; background: rgba(15, 23, 42, 0.62); color: #fff; font-size: 20rpx; font-weight: 700; }
.cam-links { display: flex; align-items: center; justify-content: space-between; margin-top: 16rpx; }
.link-chip { color: $p-brand; font-size: 23rpx; font-weight: 600; }
</style>
