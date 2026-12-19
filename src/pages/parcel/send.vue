<script setup lang="ts">
import { onLoad, onPullDownRefresh } from "@dcloudio/uni-app";
import { computed, ref } from "vue";
import { parcelApi, type Entry, type ParcelOrder } from "../../api/parcel";
import ParcelDock from "./ParcelDock.vue";
import ParcelRow from "./ParcelRow.vue";
import { activeOrder, toast, useRefresh, visit } from "./ui";

const entry = ref<Entry>();
const items = ref<ParcelOrder[]>([]);
const page = ref(1);
const total = ref(0);
const more = ref(false);
const historyOpen = ref(false);
const gzhModal = ref(false);
let serial = 0;
let justCreated = "";

onLoad((q) => {
  justCreated = String(q?.justCreated || "");
});

const activeOrders = computed(() => items.value.filter(activeOrder));
const historyOrders = computed(() => items.value.filter((o) => !activeOrder(o)));
const canPublish = computed(() => !entry.value || (entry.value.enabled && entry.value.open));
const gzhQrcode = computed(
  () => activeOrders.value.find((o) => o.gzhBound === false && o.gzhQrcodeUrl)?.gzhQrcodeUrl || "",
);

const { loading, failed, refresh } = useRefresh(
  async (current) => {
    const [e, r] = await Promise.all([
      parcelApi.entry(true).catch(() => entry.value),
      parcelApi.orders("buyer", 1, false, false),
    ]);
    if (!current()) return;
    if (e) entry.value = e;
    items.value = r.list;
    total.value = r.total;
    page.value = 1;
    if (justCreated) {
      justCreated = "";
      toast("订单已提交，可在下方查看进度");
    }
  },
  () => {
    serial++;
    more.value = false;
  },
);

onPullDownRefresh(async () => {
  try {
    await refresh();
  } finally {
    uni.stopPullDownRefresh();
  }
});

function publishOrder() {
  if (!canPublish.value) {
    toast("当前暂未开放新单");
    return;
  }
  visit("create");
}

function previewQr(url: string) {
  if (url) uni.previewImage({ urls: [url], current: url });
}

