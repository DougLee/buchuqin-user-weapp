<script setup lang="ts">
import { computed, ref } from "vue";
import { onLoad, onShareAppMessage } from "@dcloudio/uni-app";
import { api } from "../../api";
import { nightApi } from "../../api/night";
import { useSessionStore } from "../../stores/session";
import { fenToYuan } from "../../utils/money";

interface SharedOrderData {
  type: "day" | "night";
  id: string;
  orderNo: string;
  campusId: string;
  campusName: string;
  storeId?: string;
  storeName: string;
  status: string;
  statusText: string;
  totalQuantity: number;
  payableAmount: number;
  createdAt: string;
  items: Array<{
    productId: string;
    name: string;
    image: string;
    subtitle?: string;
    price: number;
    quantity: number;
  }>;
}

const session = useSessionStore();
const orderType = ref<"day" | "night">("day");
const orderId = ref("");
const data = ref<SharedOrderData>();
const loading = ref(true);
const failed = ref(false);

const isNight = computed(() => (data.value?.type || orderType.value) === "night");
const thumbOf = (url?: string) => (url ? api.toAbsoluteUrl(url) : "");

async function load() {
  if (!orderId.value) {
    failed.value = true;
    loading.value = false;
    return;
  }
  loading.value = true;
  failed.value = false;
  try {
    await session.ensureLogin();
    data.value =
      orderType.value === "night"
        ? await nightApi.sharedOrder(orderId.value)
        : await api.sharedOrder(orderId.value);
  } catch {
    failed.value = true;
  } finally {
    loading.value = false;
  }
}

onLoad((q) => {
  orderType.value = q?.type === "night" ? "night" : "day";
  orderId.value = String(q?.id || "");
  void load();
});

onShareAppMessage(() => {
  const o = data.value;
  const campusId = o?.campusId || session.user?.campusId || "";
  const qs = campusId ? `&campus=${encodeURIComponent(campusId)}` : "";
  const first = o?.items?.[0]?.name || "好物";
  const count = o?.totalQuantity || 1;
  return {
    title: o
      ? `${isNight.value ? "🌙 " : ""}同学分享的${o.storeName}订单：${first}${count > 1 ? `等 ${count} 件` : ""}`
      : "校园好物分享 · 一起来逛逛",
    path: `/pages/orders/shared?type=${orderType.value}&id=${encodeURIComponent(orderId.value)}${qs}`,
  };
});

function goShop() {
  if (isNight.value && data.value?.storeId) {
    uni.navigateTo({
      url: `/pages/night/store?id=${encodeURIComponent(data.value.storeId)}`,
      fail: () => goHome(),
    });
    return;
  }
  goHome();
}

function goHome() {
  uni.switchTab({
    url: "/pages/index/index",
    fail: () => uni.reLaunch({ url: "/pages/index/index" }),
  });
}
</script>
<template>
  <view class="page shared-page">
    <view v-if="loading" class="card shared-state">
      <text class="shared-state__title">正在加载分享订单…</text>
    </view>
    <view v-else-if="failed || !data" class="card shared-state">
      <text class="shared-state__title">订单已失效或暂不可查看</text>
      <text class="shared-state__sub">可以去校园首页逛逛精选零食与跑腿服务</text>
      <button class="shared-cta" @tap="goHome">去首页逛逛</button>
    </view>
    <template v-else>
      <view class="shared-hero" :class="{ 'shared-hero--night': isNight }">
        <view class="shared-hero__top">
          <text class="shared-hero__badge">{{ isNight ? "🌙 夜宵订单分享" : "🛍 零食订单分享" }}</text>
          <text class="shared-hero__status">{{ data.statusText }}</text>
        </view>
        <text class="shared-hero__store">{{ data.storeName }}</text>
        <text v-if="data.campusName" class="shared-hero__campus">{{ data.campusName }}</text>
      </view>

      <view class="card shared-card">
        <view class="shared-card__head">
          <text class="shared-card__title">订单商品清单</text>
          <text class="shared-card__count">共 {{ data.totalQuantity }} 件</text>
        </view>
        <view v-for="(item, idx) in data.items" :key="item.productId || idx" class="shared-item">
          <image v-if="item.image" class="shared-item__img" :src="thumbOf(item.image)" mode="aspectFill" />
          <view v-else class="shared-item__img shared-item__img--empty"><text>商</text></view>
          <view class="shared-item__info">
            <text class="shared-item__name">{{ item.name }}</text>
            <text v-if="item.subtitle" class="shared-item__sub">{{ item.subtitle }}</text>
          </view>
          <view class="shared-item__right">
            <text class="shared-item__price">¥{{ fenToYuan(item.price * item.quantity) }}</text>
            <text class="shared-item__qty">× {{ item.quantity }}</text>
          </view>
        </view>
        <view class="shared-total">
          <text class="shared-total__lbl">实付金额</text>
          <text class="shared-total__val">¥{{ fenToYuan(data.payableAmount) }}</text>
        </view>
      </view>

      <view class="shared-privacy">
        <text>为保护下单同学隐私，分享卡片已自动隐藏寝室号、姓名与联系方式。</text>
      </view>

      <view class="shared-dock">
        <button class="shared-cta" :class="{ 'shared-cta--night': isNight }" @tap="goShop">
          {{ isNight ? "我也来一单 · 去逛夜宵店" : "我也来一单 · 去逛零食店" }}
        </button>
      </view>
    </template>
  </view>
