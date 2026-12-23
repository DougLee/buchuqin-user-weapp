<script setup lang="ts">
import { computed, defineComponent, h, ref } from 'vue';
import { uploadImage } from '../api/request';
import LiveCameraOverlay from './LiveCameraOverlay.vue';

const props = withDefaults(defineProps<{ modelValue: string[]; max?: number; disabled?: boolean; label?: string }>(), { max: 3, disabled: false, label: '拍照 / 上传' });
const emit = defineEmits<{
  (e: 'update:modelValue', value: string[]): void;
  (e: 'busy', value: boolean): void;
  (e: 'camera-open', value: boolean): void;
}>();

const busy = ref(false);
const camOpen = ref(false);
const camBanner = ref('');
let camBannerTimer: ReturnType<typeof setTimeout> | undefined;
let activeUploads = 0;
const pendingShots = ref(0);

const totalCount = computed(() => Math.min(props.max, props.modelValue.length + pendingShots.value));
const remaining = computed(() => Math.max(0, props.max - totalCount.value));
const camTitle = computed(() => `拍摄问题凭证（${totalCount.value}/${props.max}）`);
const camDoneLabel = computed(() => (totalCount.value > 0 ? `完成(${totalCount.value})` : ''));

function setCamOpen(open: boolean) {
  camOpen.value = open;
  emit('camera-open', open);
  if (!open) {
    if (camBannerTimer !== undefined) {
      clearTimeout(camBannerTimer);
      camBannerTimer = undefined;
    }
    camBanner.value = '';
  }
}

function flashBanner(msg: string) {
  if (camBannerTimer !== undefined) {
    clearTimeout(camBannerTimer);
    camBannerTimer = undefined;
  }
  camBanner.value = msg;
  camBannerTimer = setTimeout(() => {
    camBanner.value = '';
    camBannerTimer = undefined;
  }, 1600);
}

function unlinkTemp(path?: string) {
  if (!path) return;
  try {
    const fs = typeof uni.getFileSystemManager === 'function' ? uni.getFileSystemManager() : null;
    fs?.unlink({ filePath: path, fail: () => undefined });
  } catch {
    /* ignore */
  }
}

async function upload(paths: string[], cleanupTemp = false) {
  if (props.disabled || !paths.length) return;
  const toUpload = paths.slice(0, Math.max(0, props.max - props.modelValue.length));
  if (!toUpload.length) return;
  activeUploads++;
  busy.value = true;
  emit('busy', true);
  try {
    let next = [...props.modelValue];
    for (const path of toUpload) {
      if (next.length >= props.max) break;
      try {
        const url = await uploadImage(path);
        next = [...props.modelValue, url].slice(0, props.max);
        emit('update:modelValue', next);
      } finally {
        if (cleanupTemp) unlinkTemp(path);
      }
    }
  } catch (error) {
    uni.showToast({ title: error instanceof Error ? error.message : '图片上传失败，请重试', icon: 'none' });
  } finally {
    activeUploads = Math.max(0, activeUploads - 1);
    if (activeUploads === 0) {
      busy.value = false;
      emit('busy', false);
    }
  }
}

function pickFromSystem(sourceType: Array<'album' | 'camera'>) {
  const count = Math.max(1, props.max - props.modelValue.length);
  const wxApi = (globalThis as { wx?: { chooseMedia?: (o: Record<string, unknown>) => void } }).wx;
  if (wxApi && typeof wxApi.chooseMedia === 'function') {
    wxApi.chooseMedia({
      count,
      mediaType: ['image'],
      sourceType,
      sizeType: ['compressed'],
      camera: 'back',
      success: (r: { tempFiles?: Array<{ tempFilePath?: string }> }) => {
        const paths = (r?.tempFiles || []).map((f) => f?.tempFilePath || '').filter(Boolean);
        if (paths.length) void upload(paths, false);
      },
    });
    return;
  }
  uni.chooseImage({
    count,
    sourceType,
    sizeType: ['compressed'],
    success: (result) => upload(Array.isArray(result.tempFilePaths) ? result.tempFilePaths : [result.tempFilePaths], false),
  });
}

function onCamCaptured(path: string) {
  if (!path || remaining.value <= 0) return;
  pendingShots.value++;
  if (remaining.value <= 0) {
    setCamOpen(false);
  } else {
    flashBanner(`✓ 已拍摄，正在后台上传（还可拍 ${remaining.value} 张）`);
  }
  void upload([path], true).finally(() => {
    pendingShots.value = Math.max(0, pendingShots.value - 1);
  });
}

function onCamFallback() {
  setCamOpen(false);
  pickFromSystem(['album', 'camera']);
}

function choose() {
  if (busy.value || props.disabled || props.modelValue.length >= props.max) return;
  // #ifndef H5
  if (typeof uni.createCameraContext === 'function' && typeof uni.showActionSheet === 'function') {
    uni.showActionSheet({
      itemList: ['从相册选择', '现场拍照（不存相册）'],
      success: (res) => {
        if (res.tapIndex === 0) pickFromSystem(['album']);
        else if (res.tapIndex === 1) setCamOpen(true);
      },
    });
    return;
  }
  pickFromSystem(['album', 'camera']);
  // #endif
}
// #ifdef H5
// A native input receives the actual selection event. Programmatic file-picker
// clicks can be cancelled by desktop browsers before uni.chooseImage resolves.
const NativeImageInput = defineComponent({
  props: { disabled: Boolean },
  setup: p => () => h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/gif', multiple: true, disabled: p.disabled, 'aria-label': props.label, style: 'position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer;', onChange: async (event: Event) => {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []).slice(0, Math.max(0, props.max - props.modelValue.length));
    const paths = files.map(file => URL.createObjectURL(file));
    try { await upload(paths); } finally { paths.forEach(url => URL.revokeObjectURL(url)); input.value = ''; }
  } }),
});
// #endif
</script>
<template>
  <view class="proof-picker" :class="{ 'proof-picker--disabled': disabled || busy }" role="button" @tap="choose">
    <text>{{ busy ? '上传中…' : label }}</text>
    <!-- #ifdef H5 -->
    <NativeImageInput :disabled="disabled || busy || modelValue.length >= max" />
    <!-- #endif -->
  </view>
  <!-- #ifndef H5 -->
  <LiveCameraOverlay
    :visible="camOpen"
    :title="camTitle"
    hint="拍清商品问题部位，便于售后快速核实处理"
    :done-label="camDoneLabel"
    fallback-label="相册/相机"
    :status-banner="camBanner"
    @capture="onCamCaptured"
    @fallback="onCamFallback"
    @close="setCamOpen(false)"
  />
  <!-- #endif -->
</template>
<style scoped>
.proof-picker { position: relative; display: flex; align-items: center; justify-content: center; min-height: 44px; min-width: 44px; box-sizing: border-box; padding: 18rpx 24rpx; border: 1px dashed #d5e2cf; border-radius: 20rpx; color: #244b31; background: #f1f6ea; font-size: 26rpx; line-height: 1.4; text-align: center; }
.proof-picker--disabled { opacity: .55; }
</style>