async function loadMore() {
  if (more.value || items.value.length >= total.value) return;
  const n = ++serial;
  more.value = true;
  try {
    const r = await parcelApi.orders("buyer", page.value + 1, false, false);
    if (n === serial) {
      items.value.push(...r.list.filter((o) => !items.value.some((p) => p.id === o.id)));
      total.value = r.total;
      page.value++;
    }
  } catch {
    /* request displays error */
  } finally {
    if (n === serial) more.value = false;
  }
}
</script>
<template>
  <view class="page parcel-page parcel-page--dock send-page">
    <!-- 顶部发单主视觉 + 最醒目的「发跑腿单」大按钮 -->
    <view class="send-hero">
      <view class="send-hero__copy">
        <text class="send-hero__kicker">校园跑腿 · 快递代拿</text>
        <text class="send-hero__title">足不出寝，同学顺手帮你带</text>
        <text class="send-hero__sub">支持多件同取、送到楼下或寝室，全程拍照可查</text>
      </view>
      <button
        class="send-hero__cta"
        :class="{ 'is-disabled': !canPublish }"
        @tap="publishOrder"
      >
        <text class="send-hero__cta-plus">+</text>
        <text class="send-hero__cta-text">{{ canPublish ? "发跑腿单" : "当前暂未营业" }}</text>
      </button>
    </view>

    <!-- 若有进行中订单且未绑定服务号，给一条轻量引导（不打断主流程） -->
    <view v-if="gzhQrcode" class="send-gzh-tip" @tap="gzhModal = true">
      <text class="send-gzh-tip__text">关注服务号，接单 / 取件 / 送达微信实时提醒</text>
      <text class="send-gzh-tip__link">去关注 ›</text>
    </view>

    <!-- 我的订单（只显示我发布的） -->
    <view class="send-section-head">
      <text class="send-section-head__title">我的订单</text>
      <text v-if="!loading && !failed" class="send-section-head__count">
        {{ activeOrders.length > 0 ? `${activeOrders.length} 单进行中` : total > 0 ? `共 ${total} 单` : "" }}
      </text>
    </view>

    <view v-if="failed" class="parcel-card parcel-empty" @tap="refresh">
      <view class="parcel-empty__badge">!</view>
      <text class="parcel-empty__title">订单加载失败</text>
      <text class="parcel-sub">点击重试</text>
    </view>
    <view v-else-if="loading && !items.length" class="parcel-card parcel-empty">
      <text class="parcel-sub">正在加载订单…</text>
    </view>
    <view v-else-if="!items.length" class="parcel-card parcel-empty send-empty">
      <view class="parcel-empty__badge send-empty__badge">单</view>
      <text class="parcel-empty__title">还没有订单</text>
      <text class="parcel-sub">发布跑腿单后，新订单会置顶显示在这里，随时查看进度</text>
      <button class="send-empty__btn" :disabled="!canPublish" @tap="publishOrder">去发单</button>
    </view>
    <template v-else>
      <!-- 进行中订单置顶 -->
      <ParcelRow v-for="o in activeOrders" :key="o.id" :order="o" role="buyer" />

      <view v-if="!activeOrders.length && historyOrders.length" class="send-all-done">
        <text class="send-all-done__text">当前没有进行中的订单</text>
      </view>

      <!-- 已完成 / 已关闭订单折叠在下方 -->
      <view v-if="historyOrders.length || items.length < total" class="history-wrap">
        <view class="history-toggle" @tap="historyOpen = !historyOpen">
          <text class="history-toggle__text">
            {{ historyOpen ? "收起历史订单" : `查看历史订单（${historyOrders.length}${items.length < total ? "+" : ""} 单）` }}
          </text>
          <text class="history-toggle__caret">{{ historyOpen ? "▴" : "▾" }}</text>
        </view>
        <template v-if="historyOpen">
          <ParcelRow v-for="o in historyOrders" :key="o.id" :order="o" role="buyer" />
          <button
            v-if="items.length < total"
            class="parcel-secondary history-more"
            :disabled="more"
            @tap="loadMore"
          >
            {{ more ? "加载中…" : "加载更多历史订单" }}
          </button>
        </template>
      </view>
    </template>

    <ParcelDock active="send" :can-publish="canPublish" />

    <!-- 服务号关注弹窗 -->
    <view v-if="gzhModal && gzhQrcode" class="p-mask" @tap="gzhModal = false" />
    <view v-if="gzhModal && gzhQrcode" class="gzh-modal">
      <text class="gzh-modal__title">关注服务号接收进度提醒</text>
      <text class="gzh-modal__sub">长按识别二维码关注后，接单、取件、送达会通过微信即时通知你</text>
      <image
        class="gzh-modal__qr"
        :src="gzhQrcode"
        mode="aspectFit"
        show-menu-by-longpress
        @tap="previewQr(gzhQrcode)"
      />
      <button class="gzh-modal__btn" @tap="gzhModal = false">我知道了</button>
    </view>
  </view>
</template>
<style scoped lang="scss">
@import "./parcel.scss";

.send-page {
  background: #fdf8f4;
  min-height: 100vh;
}

