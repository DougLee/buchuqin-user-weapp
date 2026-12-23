<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import { choosePhoto, removeTempFile, uploadParcelPhoto } from "./media";
import LiveCameraOverlay from "../../components/LiveCameraOverlay.vue";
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
  packageIndex: number;
  title: string;
  caption: string;
}

interface PackageGroup {
  index: number;
  code: string;
  sizeLabel: string;
  screenshotId: string;
  waybill: SlotSpec;
  overview: SlotSpec;
}

const pickup = computed(() => props.stage === "pickup");
const pkgList = computed<ParcelPackageItem[]>(() =>
  props.packages && props.packages.length ? props.packages : [{ code: "", size: "small" }],
);

// 每件包裹独立拍摄 1 张面单照 + 1 张全景照（不再要求全部快递合拍一张）
const packageGroups = computed<PackageGroup[]>(() =>
  pkgList.value.map((pkg, idx) => ({
    index: idx,
    code: pkg.code || "",
    sizeLabel: sizeLabels[pkg.size] || "",
    screenshotId: pkg.screenshotId || "",
    waybill: {
      key: `waybill-${idx}`,
      kind: "waybill",
      packageIndex: idx,
      title: "面单照（必拍）",
      caption: "近拍面单单号清晰",
    },
    overview: {
      key: `overview-${idx}`,
      kind: "overview",
      packageIndex: idx,
      title: "全景照（必拍）",
      caption: "拍清该件外箱完好",
    },
  })),
);

const pickupSlots = computed<SlotSpec[]>(() =>
  packageGroups.value.flatMap((g) => [g.waybill, g.overview]),
);

const slotLocals = reactive<Record<string, string>>({});
const slotRemotes = reactive<Record<string, string>>({});
const slotState = reactive<Record<string, "" | "uploading" | "done" | "error">>({});
const slotTasks = new Map<string, Promise<string | null>>();
const slotSeq = new Map<string, number>();
const slotUploadFailed = ref(false);
const slotErrorMsg = ref("");
const uploadProgress = reactive({ done: 0, total: 0 });

const local = ref("");
const remote = ref("");
const deliveryState = ref<"" | "uploading" | "done" | "error">("");
let deliveryTask: Promise<string | null> | null = null;
let deliverySeq = 0;
const busy = ref(false);
const details = ref(false);
const uploadFailed = ref(false);
const deliveryErrorMsg = ref("");
const lightboxOpen = ref(false);
const lightboxUrls = ref<string[]>([]);
const lightboxIndex = ref(0);
const liveCamOpen = ref(false);
const liveCamTitle = ref("");
const liveCamHint = ref("");
const liveCamBanner = ref("");
const liveCamDoneLabel = ref("");
let liveCamBannerTimer: ReturnType<typeof setTimeout> | undefined;
let liveCamTarget: { kind: "slot"; slot: SlotSpec } | { kind: "delivery" } | null = null;
const supportsInAppCamera = typeof uni.createCameraContext === "function";

const prompt = computed(() => {
  if (pickup.value) {
    return pkgList.value.length > 1
      ? `共 ${pkgList.value.length} 件包裹：每件各拍 1 张面单照 + 1 张全景照（总计 ${pkgList.value.length * 2} 张）`
      : "请为本件快递拍摄 1 张面单近照 + 1 张包裹全景照（共 2 张）";
  }
  const countTip = pkgList.value.length > 1 ? `请确保全部 ${pkgList.value.length} 件包裹入镜，` : "";
  return props.mode === "room"
    ? `${countTip}拍清包裹和寝室门牌，避开人脸与寝室内部`
    : `${countTip}拍清包裹和楼下交接点，避开人脸与面单`;
});
const capturedCount = computed(() => pickupSlots.value.filter((s) => !!slotLocals[s.key]).length);
const allPickupReady = computed(() => capturedCount.value === pickupSlots.value.length);

const identity = () => `${String(uni.getStorageSync("token") || "")}:${props.orderId}:${props.stage}`;
let capturedFor = "";

