<script setup lang="ts">
import { computed, ref } from "vue";
import { onShow, onHide } from "@dcloudio/uni-app";
import { api } from "../../api";
import { nightApi } from "../../api/night";
import { parcelApi, type ParcelCoupon } from "../../api/parcel";
import { businessUrl, resolveBusinessType, type BusinessType } from "../../utils/businessContext";
const businessType = ref<BusinessType>("day");
const channelKnown = ref(false);
const contextError = ref(false), contextPending = ref(true), partialError = ref(false), couponReady = ref(false), orderReady = ref(false);
/** IKTZ7J：日夜双 Tab 移除——渠道唯一来源=服务端当前业务态（onShow 判定） */
let selectionOwner = "";
let selectedBusiness: BusinessType | undefined;
let loadGeneration = 0;
import { pickCurrentAddress } from "../../utils/currentAddress";
import { useSessionStore } from "../../stores/session";
import { useCampusStore } from "../../stores/campus";
import ServiceSheet from "../../components/ServiceSheet.vue";
import { SERVICE_HOURS } from "../../utils/service";
import type { Address } from "../../types";
import { setupDefaultShare } from "../../utils/share";
setupDefaultShare();
const session = useSessionStore(),
  campusStore = useCampusStore(),
  /** IKKTWM 客服弹层 */
  serviceOpen = ref(false),
  addresses = ref<Address[]>([]),
  usableCouponCount = ref(0),
  // 2026-09-08 道哥：券中心待领取数
  claimableCouponCount = ref(0),
  orderCount = ref(0),
  parcelEntryVisible = ref(false),
  /** 进群二维码（IKQXSD 统一）：校区售后福利群码，空串=入口不渲染 */
  group = ref(""),
  groupOpen = ref(false),
  /** 当前校区名（IKAJT2）：接口下发，无地址时「当前校区」行也有正确文案 */
  campusName = ref(""),
  /** 首拉完成标记（2026-08-24）：统计/地址文案加载中不抢跑——
   *  0 闪现像「没订单」，「去添加」闪现误导已有地址的用户 */
  loaded = ref(false);
