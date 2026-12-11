<script setup lang="ts">
import { computed, ref } from "vue";
import { onLoad, onShow } from "@dcloudio/uni-app";
import { api } from "../../api";
import { nightApi } from "../../api/night";
import { parcelApi, type ParcelCoupon } from "../../api/parcel";
import { resolveBusinessType, type BusinessType } from "../../utils/businessContext";
import { fenToYuan } from "../../utils/money";
import type { Coupon, UserCouponStatus } from "../../types";
import { setupDefaultShare } from "../../utils/share";
setupDefaultShare();
type CouponCard = Pick<Coupon, "id" | "name" | "amount" | "threshold" | "expiresAt"> &
  Partial<Pick<Coupon, "kind" | "remark">> & { source?: "shop" | "parcel" };
type Holding = { id: string; status: string; coupon: CouponCard; source?: "shop" | "parcel"; reason?: string };
const businessType = ref<BusinessType>("day");
const parcelVisible = ref(false);
const category = ref<"all" | "shop" | "parcel">("all");
let requestedType: unknown;
let generation = 0;
onLoad((query) => {
  requestedType = query?.businessType;
  if (query?.category === "parcel") category.value = "parcel";
});
/** IKTZ7J：日夜双 Tab 移除——渠道唯一来源=服务端当前业务态（onShow 判定），深链 businessType 仍显式生效 */
const claimable = ref<CouponCard[]>([]),
  mine = ref<Holding[]>([]),
  claiming = ref(""),
  loading = ref(true),
  error = ref(false);
const filteredClaimable = computed(() =>
  category.value === "all"
    ? claimable.value
    : claimable.value.filter((c) => (c.source || "shop") === category.value),
);
const filteredMine = computed(() =>
  category.value === "all"
    ? mine.value
    : mine.value.filter((c) => (c.source || "shop") === category.value),
);
function mapParcelTemplate(c: ParcelCoupon): CouponCard {
  return {
    id: c.id,
    name: c.name,
    amount: c.amount,
    threshold: c.minSpend || 0,
    expiresAt: c.endsAt || null,
    source: "parcel",
  };
}
function mapParcelOwned(c: ParcelCoupon): Holding {
  const s = c.status || "available";
  const normalized =
    s === "available" || s === "active" || s === "unused" || s === "ready"
      ? "claimed"
      : s === "redeemed"
        ? "used"
        : s;
  return {
    id: `parcel:${c.id}`,
    status: normalized,
    source: "parcel",
    reason: c.reason,
    coupon: mapParcelTemplate(c),
  };
}
const statusLabels: Record<UserCouponStatus, string> = {
  claimed: "未使用",
  locked: "下单锁定",
  used: "已使用",
  released: "已退回",
};
/** 券不可用行内标注（ADR-0005/IKA00Q）：过期置灰 + 状态改「已过期」，
 *  不再显示「未使用/去使用」误导；门槛原因在结算页券列表就地标差价。
 *  IKDCVO：长期券 expiresAt=null 永不过期 */
function expired(c: Holding) {
  return (
    !!c.coupon.expiresAt &&
    new Date(c.coupon.expiresAt).getTime() <= Date.now()
  );
}
/** IKDCVO：有效期文案——null = 长期有效 */
function expiryText(c: CouponCard) {
  return c.expiresAt ? `有效期至 ${c.expiresAt.slice(0, 10)}` : "长期有效";
}
/** IKDCVO：异业券到店展示，暂不核销不参与下单 */
function isPartner(c: CouponCard) {
  return c.kind === "partner";
}
function showPartnerTip() {
  uni.showToast({ title: "到店出示即可享受优惠", icon: "none" });
}
/** IKA57M：卡面右侧只留按钮——可用=「去使用」，不可用=置灰按钮显状态 */
function usable(c: Holding) {
  if (c.reason) return false;
  return (
    (c.status === "claimed" || c.status === "released") && !expired(c)
  );
}
function deadLabel(c: Holding) {
  if (c.reason) return c.reason;
  if (expired(c)) return "已过期";
  if (c.status === "used") return "已使用";
  if (c.status === "locked") return "下单锁定";
  return statusLabels[c.status as UserCouponStatus] || "暂不可用";
}
function useCoupon(c: Holding) {
  if (c.source === "parcel") {
    uni.navigateTo({ url: "/pages/parcel/create" });
    return;
  }
  uni.switchTab({
    url: businessType.value === "night" ? "/pages/index/index" : "/pages/category/index",
  });
}
onShow(load);
/**
 * silent（IKA08Y）：静默重拉不切骨架——领取成功后原地更新两列，
 * 消除整页闪断；状态仍以服务端返回为准（IK9SO0 原则不变）
 */