function clearCamBanner() {
  if (liveCamBannerTimer !== undefined) {
    clearTimeout(liveCamBannerTimer);
    liveCamBannerTimer = undefined;
  }
  liveCamBanner.value = "";
}

function flashCamBanner(msg: string) {
  clearCamBanner();
  liveCamBanner.value = msg;
  liveCamBannerTimer = setTimeout(() => {
    liveCamBanner.value = "";
    liveCamBannerTimer = undefined;
  }, 1800);
}

function resetAll() {
  local.value = "";
  remote.value = "";
  deliveryState.value = "";
  deliveryTask = null;
  deliverySeq++;
  uploadFailed.value = false;
  deliveryErrorMsg.value = "";
  slotUploadFailed.value = false;
  slotErrorMsg.value = "";
  liveCamOpen.value = false;
  liveCamDoneLabel.value = "";
  clearCamBanner();
  liveCamTarget = null;
  slotTasks.clear();
  slotSeq.clear();
  for (const k of Object.keys(slotLocals)) delete slotLocals[k];
  for (const k of Object.keys(slotRemotes)) delete slotRemotes[k];
  for (const k of Object.keys(slotState)) delete slotState[k];
}
watch(() => [props.orderId, props.stage], resetAll);

function preuploadSlot(key: string, path: string, expectedId: string) {
  const seq = (slotSeq.get(key) || 0) + 1;
  slotSeq.set(key, seq);
  slotState[key] = "uploading";
  const task = uploadParcelPhoto(props.orderId, path, "pickup")
    .then((uploadedId) => {
      if (slotSeq.get(key) === seq && capturedFor === expectedId && slotLocals[key] === path) {
        slotRemotes[key] = uploadedId;
        slotState[key] = "done";
        return uploadedId;
      }
      return null;
    })
    .catch(() => {
      if (slotSeq.get(key) === seq && slotLocals[key] === path) {
        slotState[key] = "error";
      }
      return null;
    })
    .finally(() => {
      if (slotSeq.get(key) === seq) slotTasks.delete(key);
    });
  slotTasks.set(key, task);
}

function preuploadDelivery(path: string, expectedId: string) {
  const seq = ++deliverySeq;
  deliveryState.value = "uploading";
  const task = uploadParcelPhoto(props.orderId, path, props.stage)
    .then((uploadedId) => {
      if (deliverySeq === seq && capturedFor === expectedId && local.value === path) {
        remote.value = uploadedId;
        deliveryState.value = "done";
        return uploadedId;
      }
      return null;
    })
    .catch(() => {
      if (deliverySeq === seq && local.value === path) {
        deliveryState.value = "error";
      }
      return null;
    })
    .finally(() => {
      if (deliverySeq === seq) deliveryTask = null;
    });
  deliveryTask = task;
}

function applyCapturedPath(path: string) {
  if (!path || !liveCamTarget) return;
  if (liveCamTarget.kind === "slot") {
    const key = liveCamTarget.slot.key;
    if (slotLocals[key] && slotLocals[key] !== path) removeTempFile(slotLocals[key]);
    slotLocals[key] = path;
    delete slotRemotes[key];
    capturedFor = identity();
    slotUploadFailed.value = false;
    slotErrorMsg.value = "";
    preuploadSlot(key, path, capturedFor);
  } else {
    if (local.value && local.value !== path) removeTempFile(local.value);
    local.value = path;
    capturedFor = identity();
    remote.value = "";
    uploadFailed.value = false;
    deliveryErrorMsg.value = "";
    preuploadDelivery(path, capturedFor);
  }
}

async function openSystemCameraFallback() {
  const target = liveCamTarget;
  liveCamOpen.value = false;
  if (!target) return;
  try {
    const path = await choosePhoto(true);
    if (path) {
      liveCamTarget = target;
      applyCapturedPath(path);
    }
  } catch {}
  liveCamTarget = null;
}