// 当前地址统一走 pickCurrentAddress（道哥 2026-09-09：切地址后我的页跟随）——
// selectedAddressId 非响应式，onShow 刷 addresses 触发重算即取到最新选中
const defaultAddress = computed(() => pickCurrentAddress(addresses.value));
const roomSummary = computed(() =>
  defaultAddress.value
    ? `${defaultAddress.value.buildingName} · ${defaultAddress.value.room}`
    : "",
);
onShow(loadProfile);
onHide(() => { loadGeneration++; serviceOpen.value = false; groupOpen.value = false; });
let loadedOwner = "";
const serviceContact = ref({ phone: "", qrcode: "", kfUrl: "", corpId: "" });
async function loadProfile() {
  const generation = ++loadGeneration;
  // IKU0KH 道哥拍板 B 档延伸（数据层）：已有上次数据先渲染 + 后台静默刷新，
  // 「正在核对店铺信息」占位只在冷启动首屏出现；刷新失败保留旧内容
  const ownerKey = `${uni.getStorageSync("token") || ""}:${uni.getStorageSync("nightCartOwner") || ""}`;
  if (loadedOwner !== ownerKey) {
    loadedOwner = ownerKey; loaded.value = false;
    addresses.value = []; campusName.value = ""; group.value = "";
    usableCouponCount.value = 0; claimableCouponCount.value = 0; orderCount.value = 0;
    parcelEntryVisible.value = false;
  }
  const hasData = loaded.value;
  contextPending.value = !hasData;
  contextError.value = false;
  partialError.value = false; channelKnown.value = false; couponReady.value = false;
  if (!hasData) { couponReady.value = false; orderReady.value = false; }
  serviceOpen.value = false; groupOpen.value = false;
  serviceContact.value = { phone: "", qrcode: "", kfUrl: "", corpId: "" };
  group.value = "";
  try {
  await session.ensureLogin();
  const identity = uni.getStorageSync("token");
  const owner = String(uni.getStorageSync("nightCartOwner") || "");
  if (selectionOwner !== owner) { selectedBusiness = undefined; selectionOwner = owner; }
  let type: BusinessType | undefined;
  const couponsRequest = resolveBusinessType(selectedBusiness).then(async current => {
    type = current;
    return current === 'night' ? await nightApi.coupons() : await api.coupons();
  });
  // 各请求独立容错（IK9AWK）：部分失败不清零其他栏位
  // （IK9SO5：消息中心入口已隐藏，notifications 不再拉取）
  const [a, b, o, c, pEntry, pCoupons, pRunner, pBuyer] = await Promise.allSettled([
    api.addresses(),
    couponsRequest,
    api.userOrders().then(result => {
      if (!Array.isArray(result.errors) || result.errors.length) throw Error('订单列表不完整，请重试');
      return result;
    }),
    // IKAJT2：当前校区名（切换后 onShow 重拉即刷新）
    api.currentCampus(),
    parcelApi.entry(true),
    parcelApi.coupons(),
    parcelApi.orders("runner", 1, false),
    parcelApi.orders("buyer", 1, false),
  ]);
  if (generation !== loadGeneration || identity !== uni.getStorageSync("token")) return;
  if (type) businessType.value = type;
  channelKnown.value = !!type;
  couponReady.value = false; orderReady.value = false;
  usableCouponCount.value = 0;
  claimableCouponCount.value = 0;
  orderCount.value = 0;
  parcelEntryVisible.value =
    (pEntry.status === "fulfilled" && pEntry.value.enabled === true) ||
    (pRunner.status === "fulfilled" && pRunner.value.total > 0);
  addresses.value = a.status === "fulfilled" ? a.value : [];
  campusName.value = c.status === "fulfilled" ? c.value.name : "";
  // IKQXSD 统一：进群码=校区售后福利群（campus store 随 currentCampus 刷新）
  if (c.status === "fulfilled") {
    campusStore.$reset();
    campusStore.apply(c.value);
    group.value = campusStore.afterSalesGroupQrcode;
    serviceContact.value = { phone: campusStore.servicePhone, qrcode: campusStore.qrcode, kfUrl: campusStore.serviceKfUrl, corpId: campusStore.serviceKfCorpId };
  }
  partialError.value = [a, b, o, c].some(result => result.status === "rejected");
  if (b.status === "fulfilled") {
    couponReady.value = true;
    const now = Date.now();
    const holdings: Array<{ status: string; coupon: { expiresAt: string | null } }> = b.value.mine;
    const shopUsable = holdings.filter(
      (item) =>
        (item.status === "claimed" || item.status === "released") &&
        (!item.coupon.expiresAt || new Date(item.coupon.expiresAt).getTime() > now),
    ).length;
    const parcelEnabled = pEntry.status === "fulfilled" && pEntry.value.enabled === true;
    const parcelOwned: ParcelCoupon[] = pCoupons.status === "fulfilled" ? pCoupons.value.owned : [];
    const parcelUsable = parcelOwned.filter((item) => {
      if (item.reason) return false;
      const st = item.status || "available";
      if (!["available", "active", "unused", "ready"].includes(st)) return false;
      return !item.endsAt || new Date(item.endsAt).getTime() > now;
    }).length;
    const parcelClaimable =
      parcelEnabled && pCoupons.status === "fulfilled" ? pCoupons.value.available.length : 0;
    usableCouponCount.value = shopUsable + parcelUsable;
    // 2026-09-08 道哥：优惠券行同时显示「可领」数——引导去券中心领取
    claimableCouponCount.value = b.value.claimable.length + parcelClaimable;
  }
  if (o.status === "fulfilled") {
    const extraParcel =
      typeof o.value.parcelVisible !== "boolean" && pBuyer.status === "fulfilled"
        ? pBuyer.value.total
        : 0;
    orderCount.value = o.value.total + extraParcel;
    orderReady.value = true;
  }
  loaded.value = true;
  } catch { if (generation === loadGeneration) contextError.value = true; }
  finally { if (generation === loadGeneration) contextPending.value = false; }
}
const go = (url: string) => { if (!contextError.value && !contextPending.value) uni.navigateTo({ url }); };
/** IKAHBQ：订单降级普通页（购物车让位 Tab），改 navigateTo 进栈可返回 */
const goOrders = () => uni.navigateTo({ url: "/pages/orders/index" });
/** 优惠券/售后列表入口（IK9AWH：原为无入口孤儿页） */
const goCoupons = () => {
  if (!channelKnown.value || !couponReady.value) { uni.showToast({ title: '优惠券信息暂不可用，请重试', icon: 'none' }); return; }
  go(businessUrl("/pages/coupons/index", businessType.value));
};
const goSettings = () => go("/pages/profile/settings");
/** 客服电话（IK9AWJ→IKHMF1）：校区自定义，store 无值回落本地常量 */
const callService = () =>
  serviceOpen.value = true;