async function load(silent = false) {
  const requestGeneration = ++generation;
  const identity = uni.getStorageSync("token");
  if (!silent) {
    loading.value = true;
    error.value = false;
  }
  try {
    const type = await resolveBusinessType(requestedType);
    if (requestGeneration === generation) businessType.value = type;
    const [bundle, pEntry, pCoupons] = await Promise.all([
      type === "night" ? nightApi.coupons() : api.coupons(),
      parcelApi.entry(true).catch(() => null),
      parcelApi.coupons(true).catch(() => ({ available: [] as ParcelCoupon[], owned: [] as ParcelCoupon[] })),
    ]);
    if (requestGeneration !== generation || identity !== uni.getStorageSync("token")) return;
    businessType.value = type;
    const hasParcel =
      pEntry?.enabled === true ||
      pCoupons.available.length > 0 ||
      pCoupons.owned.length > 0;
    parcelVisible.value = hasParcel;
    if (!hasParcel && category.value === "parcel") category.value = "all";
    claimable.value = [
      ...bundle.claimable.map((c) => ({ ...c, source: "shop" as const })),
      ...(hasParcel ? pCoupons.available.map(mapParcelTemplate) : []),
    ];
    mine.value = [
      ...bundle.mine.map((h) => ({ ...h, source: "shop" as const })),
      ...(hasParcel ? pCoupons.owned.map(mapParcelOwned) : []),
    ];
  } catch (e) {
    // ADR-0005(IKA00Q)：仅网络/服务故障进整页错误态，业务拒绝由 request 层 toast
    if (requestGeneration === generation && !silent) error.value = true;
  } finally {
    if (requestGeneration === generation && !silent) loading.value = false;
  }
}
async function claim(coupon: CouponCard) {
  if (claiming.value) return;
  claiming.value = coupon.id;
  try {
    if (coupon.source === "parcel") {
      await parcelApi.claim(coupon.id);
    } else {
      const type = businessType.value;
      await (type === "night" ? nightApi.claimCoupon(coupon.id) : api.claimCoupon(coupon.id));
    }
    uni.showToast({ title: "领取成功", icon: "success" });
    await load(true);
  } catch {
    /* request 层已 toast 业务错误（重复领取/库存不足等） */
  } finally {
    claiming.value = "";
  }
}
</script>
<template>
  <view class="page"
    ><view v-if="error" class="cp-retry card" @tap="load()"
      ><text class="cp-retry__title">优惠券加载失败</text
      ><text class="muted">网络异常，点击重试</text></view
    ><view v-else-if="loading" class="cp-skeleton"
      ><view v-for="n in 3" :key="n" class="skeleton-block" /></view
    ><template v-else
    ><view v-if="parcelVisible" class="cp-cats">
      <view class="cp-cat" :class="{ active: category === 'all' }" @tap="category = 'all'">全部</view>
      <view class="cp-cat" :class="{ active: category === 'shop' }" @tap="category = 'shop'">{{ businessType === 'night' ? '夜宵券' : '商城券' }}</view>
      <view class="cp-cat" :class="{ active: category === 'parcel' }" @tap="category = 'parcel'">跑腿券</view>
    </view
    ><template v-if="filteredClaimable.length"
      ><view class="section-title"
        ><text class="section-title__main">可以领的券</text></view
      ><view class="coupon card" :class="{ 'coupon--parcel': c.source === 'parcel' }" v-for="c in filteredClaimable" :key="`${c.source || 'shop'}:${c.id}`"
        ><!-- 金额列（IKA08W）：外层满高居中，内层基线对齐；异业券两态（IKDCVO） --><view
          class="coupon__money"
          ><view v-if="isPartner(c)" class="coupon__money-kind"
            ><text>异业</text
            ><text>券</text></view
          ><view v-else class="coupon__money-inner"
            ><text class="symbol">¥</text
            ><text>{{ fenToYuan(c.amount) }}</text></view
          ></view
        ><view class="coupon__body"
          ><view class="coupon__name-row"><text v-if="parcelVisible" class="coupon__tag" :class="{ 'coupon__tag--parcel': c.source === 'parcel' }">{{ c.source === 'parcel' ? '跑腿券' : '商城券' }}</text><text class="coupon__name">{{ c.name }}</text></view
          ><text v-if="isPartner(c)" class="muted">{{ c.remark }}</text
          ><text v-else class="muted"
          >{{ c.threshold > 0 ? `满 ${fenToYuan(c.threshold)} 元可用` : '无门槛可用' }}</text
          ><text class="coupon__date">{{ expiryText(c) }}</text
          ></view
        ><button
          :disabled="claiming === c.id"
          @tap="claim(c)"
        >
          {{ claiming === c.id ? "领取中…" : "领取" }}
        </button></view
      ></template
    ><view class="section-title"
      ><text class="section-title__main">我的优惠券</text></view
    ><view v-if="filteredMine.length"
      ><view
        class="coupon card"
        v-for="c in filteredMine"
        :key="c.id"
        :class="{ 'coupon--dead': !usable(c), 'coupon--parcel': c.source === 'parcel' }"
        ><!-- 金额列（IKA08W 重开）：格子满高由 grid stretch 保证；异业券两态 --><view
          class="coupon__money"
          ><view v-if="isPartner(c.coupon)" class="coupon__money-kind"
            ><text>异业</text
            ><text>券</text></view
          ><view v-else class="coupon__money-inner"
            ><text class="symbol">¥</text
            ><text>{{ fenToYuan(c.coupon.amount) }}</text></view
          ></view
        ><view class="coupon__body"
          ><!-- IKA57M：状态文字移出卡面（与按钮重叠），只留在按钮上 --><view class="coupon__name-row"><text v-if="parcelVisible" class="coupon__tag" :class="{ 'coupon__tag--parcel': c.source === 'parcel' }">{{ c.source === 'parcel' ? '跑腿券' : '商城券' }}</text><text
            class="coupon__name"
            >{{ c.coupon.name }}</text></view
          ><text v-if="isPartner(c.coupon)" class="muted">{{
            c.coupon.remark
          }}</text
          ><text v-else class="muted"
          >{{ c.coupon.threshold > 0 ? `满 ${fenToYuan(c.coupon.threshold)} 元可用` : '无门槛可用' }}</text
          ><text class="coupon__date">{{ expiryText(c.coupon) }}</text
          ></view
        ><!-- IKA57M：右侧只显示按钮；不可用置灰 + 按钮文字显状态；
             异业券（IKDCVO）不参与下单，可用态按钮「到店出示」 --><button
          v-if="usable(c) && !isPartner(c.coupon)"
          @tap="useCoupon(c)"
        >
          去使用
        </button>
        <button
          v-else-if="usable(c) && isPartner(c.coupon)"
          @tap="showPartnerTip"
        >
          到店出示
        </button>
        <button v-else class="coupon__btn-dead" disabled>
          {{ deadLabel(c) }}
        </button></view
      ></view
    ><view v-else class="empty card"
      ><text>{{
        claimable.length
          ? "还没有优惠券，先去上面领一张吧"
          : "还没有优惠券，去下单解锁更多福利吧"
      }}</text></view
    ><view class="rules"
      ><text class="rules__title">使用说明</text
      ><text>· 每笔订单最多使用一张优惠券</text
      ><text>{{ businessType === 'night' ? '· 仅限本校区夜宵店适用商品' : '· 仅限本校区白天店适用商品' }}</text
      ><text>· 退款是否返券以活动规则为准</text></view
    ></template
    ></view
  >