function formatSlotCamTitle(slot: SlotSpec) {
  const prefix = pkgList.value.length > 1 ? `包裹 #${slot.packageIndex + 1} · ` : "";
  return `${prefix}${slot.title.replace("（必拍）", "")}`;
}

function onLiveCaptured(path: string) {
  const prevTarget = liveCamTarget;
  applyCapturedPath(path);
  // 取件连拍优化：拍完面单照后若还有未拍槽位（如紧接着的全景照），不销毁重建原生 <camera>，0ms 无缝切到下一张！
  if (prevTarget?.kind === "slot") {
    const slots = pickupSlots.value;
    const prevIdx = slots.findIndex((s) => s.key === prevTarget.slot.key);
    const nextMissing =
      slots.slice(prevIdx + 1).find((s) => !slotLocals[s.key]) ||
      slots.find((s) => !slotLocals[s.key]);
    if (nextMissing) {
      liveCamTarget = { kind: "slot", slot: nextMissing };
      liveCamTitle.value = formatSlotCamTitle(nextMissing);
      liveCamHint.value = nextMissing.caption;
      liveCamDoneLabel.value = `完成(${capturedCount.value}/${slots.length})`;
      flashCamBanner(`✓ ${prevTarget.slot.title.replace("（必拍）", "")}已拍，请继续拍${nextMissing.title.replace("（必拍）", "")}`);
      return;
    }
  }
  liveCamOpen.value = false;
  liveCamDoneLabel.value = "";
  clearCamBanner();
  liveCamTarget = null;
}

function closeLiveCamera() {
  liveCamOpen.value = false;
  liveCamDoneLabel.value = "";
  clearCamBanner();
  liveCamTarget = null;
}

async function takeSlot(slot: SlotSpec) {
  if (busy.value || props.disabled) return;
  liveCamTarget = { kind: "slot", slot };
  if (supportsInAppCamera) {
    clearCamBanner();
    liveCamTitle.value = formatSlotCamTitle(slot);
    liveCamHint.value = slot.caption;
    liveCamDoneLabel.value = capturedCount.value > 0 ? `完成(${capturedCount.value}/${pickupSlots.value.length})` : "";
    liveCamOpen.value = true;
    return;
  }
  await openSystemCameraFallback();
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
  slotErrorMsg.value = "";
  const slots = pickupSlots.value;
  uploadProgress.done = slots.filter((s) => !!slotRemotes[s.key]).length;
  uploadProgress.total = slots.length;
  try {
    const result: PickupPhotoItem[] = [];
    // 先等待正在后台预上传的任务，未成功或尚未上传的再逐张补传
    for (const slot of slots) {
      const localPath = slotLocals[slot.key];
      if (!localPath) throw new Error(`请先拍摄${slot.title}`);
      let uploadedId = slotRemotes[slot.key];
      if (!uploadedId) {
        const pending = slotTasks.get(slot.key);
        if (pending) {
          const pre = await pending;
          if (pre) {
            uploadedId = pre;
            uploadProgress.done = slots.filter((s) => !!slotRemotes[s.key]).length;
          }
        }
      }
      if (!uploadedId) {
        slotState[slot.key] = "uploading";
        uploadedId = await uploadParcelPhoto(props.orderId, localPath, "pickup");
        slotRemotes[slot.key] = uploadedId;
        slotState[slot.key] = "done";
        uploadProgress.done++;
      }
      result.push({
        kind: slot.kind,
        photoId: uploadedId,
        packageIndex: slot.packageIndex,
      });
    }
    if (capturedFor === identity()) {
      for (const slot of slots) removeTempFile(slotLocals[slot.key]);
      emit("readyMulti", result);
    }
  } catch (e) {
    slotUploadFailed.value = true;
    slotErrorMsg.value = (e as Error)?.message || "部分照片未上传成功，网络恢复后可点击下方重试。";
    toast(slotErrorMsg.value);
  } finally {
    busy.value = false;
  }
}