/** 在线客服 H5 降级：button open-type="contact" 仅小程序端可用 */
const onlineServiceFallback = () =>
  uni.showToast({ title: "请在小程序中使用在线客服", icon: "none" });
/** IKE3HT 方案C：我的页补绑入口（未绑定时显示）——可跳过，不强求 */
const phoneBinding = ref(false);
async function onGetPhone(e: { detail: { code?: string } }) {
  const code = e.detail?.code;
  if (!code) {
    uni.showToast({ title: "未完成授权，可稍后再绑", icon: "none" });
    return;
  }
  if (phoneBinding.value) return;
  phoneBinding.value = true;
  try {
    await session.bindPhoneByCode(code);
    uni.showToast({ title: "绑定成功", icon: "success" });
  } catch (err) {
    uni.showToast({
      title: err instanceof Error ? err.message : "绑定失败，请重试",
      icon: "none",
    });
  } finally {
    phoneBinding.value = false;
  }
}
</script>
<template>
  <view v-if="contextError" class="page"><view class="card" style="padding: 32px; text-align: center"><text>店铺信息加载失败，请重试</text><button @tap="loadProfile">重新加载</button></view></view>
  <view v-else-if="contextPending" class="page">
    <!-- IKU0KH 对齐配送端骨架屏标准：头部+统计三格+列表块（替代文案卡） -->
    <view class="card prof-skeleton__head" />
    <view class="prof-skeleton__stats"
      ><view v-for="n in 3" :key="n" class="prof-skeleton__stat"
    /></view>
    <view v-for="n in 3" :key="`r${n}`" class="card prof-skeleton__row" />
  </view>
  <view v-else class="page profile"
    ><view class="profile__top"
      ><view class="avatar" @tap="goSettings"
        ><image
          v-if="session.user?.avatar"
          class="avatar__img"
          :src="session.user.avatar"
          mode="aspectFill"
        /><template v-else>寝</template></view
      ><view
        ><view class="name-row" @tap="goSettings"
          ><text class="name">{{ session.nickname || "同学" }}</text
          ><text class="name-row__edit">{{
            session.needsNickname ? "点此设置昵称" : "个人信息"
          }}</text></view
        ><text class="muted"
        >{{
          defaultAddress
            ? defaultAddress.campusName +
              " · " +
              defaultAddress.buildingName +
              " " +
              defaultAddress.room
            : loaded
              ? "点击添加寝室地址，楼长才能送到门口"
              : "　"
        }}</text
        ></view
      ></view
    ><view class="motto">“ 今天不出寝，<br />想吃的照样有。 ”</view
    ><view v-if="partialError" class="card muted" style="padding: 16px; margin-bottom: 16px" @tap="loadProfile">部分信息暂未加载，点击重试</view><view class="stats card"
      ><view @tap="goCoupons"
        ><text class="stats__value">{{ couponReady ? usableCouponCount : "—" }}</text
        ><text class="muted">可用优惠券</text></view
      ><view @tap="goOrders"
        ><text class="stats__value">{{ orderReady ? orderCount : "—" }}</text
        ><text class="muted">我的订单</text></view
      ></view
    ><view class="menu card"
      ><!-- IK9SO5：消息中心未实现，入口先隐藏（页面保留，功能落地后再放出） --><!-- IKE3HT 方案C：未绑手机号的补绑入口（结算页强收网外的主动通道） --><button
        v-if="session.needsPhone"
        class="menu__service"
        open-type="getPhoneNumber"
        :disabled="phoneBinding"
        @getphonenumber="onGetPhone"
      >
        <text>绑定手机号</text>
        <view class="menu__cell"
          ><text>{{
            phoneBinding ? "绑定中…" : "接收订单与配送通知"
          }}</text></view
        >
      </button>
      <view v-if="parcelEntryVisible" @tap="go('/pages/parcel/hall')"><text>快递代拿 · 接单与收益</text><view class="menu__cell"><text>抢单大厅、我的接单与收益</text></view></view>
      <view @tap="goOrders"
        ><text>我的订单</text
        ><view class="menu__cell"
          ><text>查看全部订单</text></view
        ></view
      ><view @tap="goCoupons"
        ><text>优惠券</text
        ><view class="menu__cell"
          ><text>{{
            couponReady
              ? `${usableCouponCount} 张可用` +
                (claimableCouponCount
                  ? ` · ${claimableCouponCount} 张待领取`
                  : "")
              : "—"
          }}</text
          ></view
        ></view
      ><view @tap="go(businessUrl('/pages/after-sales/index', businessType))"><text>售后与退款</text><view class="menu__cell"><text>查看申请与处理进度</text></view></view>
      <view @tap="go(businessUrl('/pages/messages/index', businessType))"><text>消息中心</text><view class="menu__cell"><text>订单与服务通知</text></view></view>
      <!-- IKAJT2：当前校区/切换入口，商品价格按校区生效 --><view @tap="go('/pages/campus/index')"
        ><text>当前校区</text
        ><view class="menu__cell"
          ><text>{{ campusName || (loaded ? "去选择" : "—") }}</text></view
        ></view
      ><view @tap="go('/pages/address/index')"
        ><text>寝室地址</text
        ><view class="menu__cell"
          ><text>{{ roomSummary || (loaded ? "去添加" : "—") }}</text
          ></view
        ></view
      ><!-- 进群入口（IKQXSD 统一）：校区配了售后福利群码才显示 --><view v-if="group" @tap="groupOpen = true"
        ><text>加入售后福利群</text
        ><view class="menu__cell"
          ><text>长按识别进群</text></view
        ></view
      ><view @tap="callService"
        ><text>电话客服</text
        ><view class="menu__cell"
          ><text>{{ SERVICE_HOURS }}</text></view
        ></view
      ><!-- #ifdef MP-WEIXIN -->
      <button class="menu__service" @tap="serviceOpen = true">
        <text>在线客服</text>
        <view class="menu__cell"
          ><text>微信内会话</text></view
        >
      </button>
      <!-- #endif -->
      <!-- #ifndef MP-WEIXIN -->
      <view @tap="onlineServiceFallback"
        ><text>在线客服</text
        ><view class="menu__cell"
          ><text>仅小程序可用</text></view
        ></view
      ><!-- #endif -->
      </view
    ><view class="brand-foot"
      ><text>不出寝｜食社</text
      ><text class="muted">校园零食日用，送到寝室</text></view
    ></view
  >
  <!-- 进群弹窗（IKAJSZ）：show-menu-by-longpress 让长按弹「识别二维码」 -->
  <view v-if="groupOpen && group" class="group-mask" @tap="groupOpen = false"
    ><view class="group-pop" @tap.stop
      ><text class="group-pop__title">售后福利群</text
      ><image
        class="group-pop__qr"
        :src="group"
        mode="widthFix"
        show-menu-by-longpress
      ></image
      ><!-- IKRSJ3 #114：文案校区可配（groupQrcodeTip），空=默认。注释插进
           排版链中间会吃掉链条产生游离 >（六复现）——注释后直接开新标签 -->
      <text class="group-pop__tip">{{
        campusStore.groupQrcodeTip || "长按识别二维码，加入群聊"
      }}</text
      ><button class="group-pop__close" @tap="groupOpen = false">
        我知道了 </button
      ></view
    ></view
  >
  <TabBar :current="3" />
  <CartOverlay v-if="channelKnown && businessType === 'day' && !contextError && !contextPending" />
  <ServiceSheet :visible="serviceOpen" :contact="serviceContact" @close="serviceOpen = false" />