</template>
<style scoped lang="scss">
@import "../../styles/theme.scss";
.shared-page {
  min-height: 100vh;
  padding: 24rpx 24rpx calc(176rpx + env(safe-area-inset-bottom));
  box-sizing: border-box;
  background: #f4f7f5;
}
.shared-state {
  margin-top: 40rpx;
  padding: 64rpx 36rpx;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16rpx;
}
.shared-state__title {
  font-size: 32rpx;
  font-weight: 800;
  color: #163022;
}
.shared-state__sub {
  font-size: 24rpx;
  color: #6b7c71;
}
.shared-hero {
  padding: 34rpx 32rpx;
  border-radius: 30rpx;
  background: linear-gradient(135deg, #0b7a36 0%, #17a34a 100%);
  color: #ffffff;
  margin-bottom: 22rpx;
  box-shadow: 0 14rpx 30rpx rgba(11, 122, 54, 0.22);
}
.shared-hero--night {
  background: linear-gradient(135deg, #1d2621 0%, #17362b 65%, #0e6335 150%);
  box-shadow: 0 14rpx 30rpx rgba(15, 38, 28, 0.28);
}
.shared-hero__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12rpx;
}
.shared-hero__badge {
  font-size: 23rpx;
  font-weight: 700;
  padding: 6rpx 16rpx;
  border-radius: 999rpx;
  background: rgba(255, 255, 255, 0.18);
}
.shared-hero__status {
  font-size: 25rpx;
  font-weight: 800;
  color: #e2ffe9;
}
.shared-hero__store {
  display: block;
  margin-top: 20rpx;
  font-size: 40rpx;
  font-weight: 800;
}
.shared-hero__campus {
  display: block;
  margin-top: 8rpx;
  font-size: 24rpx;
  opacity: 0.85;
}
.shared-card {
  padding: 26rpx;
  border-radius: 26rpx;
  background: #ffffff;
}
.shared-card__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 18rpx;
  border-bottom: 1px solid #edf3ee;
}
.shared-card__title {
  font-size: 29rpx;
  font-weight: 800;
  color: #163022;
}
.shared-card__count {
  font-size: 24rpx;
  font-weight: 700;
  color: #0b7a36;
}
.shared-item {
  display: flex;
  align-items: center;
  gap: 18rpx;
  padding: 20rpx 0;
  border-bottom: 1px solid #f2f6f3;
}
.shared-item__img {
  width: 96rpx;
  height: 96rpx;
  border-radius: 16rpx;
  background: #f0f5f1;
  flex: none;
}
.shared-item__img--empty {
  display: flex;
  align-items: center;
  justify-content: center;
  color: #8aa092;
  font-size: 28rpx;
  font-weight: 800;
}
.shared-item__info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6rpx;
}
.shared-item__name {
  font-size: 27rpx;
  font-weight: 700;
  color: #163022;
  line-height: 1.35;
}
.shared-item__sub {
  font-size: 22rpx;
  color: #7b8c82;
}
.shared-item__right {
  flex: none;
  text-align: right;
  display: flex;
  flex-direction: column;
  gap: 4rpx;
}
.shared-item__price {
  font-size: 28rpx;
  font-weight: 800;
  color: #163022;
  font-variant-numeric: tabular-nums;
}
.shared-item__qty {
  font-size: 22rpx;
  color: #7b8c82;
}
.shared-total {
  margin-top: 18rpx;
  display: flex;
  align-items: baseline;
  justify-content: space-between;
}
.shared-total__lbl {
  font-size: 26rpx;
  font-weight: 700;
  color: #5f7065;
}
.shared-total__val {
  font-size: 38rpx;
  font-weight: 800;
  color: #d9461e;
  font-variant-numeric: tabular-nums;
}
.shared-privacy {
  margin-top: 18rpx;
  padding: 16rpx 22rpx;
  border-radius: 18rpx;
  background: #ebf5ee;
  color: #546b5c;
  font-size: 22rpx;
  line-height: 1.5;
  text-align: center;
}
.shared-dock {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 18rpx 28rpx calc(24rpx + env(safe-area-inset-bottom));
  background: rgba(255, 255, 255, 0.96);
  border-top: 1px solid #e4ece6;
}
.shared-cta {
  width: 100%;
  margin: 0;
  min-height: 92rpx;
  line-height: 92rpx;
  border-radius: 999rpx;
  background: linear-gradient(135deg, #10a34a 0%, #0a7d37 100%);
  color: #ffffff;
  font-size: 30rpx;
  font-weight: 800;
  border: none;
}
.shared-cta::after {
  border: none;
}
.shared-cta--night {
  background: linear-gradient(135deg, #17362b 0%, #0f7640 100%);
}
</style>