async function take() {
  if (busy.value) return;
  liveCamTarget = { kind: "delivery" };
  if (supportsInAppCamera) {
    clearCamBanner();
    liveCamTitle.value = "拍照交付";
    liveCamHint.value = prompt.value;
    liveCamDoneLabel.value = "";
    liveCamOpen.value = true;
    return;
  }
  await openSystemCameraFallback();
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
  deliveryErrorMsg.value = "";
  try {
    if (!remote.value && deliveryTask) {
      const pre = await deliveryTask;
      if (pre) remote.value = pre;
    }
    if (!remote.value) {
      deliveryState.value = "uploading";
      remote.value = await uploadParcelPhoto(props.orderId, local.value, props.stage);
      deliveryState.value = "done";
    }
    if (capturedFor === identity()) {
      removeTempFile(local.value);
      emit("ready", remote.value);
    }
  } catch (e) {
    deliveryState.value = "error";
    uploadFailed.value = true;
    deliveryErrorMsg.value = (e as Error)?.message || "上传未成功，网络恢复后可以重试。";
    toast(deliveryErrorMsg.value);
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

    <!-- 取件模式：每件包裹独立拍 1 张面单照 + 1 张全景照 -->
    <template v-if="pickup">
      <view class="pkg-group-list">
        <view
          v-for="group in packageGroups"
          :key="group.index"
          class="pkg-group"
          :class="{ 'is-done': !!slotLocals[group.waybill.key] && !!slotLocals[group.overview.key] }"
        >
          <view class="pkg-group__head">
            <view class="pkg-group__left">
              <view class="pkg-group__idx"><text>{{ group.index + 1 }}</text></view>
              <text class="pkg-group__title">{{ packageGroups.length > 1 ? `包裹 #${group.index + 1}` : "本单包裹" }}</text>
              <text v-if="group.sizeLabel" class="pkg-group__size">{{ group.sizeLabel }}</text>
            </view>
            <text
              class="pkg-group__badge"
              :class="{ 'is-done': !!slotLocals[group.waybill.key] && !!slotLocals[group.overview.key] }"
            >
              {{ (slotLocals[group.waybill.key] ? 1 : 0) + (slotLocals[group.overview.key] ? 1 : 0) }}/2 张
            </text>
          </view>

          <view v-if="group.code || group.screenshotId" class="slot-pkg-bar">
            <text v-if="group.code" class="slot-pkg-bar__code">取件码 {{ group.code }}</text>
            <text v-else class="slot-pkg-bar__code">请核对截图取件</text>
            <text v-if="group.screenshotId" class="slot-pkg-bar__shot" @tap.stop="emit('viewScreenshot', group.screenshotId)">查看本件截图</text>
          </view>

          <view class="pkg-dual-grid">
            <view v-for="slot in [group.waybill, group.overview]" :key="slot.key" class="dual-slot">
              <view class="dual-slot__head">
                <text class="dual-slot__title">{{ slot.title }}</text>
                <text v-if="slotLocals[slot.key]" class="dual-slot__ok">✓</text>
              </view>

              <view v-if="!slotLocals[slot.key]" class="dual-slot__empty" @tap="takeSlot(slot)">
                <view class="cam-mini-dia">
                  <template v-if="slot.kind === 'overview'">
                    <view class="dia-box dia-box--lg"><view class="dia-tape" /></view>
                  </template>
                  <template v-else>
                    <view class="dia-label">
                      <view class="dia-bars"><view /><view /><view /><view /></view>
                      <view class="dia-code-line">面单清晰</view>
                    </view>
                  </template>
                </view>
                <text class="dual-slot__cap">{{ slot.caption }}</text>
                <view class="dual-slot__btn"><text>点击拍照</text></view>
              </view>

              <view v-else class="dual-slot__filled">
                <view class="dual-slot__thumb-wrap" @tap="previewSlot(slot.key)">
                  <image class="dual-slot__thumb" :src="slotLocals[slot.key]" mode="aspectFill" />
                  <text class="slot-zoom">{{
                    slotState[slot.key] === "uploading"
                      ? "上传中…"
                      : slotState[slot.key] === "done"
                        ? "✓ 已传 · 核对"
                        : "放大核对"
                  }}</text>
                </view>
                <button class="parcel-secondary dual-slot__retake" :disabled="disabled || busy" @tap="takeSlot(slot)">重拍</button>
              </view>
            </view>
          </view>
        </view>
      </view>

      <text v-if="slotUploadFailed" class="parcel-note">{{ slotErrorMsg || "部分照片未上传成功，网络恢复后可点击下方重试。" }}</text>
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
                : `请拍齐每件面单与全景照（已拍 ${capturedCount}/${pickupSlots.length} 张）`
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
          <text class="preview-hint">{{
            deliveryState === "uploading"
              ? "后台上传中…"
              : deliveryState === "done"
                ? "✓ 已上传 · 点击核对"
                : "点击放大核对"
          }}</text>
        </view>
        <text v-if="uploadFailed" class="parcel-note">{{ deliveryErrorMsg || "上传未成功，网络恢复后可以重试。" }}</text>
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
          ? "每件快递需各拍 1 张面单近照 + 1 张该件全景照（仅本单收货人与运营可鉴权查看，保护隐私）。包裹破损请及时反馈异常。"
          : "拍清包裹与交接位置/寝室门牌，避开无关人脸与寝室内部；请勿摆拍。"
      }}
    </text>
    <PhotoLightbox :visible="lightboxOpen" :urls="lightboxUrls" :initial-index="lightboxIndex" @close="lightboxOpen = false" />
    <LiveCameraOverlay
      :visible="liveCamOpen"
      :title="liveCamTitle"
      :hint="liveCamHint"
      :done-label="liveCamDoneLabel"
      :status-banner="liveCamBanner"
      @capture="onLiveCaptured"
      @fallback="openSystemCameraFallback"
      @close="closeLiveCamera"
    />
  </view>
