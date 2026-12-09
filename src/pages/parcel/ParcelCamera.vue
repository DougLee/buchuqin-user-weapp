<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { choosePhoto, uploadParcelPhoto } from "./media";
import { toast } from "./ui";
import type { ParcelMode } from "../../api/parcel";
const props = defineProps<{
  orderId: string;
  stage: "pickup" | "delivery";
  mode: ParcelMode;
  disabled: boolean;
  embedded?: boolean;
}>();
const emit = defineEmits<{
  (e: "ready", id: string): void;
  (e: "exception"): void;
}>();
const local = ref("");
const remote = ref("");
const busy = ref(false);
const details = ref(false);
const uploadFailed = ref(false);
const pickup = computed(() => props.stage === "pickup");
const prompt = computed(() =>
  pickup.value
    ? "拍清整个包裹和封口，避开面单隐私"
    : props.mode === "room"
      ? "拍清包裹和寝室门牌，避开人脸与寝室内部"
      : "拍清包裹和楼下交接点，避开人脸与面单",
);
const ctaText = computed(() => (pickup.value ? "拍照完成取件" : "到达后拍照交付"));
const submitText = computed(() =>
  busy.value ? "上传中…" : uploadFailed.value ? "重新上传" : pickup.value ? "提交照片，完成取件" : "提交照片，确认送达",
);
const identity = () => `${String(uni.getStorageSync("token") || "")}:${props.orderId}:${props.stage}`;
let capturedFor = "";
watch(
  () => [props.orderId, props.stage],
  () => {
    local.value = "";
    remote.value = "";
    uploadFailed.value = false;
  },
);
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
  uni.previewImage({ urls: [local.value], current: local.value });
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
    <template v-if="!local">
      <button class="primary-btn cam-cta" :disabled="disabled" @tap="take">
        {{ ctaText }}
      </button>
    </template>
    <template v-else>
      <view class="preview-wrap" @tap="preview">
        <image class="preview" :src="local" mode="aspectFit" />
        <text class="preview-hint">点击放大核对</text>
      </view>
      <text v-if="uploadFailed" class="parcel-note">上传未成功，网络恢复后可以重试。</text>
      <view class="parcel-actions">
        <button class="parcel-secondary" :disabled="disabled || busy" @tap="take">重拍</button>
        <button class="primary-btn" :disabled="disabled || busy" @tap="usePhoto">{{ submitText }}</button>
      </view>
    </template>
    <view class="cam-links">
      <text class="link-chip" @tap="details = !details">{{ details ? "收起拍照要求" : "查看拍照要求" }}</text>
      <text class="link-chip" @tap="emit('exception')">无法拍照？报异常</text>
    </view>
    <text v-if="details" class="parcel-note">
      每单单独拍摄，避开姓名、电话、取件码、面单条码和其他个人信息。包裹破损先拍整体再拍近照交运营核实；已交付请勿摆拍。
    </text>
  </view>
</template>
<style scoped lang="scss">
@import "./parcel.scss";
.cam-embed { margin-top: 18rpx; }
.cam-guide { padding: 14rpx 18rpx; border-radius: 16rpx; background: #f3faf5; border: 1px solid #d5ecdc; margin-bottom: 16rpx; }
.cam-guide__text { font-size: 24rpx; color: $p-deep-mid; line-height: 1.45; font-weight: 600; }
.cam-cta { width: 100%; min-height: 88rpx; font-size: 30rpx; font-weight: 800; }
.preview-wrap { position: relative; margin-bottom: 8rpx; }
.preview { width: 100%; height: 280rpx; border-radius: 18rpx; overflow: hidden; background: #f2f5f3; display: block; }
.preview-hint { position: absolute; right: 14rpx; bottom: 14rpx; padding: 6rpx 14rpx; border-radius: 999rpx; background: rgba(15, 23, 42, 0.62); color: #fff; font-size: 20rpx; font-weight: 700; }
.cam-links { display: flex; align-items: center; justify-content: space-between; margin-top: 16rpx; }
.link-chip { color: $p-brand; font-size: 23rpx; font-weight: 600; }
</style>
