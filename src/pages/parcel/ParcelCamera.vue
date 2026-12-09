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
}>();
const emit = defineEmits<{
  (e: "ready", id: string): void;
  (e: "exception"): void;
}>();
const local = ref(""),
  remote = ref(""),
  busy = ref(false),
  details = ref(false),
  uploadFailed = ref(false);
const pickup = computed(() => props.stage === "pickup");
const prompt = computed(() =>
  pickup.value
    ? "拍清整个包裹和封口"
    : props.mode === "room"
      ? "拍清包裹和寝室门牌"
      : "拍清包裹和楼下交接点",
);
const identity = () =>
  String(uni.getStorageSync("token") || "") +
  ":" +
  props.orderId +
  ":" +
  props.stage;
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
  } catch {
    /* Cancellation keeps the previous preview. */
  }
}
function preview() {
  if (!local.value) return;
  uni.previewImage({ urls: [local.value], current: local.value });
}
async function usePhoto() {
  if (
    !local.value ||
    busy.value ||
    props.disabled ||
    capturedFor !== identity()
  )
    return;
  busy.value = true;
  uploadFailed.value = false;
  try {
    remote.value =
      remote.value ||
      (await uploadParcelPhoto(props.orderId, local.value, props.stage));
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
  <view class="parcel-card">
    <view class="parcel-card-title">
      <text class="parcel-title">{{ pickup ? "取件拍照" : "交付拍照" }}</text>
    </view>
    <text class="parcel-line">{{ prompt }}</text>
    <template v-if="!local">
      <view
        class="sample"
        aria-label="合格构图示例：画面内有完整包裹，避开面单"
      >
        <view v-if="!pickup" class="location-sign">
          {{ mode === "room" ? "门牌" : "交接点" }}
        </view>
        <view class="sample-box">
          <view class="box-top" />
          <view class="box-front" />
          <view class="box-side" />
          <view class="sample-tape" />
        </view>
        <text class="sample-caption">合格构图示意</text>
      </view>
      <text class="parcel-note">
        {{
          pickup
            ? "避开面单隐私；发现破损先报异常。"
            : "避开人脸、面单和寝室内部，拍照后请当面交付。"
        }}
      </text>
      <button class="p-btn-primary" :disabled="disabled" @tap="take">
        现场拍照
      </button>
    </template>
    <template v-else>
      <view class="preview-wrap" @tap="preview">
        <image class="preview" :src="local" mode="aspectFit" />
        <text class="preview-hint">点击图片可放大核对</text>
      </view>
      <text class="parcel-note">包裹完整、画面清晰、未露隐私</text>
      <text v-if="uploadFailed" class="parcel-note">
        上传未成功，网络恢复后可以重试。
      </text>
      <view class="parcel-actions">
        <button
          class="p-btn-secondary"
          :disabled="disabled || busy"
          @tap="take"
        >
          重拍
        </button>
        <button
          class="p-btn-primary"
          :disabled="disabled || busy"
          @tap="usePhoto"
        >
          {{ busy ? "上传中…" : uploadFailed ? "重新上传" : "使用照片" }}
        </button>
      </view>
    </template>
    <text v-if="!pickup" class="parcel-note">
      照片不代表签收，请实际交付后让消费者确认收货或提供收货码。
    </text>
    <view class="parcel-row">
      <text class="link-chip" @tap="details = !details">查看拍照要求</text>
      <text class="link-chip" @tap="emit('exception')">无法拍照？报异常</text>
    </view>
    <text v-if="details" class="parcel-note">
      每单单独拍摄，避开姓名、电话、取件码、面单条码和其他个人信息。包裹破损先拍整体再拍近照，交运营核实。已经交付请勿重新摆拍。
    </text>
  </view>
</template>
<style scoped lang="scss">
@import "./parcel.scss";
.preview-wrap {
  position: relative;
}
.preview-hint {
  position: absolute;
  right: 14rpx;
  bottom: 14rpx;
  padding: 6rpx 14rpx;
  border-radius: 999rpx;
  background: rgba(15, 23, 42, 0.62);
  color: #ffffff;
  font-size: 20rpx;
  font-weight: 700;
}
.preview,
.sample {
  width: 100%;
  height: 300rpx;
  border-radius: 20rpx;
  overflow: hidden;
  background: #eff1ea;
  display: block;
}
.sample {
  position: relative;
  background: linear-gradient(
    180deg,
    #e6ecea 0%,
    #e6ecea 61%,
    #d1d8cf 61%,
    #d1d8cf 100%
  );
}
.sample-box {
  position: absolute;
  left: 28%;
  top: 23%;
  width: 44%;
  height: 57%;
}
.box-top,
.box-front,
.box-side,
.sample-tape {
  position: absolute;
  inset: 0;
}
.box-top {
  background: #ddbd8b;
  clip-path: polygon(0% 26%, 62% 4%, 100% 21%, 40% 46%);
}
.box-front {
  background: #bd925b;
  clip-path: polygon(0% 26%, 40% 46%, 40% 96%, 0% 76%);
}
.box-side {
  background: #a77d47;
  clip-path: polygon(40% 46%, 100% 21%, 100% 70%, 40% 96%);
}
.sample-tape {
  background: #e7ce99;
  clip-path: polygon(20% 19%, 27% 17%, 66% 35%, 66% 54%, 60% 57%, 60% 37%);
}
.sample-caption,
.location-sign {
  position: absolute;
  padding: 4rpx 12rpx;
  border-radius: 8rpx;
  background: #ffffffdd;
  color: #38463c;
  font-size: 21rpx;
}
.sample-caption {
  left: 14rpx;
  bottom: 12rpx;
}
.location-sign {
  right: 12%;
  top: 10%;
  border: 1px solid #a1b4aa;
}
</style>