</template>
<style scoped lang="scss">
@import "./parcel.scss";
.cam-embed { margin-top: 18rpx; }
.cam-guide { padding: 14rpx 18rpx; border-radius: 16rpx; background: #f3faf5; border: 1px solid #d5ecdc; margin-bottom: 16rpx; }
.cam-guide__text { font-size: 24rpx; color: $p-deep-mid; line-height: 1.45; font-weight: 600; }
.cam-cta { width: 100%; min-height: 88rpx; font-size: 28rpx; font-weight: 800; }
.pkg-group-list { display: flex; flex-direction: column; gap: 18rpx; }
.pkg-group { padding: 20rpx; border-radius: 22rpx; background: #fff; border: 2rpx solid #dceae0; }
.pkg-group.is-done { border-color: #7cc99a; background: #f9fdfb; }
.pkg-group__head { display: flex; align-items: center; justify-content: space-between; gap: 10rpx; }
.pkg-group__left { display: flex; align-items: center; gap: 10rpx; }
.pkg-group__idx { width: 42rpx; height: 42rpx; border-radius: 12rpx; background: $p-brand; color: #fff; font-size: 23rpx; font-weight: 800; display: flex; align-items: center; justify-content: center; }
.pkg-group__title { font-size: 27rpx; font-weight: 800; color: $p-deep; }
.pkg-group__size { font-size: 21rpx; font-weight: 700; color: $p-brand; background: #e8f7ee; padding: 3rpx 12rpx; border-radius: 999rpx; }
.pkg-group__badge { font-size: 21rpx; font-weight: 700; color: #b45309; background: #fff4e5; padding: 4rpx 14rpx; border-radius: 999rpx; }
.pkg-group__badge.is-done { color: $p-brand; background: #e6f7ec; }
.slot-pkg-bar { margin-top: 12rpx; padding: 12rpx 14rpx; border-radius: 14rpx; background: #f2f9f4; border: 1px dashed #a7d9b8; display: flex; align-items: center; justify-content: space-between; gap: 12rpx; flex-wrap: wrap; }
.slot-pkg-bar__code { font-size: 28rpx; font-weight: 800; color: $p-deep; letter-spacing: 2rpx; font-variant-numeric: tabular-nums; flex: 1; }
.slot-pkg-bar__shot { font-size: 21rpx; font-weight: 700; color: $p-brand; background: #fff; border: 1px solid #b8e0c7; padding: 4rpx 14rpx; border-radius: 999rpx; }
.pkg-dual-grid { margin-top: 14rpx; display: grid; grid-template-columns: repeat(2, 1fr); gap: 14rpx; }
.dual-slot { padding: 14rpx; border-radius: 16rpx; background: #f6faf7; border: 1px solid #dfebe3; display: flex; flex-direction: column; gap: 10rpx; }
.dual-slot__head { display: flex; align-items: center; justify-content: space-between; }
.dual-slot__title { font-size: 23rpx; font-weight: 800; color: $p-deep; }
.dual-slot__ok { font-size: 22rpx; font-weight: 900; color: $p-brand; }
.dual-slot__empty { display: flex; flex-direction: column; align-items: center; gap: 10rpx; padding: 14rpx 8rpx; border-radius: 14rpx; background: #fff; border: 2rpx dashed #b7d9c3; }
.cam-mini-dia { height: 74rpx; display: flex; align-items: center; justify-content: center; }
.dia-box { position: relative; border-radius: 8rpx; border: 3rpx solid #c48f56; background: #f7e6ce; }
.dia-box--lg { width: 64rpx; height: 50rpx; }
.dia-tape { position: absolute; top: 0; left: 50%; transform: translateX(-50%); width: 16rpx; height: 14rpx; background: #d6a46c; }
.dia-label { width: 120rpx; padding: 8rpx; border-radius: 8rpx; border: 2rpx solid #cbd5e1; background: #f8fafc; display: flex; flex-direction: column; gap: 5rpx; box-sizing: border-box; }
.dia-bars { display: flex; gap: 4rpx; height: 12rpx; }
.dia-bars view { flex: 1; background: #334155; border-radius: 2rpx; }
.dia-code-line { font-size: 16rpx; font-weight: 800; color: $p-brand; text-align: center; background: #e8f7ee; border-radius: 4rpx; padding: 2rpx 0; }
.dual-slot__cap { font-size: 19rpx; color: $p-sub; text-align: center; }
.dual-slot__btn { padding: 0 22rpx; height: 52rpx; line-height: 52rpx; border-radius: 999rpx; background: $p-brand; color: #fff; font-size: 22rpx; font-weight: 800; }
.dual-slot__filled { display: flex; flex-direction: column; gap: 10rpx; }
.dual-slot__thumb-wrap { position: relative; width: 100%; height: 160rpx; border-radius: 12rpx; overflow: hidden; background: #edf3ee; }
.dual-slot__thumb { width: 100%; height: 100%; display: block; }
.slot-zoom { position: absolute; left: 0; right: 0; bottom: 0; text-align: center; font-size: 18rpx; font-weight: 700; color: #fff; background: rgba(15, 23, 42, 0.6); padding: 3rpx 0; }
.dual-slot__retake { width: 100%; min-height: 54rpx; padding: 0; font-size: 22rpx; margin: 0; }
.preview-wrap { position: relative; margin-bottom: 8rpx; }
.preview { width: 100%; height: 280rpx; border-radius: 18rpx; overflow: hidden; background: #f2f5f3; display: block; }
.preview-hint { position: absolute; right: 14rpx; bottom: 14rpx; padding: 6rpx 14rpx; border-radius: 999rpx; background: rgba(15, 23, 42, 0.62); color: #fff; font-size: 20rpx; font-weight: 700; }
.cam-links { display: flex; align-items: center; justify-content: space-between; margin-top: 16rpx; }
.link-chip { color: $p-brand; font-size: 23rpx; font-weight: 600; }
</style>