</template>
<style scoped lang="scss">
@import "../../styles/theme.scss";
.profile {
  padding-top: calc(64rpx + env(safe-area-inset-top));
  /* 底部补偿（2026-08-23）：底部入口不被自绘 TabBar 压住 */
  padding-bottom: calc(140rpx + env(safe-area-inset-bottom));
  background: linear-gradient(180deg, #dff7e4 0, $paper 500rpx);
}
.profile__top {
  display: flex;
  align-items: center;
  gap: 24rpx;
}
.avatar {
  width: 112rpx;
  height: 112rpx;
  border-radius: 50%;
  background: linear-gradient(135deg, $primary, $primary-dark);
  color: #fff;
  border: 5rpx solid #fff;
  box-shadow: 0 12rpx 28rpx rgba(7, 136, 59, 0.2);
  display: flex;
  overflow: hidden;
  align-items: center;
  justify-content: center;
  font-size: 48rpx;
  font-weight: 900;
}
/* 真实头像图（IK9ROG）：铺满圆形容器 */
.avatar__img {
  width: 100%;
  height: 100%;
}
.name {
  display: block;
  font-size: 38rpx;
  font-weight: 900;
  margin-bottom: 8rpx;
}
.name-row {
  display: flex;
  align-items: center;
  gap: 14rpx;
  margin-bottom: 8rpx;
}
.name-row .name {
  margin-bottom: 0;
}
.name-row__edit {
  font-size: 21rpx;
  color: $primary-dark;
  background: $primary-soft;
  border-radius: 16rpx;
  padding: 4rpx 12rpx;
  white-space: nowrap;
}
.motto {
  color: $primary-dark;
  font-size: 46rpx;
  font-weight: 900;
  line-height: 1.45;
  margin: 56rpx 10rpx;
  letter-spacing: -2rpx;
}
.stats {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  padding: 28rpx 10rpx;
  text-align: center;
}
.stats > view + view {
  border-left: 2rpx solid $line;
}
.stats__value {
  display: block;
  font-size: 34rpx;
  color: $primary-dark;
  font-weight: 900;
  margin-bottom: 8rpx;
}
.menu {
  margin-top: 24rpx;
  padding: 4rpx 28rpx;
}
.menu > view {
  min-height: 106rpx;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20rpx;
  border-bottom: 2rpx solid $line;
  font-weight: 700;
}
.menu > view:last-child {
  border: none;
}
/* 行右侧元信息 + CSS 箭头（IK9SO3：› 在部分安卓字体缺字形显示为方框） */
.menu__cell {
  display: flex;
  align-items: center;
  gap: 10rpx;
}
.menu__cell text:first-child {
  color: #667069;
  font-size: 23rpx;
  font-weight: 400;
  text-align: right;
}
/* 在线客服（mp-weixin contact 按钮伪装成普通菜单行，视觉与 .menu > view 一致） */
.menu__service {
  width: 100%;
  min-height: 106rpx;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20rpx;
  border-bottom: 2rpx solid $line;
  margin: 0;
  padding: 0;
  background: transparent;
  border-radius: 0;
  color: inherit;
  font-size: inherit;
  font-weight: 700;
  line-height: inherit;
}
.menu__service text:last-child {
  color: #667069;
  font-size: 23rpx;
  font-weight: 400;
  text-align: right;
}
.menu__service .menu__cell text:first-child {
  color: #667069;
  font-size: 23rpx;
  font-weight: 400;
  text-align: right;
}
.menu__service:last-child {
  border: none;
}
.brand-foot {
  text-align: center;
  margin-top: 58rpx;
}
.brand-foot text {
  display: block;
  color: $primary-dark;
  font-weight: 900;
}
.brand-foot .muted {
  font-size: 22rpx;
  margin-top: 8rpx;
  font-weight: 400;
}
/* 进群弹窗（IKAJSZ）：居中卡片 + 长按识别二维码 */
.group-mask {
  position: fixed;
  inset: 0;
  background: rgba(10, 30, 18, 0.55);
  z-index: 30;
  display: flex;
  align-items: center;
  justify-content: center;
}
.group-pop {
  width: 560rpx;
  background: #fff;
  border-radius: 28rpx;
  padding: 40rpx 36rpx 30rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
}
.group-pop__title {
  font-size: 32rpx;
  font-weight: 900;
  color: $ink;
}
.group-pop__qr {
  width: 440rpx;
  margin: 28rpx 0 8rpx;
  border-radius: 12rpx;
}
.group-pop__tip {
  font-size: 24rpx;
  color: $muted;
  margin-bottom: 26rpx;
}
.group-pop__close {
  width: 100%;
  min-height: 84rpx;
  background: $primary-soft;
  border-radius: 20rpx;
  font-size: 28rpx;
  font-weight: 700;
  color: $primary-dark;
}
.group-pop__close::after {
  border: none;
}
/* ---------- IKU0KH 对齐配送端骨架屏标准：冷启动首屏占位（替代文案卡） ---------- */
.prof-skeleton__head {
  height: 200rpx;
  border-radius: 24rpx;
  background: linear-gradient(90deg, #edf2ed, #fff, #edf2ed);
  animation: prof-pulse 1.2s infinite;
}
.prof-skeleton__stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14rpx;
  margin-top: 22rpx;
}
.prof-skeleton__stat {
  height: 120rpx;
  border-radius: 20rpx;
  background: linear-gradient(90deg, #edf2ed, #fff, #edf2ed);
  animation: prof-pulse 1.2s infinite;
}
.prof-skeleton__row {
  height: 130rpx;
  margin-top: 22rpx;
  background: linear-gradient(90deg, #edf2ed, #fff, #edf2ed);
  animation: prof-pulse 1.2s infinite;
}
@keyframes prof-pulse {
  50% {
    opacity: 0.55;
  }
}
</style>