.send-hero {
  background: linear-gradient(145deg, #fff3e6 0%, #ffffff 72%);
  border: 1px solid #fed7aa;
  border-radius: 28rpx;
  padding: 28rpx 26rpx 26rpx;
  margin-bottom: 20rpx;
  box-shadow: 0 12rpx 32rpx rgba(249, 115, 22, 0.1);
}

.send-hero__kicker {
  display: inline-block;
  font-size: 21rpx;
  font-weight: 700;
  color: #c2410c;
  background: #ffedd5;
  padding: 6rpx 16rpx;
  border-radius: 999rpx;
}

.send-hero__title {
  display: block;
  margin-top: 14rpx;
  font-size: 36rpx;
  font-weight: 900;
  color: #431407;
  letter-spacing: -0.5rpx;
}

.send-hero__sub {
  display: block;
  margin-top: 8rpx;
  font-size: 23rpx;
  color: #7c5842;
  line-height: 1.45;
}

.send-hero__cta {
  margin-top: 24rpx;
  width: 100%;
  height: 100rpx;
  border-radius: 24rpx;
  border: none;
  background: linear-gradient(135deg, #fb923c 0%, #f97316 55%, #ea580c 100%);
  color: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12rpx;
  box-shadow: 0 14rpx 30rpx rgba(249, 115, 22, 0.32);
}

.send-hero__cta::after {
  border: none;
}

.send-hero__cta:active {
  transform: scale(0.985);
}

.send-hero__cta.is-disabled {
  background: #94a3b8;
  box-shadow: none;
}

.send-hero__cta-plus {
  font-size: 40rpx;
  font-weight: 800;
  line-height: 1;
}

.send-hero__cta-text {
  font-size: 34rpx;
  font-weight: 800;
  letter-spacing: 2rpx;
}

.send-gzh-tip {
  margin-bottom: 20rpx;
  padding: 18rpx 22rpx;
  border-radius: 18rpx;
  background: #fff7ed;
  border: 1px solid #fed7aa;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12rpx;
}

.send-gzh-tip__text {
  flex: 1;
  font-size: 23rpx;
  color: #9a3412;
  font-weight: 600;
}

.send-gzh-tip__link {
  flex: none;
  font-size: 24rpx;
  font-weight: 800;
  color: #ea580c;
}

.send-section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding: 4rpx 6rpx 14rpx;
}

.send-section-head__title {
  font-size: 30rpx;
  font-weight: 800;
  color: #431407;
}

.send-section-head__count {
  font-size: 23rpx;
  font-weight: 700;
  color: #ea580c;
}

.send-empty {
  padding: 56rpx 36rpx;
}

.send-empty__badge {
  background: #ffedd5;
  color: #c2410c;
}

.send-empty__btn {
  margin-top: 24rpx;
  min-width: 240rpx;
  height: 78rpx;
  line-height: 78rpx;
  padding: 0 40rpx;
  border-radius: 999rpx;
  background: linear-gradient(135deg, #fb923c 0%, #ea580c 100%);
  color: #ffffff;
  font-size: 28rpx;
  font-weight: 800;
  border: none;
}

.send-empty__btn::after {
  border: none;
}

.send-all-done {
  padding: 18rpx 22rpx;
  border-radius: 18rpx;
  background: #ffffff;
  border: 1px dashed #fed7aa;
  text-align: center;
  margin-bottom: 16rpx;
}

.send-all-done__text {
  font-size: 24rpx;
  color: #8c6a54;
}

.history-wrap {
  margin-top: 8rpx;
}

.history-toggle {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10rpx;
  height: 80rpx;
  border-radius: 20rpx;
  background: #ffffff;
  border: 1px solid #fde2c4;
  margin-bottom: 16rpx;
}

.history-toggle__text {
  font-size: 26rpx;
  font-weight: 700;
  color: #9a3412;
}

.history-toggle__caret {
  font-size: 24rpx;
  color: #c2410c;
}

.history-more {
  width: 100%;
  margin-top: 4rpx;
}

.gzh-modal {
  position: fixed;
  left: 48rpx;
  right: 48rpx;
  top: 50%;
  transform: translateY(-50%);
  z-index: 60;
  background: #ffffff;
  border-radius: 28rpx;
  padding: 36rpx 32rpx 28rpx;
  text-align: center;
  box-shadow: 0 24rpx 64rpx rgba(15, 37, 71, 0.22);
}

.gzh-modal__title {
  display: block;
  font-size: 32rpx;
  font-weight: 800;
  color: #10243e;
}

.gzh-modal__sub {
  display: block;
  margin-top: 10rpx;
  font-size: 24rpx;
  color: #64748b;
  line-height: 1.5;
}

.gzh-modal__qr {
  width: 340rpx;
  height: 340rpx;
  margin: 24rpx auto;
  display: block;
  border-radius: 16rpx;
}

.gzh-modal__btn {
  width: 100%;
  height: 82rpx;
  line-height: 82rpx;
  border-radius: 20rpx;
  background: #f97316;
  color: #ffffff;
  font-size: 28rpx;
  font-weight: 700;
  border: none;
}

.gzh-modal__btn::after {
  border: none;
}
</style>