</template>
<style scoped lang="scss">
@import "../../styles/theme.scss";
.cp-cats {
  display: flex;
  gap: 14rpx;
  margin-bottom: 24rpx;
}
.cp-cat {
  padding: 12rpx 28rpx;
  border-radius: 999rpx;
  background: #eaf1ec;
  color: #43574b;
  font-size: 25rpx;
  font-weight: 700;
}
.cp-cat.active {
  background: #169e4b;
  color: #ffffff;
}
.coupon--parcel {
  border-color: #cfe4d6;
}
.coupon--parcel .coupon__money {
  background: #e7f6ec;
  color: #0f7a38;
}
.coupon__name-row {
  display: flex;
  align-items: center;
  gap: 10rpx;
  margin-bottom: 8rpx;
}
.coupon__name-row .coupon__name {
  margin-bottom: 0;
}
.coupon__tag {
  flex: none;
  font-size: 20rpx;
  font-weight: 700;
  padding: 3rpx 10rpx;
  border-radius: 8rpx;
  background: #eef4ef;
  color: #43574b;
}
.coupon__tag--parcel {
  background: #e6f7ec;
  color: #0f7a38;
}
.coupon {
  display: grid;
  grid-template-columns: 150rpx 1fr auto;
  /* IKA08W 重开：格子满高（stretch），金额条通底；之前 center 收缩成内容高，
     叠加 height:100% 在 wx 渲染不稳定 → 金额列整体偏移 */
  align-items: stretch;
  min-height: 190rpx;
  margin-bottom: 22rpx;
  overflow: hidden;
  border: 2rpx solid rgba(37, 185, 90, 0.12);
}
.coupon__money {
  background: linear-gradient(135deg, $primary, $primary-dark);
  color: #fff;
  /* 格子已满高，本层只负责垂直居中；基线对齐交给内层 */
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 52rpx;
  font-weight: 900;
}
.coupon__money-inner {
  display: flex;
  /* IK9SO0：¥ 与金额基线对齐，比例协调（原 24/64 失衡） */
  align-items: baseline;
  gap: 4rpx;
}
/* IKDCVO：异业券金额位两态——无面额，改「异业/券」两行标识 */
.coupon__money-kind {
  display: flex;
  flex-direction: column;
  align-items: center;
  line-height: 1.25;
  font-size: 34rpx;
  font-weight: 900;
  letter-spacing: 4rpx;
}
.symbol {
  font-size: 30rpx;
  font-weight: 800;
}
.coupon__body {
  padding: 22rpx;
  /* IKA08W 重开：卡体内容同样纵向居中，左右视觉平衡 */
  display: flex;
  flex-direction: column;
  justify-content: center;
}
.coupon__name,
.coupon__date {
  display: block;
}
.coupon__name {
  font-size: 30rpx;
  font-weight: 900;
  margin-bottom: 8rpx;
}
/* 过期券置灰（ADR-0005/IKA00Q）：整体降透明度，金额面去色 */
.coupon--dead {
  opacity: 0.55;
}
.coupon--dead .coupon__money {
  background: linear-gradient(135deg, #aeb8b2, #97a49c);
}
.coupon__date {
  font-size: 20rpx;
  color: #667069;
  margin-top: 18rpx;
}
.coupon button {
  min-height: 68rpx;
  margin-right: 20rpx;
  /* stretch 下防止按钮被拉满行高 */
  align-self: center;
  background: $primary-soft;
  color: $primary-dark;
  border: 2rpx solid $primary;
  border-radius: 34rpx;
  font-size: 22rpx;
  font-weight: 800;
}
/* IKA57M：不可用券的置灰按钮（已使用/已过期/下单锁定），文字即状态 */
.coupon button.coupon__btn-dead {
  background: $line;
  color: $muted;
  border-color: $line;
}
.empty {
  padding: 60rpx 30rpx;
  text-align: center;
  color: #667069;
  font-size: 25rpx;
}
.rules {
  margin-top: 42rpx;
  padding: 26rpx;
  background: #fff;
  border-radius: 24rpx;
  color: #667069;
  font-size: 24rpx;
  line-height: 1.9;
}
.rules text {
  display: block;
}
.rules__title {
  color: $ink;
  font-size: 30rpx;
  font-weight: 900;
  margin-bottom: 10rpx;
}
.cp-retry {
  padding: 110rpx 30rpx;
  text-align: center;
}
.cp-retry__title {
  display: block;
  font-weight: 900;
  color: $primary-dark;
  margin-bottom: 8rpx;
}
.cp-skeleton .skeleton-block {
  height: 190rpx;
  border-radius: 28rpx;
  margin-bottom: 22rpx;
  background: linear-gradient(90deg, #edf2ed, #fff, #edf2ed);
  animation: cp-pulse 1.2s infinite;
}
@keyframes cp-pulse {
  50% {
    opacity: 0.55;
  }
}
</style>
