<script setup lang="ts">
import { computed, ref } from "vue";
import { onLoad, onShow, onHide, onShareAppMessage, onShareTimeline } from "@dcloudio/uni-app";
import { nightApi } from "../../api/night";
import { createBusinessRequestScope } from "../../utils/businessContext";
import { useVisibleNow } from "../../utils/visibleNow";
import { track } from "../../utils/track";
import PhoneGate from "../../components/PhoneGate.vue";
import ProductDetailView from "../../components/ProductDetailView.vue";
import ServiceSheet from "../../components/ServiceSheet.vue";
import { useNightCartStore } from "../../stores/nightCart";
import { useSessionStore } from "../../stores/session";
import { fenToYuan } from "../../utils/money";
import { PROMO_TAG } from "../../utils/promotion";
import type { NightProduct } from "../../types/night";

/**
 * 夜宵商品详情页（IKU0KZ 道哥 2026-11-09）：与白天详情页同构——多图轮播/
 * 价格（秒杀生效价）/促销倒计时/售罄与限购标注/服务保障/临期合规/商品介绍/
 * 底栏客服+分享+购物车+加购。数据源=本店货架（storeProducts 按 id 取行，
 * 夜店商品量小单次请求够用，后端零改动）；加购走夜宵购物车，口径与货架一致。
 */
const cart = useNightCartStore();
const session = useSessionStore();
const storeId = ref("");
const buildingId = ref("");
const productId = ref("");
const promotionId = ref("");
const scope = createBusinessRequestScope();
const identity = () => `${uni.getStorageSync("token") || ""}:${uni.getStorageSync("nightCartOwner") || ""}`;
let loadedIdentity = "";
onHide(() => { scope.invalidate(); storeOpen.value = false; });
onShow(() => { if (productId.value) void load(); });
const product = ref<NightProduct>();
const loading = ref(true);
const error = ref(false);
/* 促销倒计时：详情页秒级跳动，离开页面即清（同白天详情页） */
const now = useVisibleNow();
onLoad((q) => {
  storeId.value = String(q?.storeId || "");
  buildingId.value = String(q?.buildingId || "");
  productId.value = String(q?.id || "");
  promotionId.value = String(q?.promotionId || "");
  track("page_view", "night-product");
});
async function load() {
  if (!storeId.value || !productId.value) {
    error.value = true;
    loading.value = false;
    return;
  }
  let current = scope.begin();
  loading.value = true;
  error.value = false;
  storeOpen.value = false;
  product.value = undefined;
  try {
    await session.ensureLogin();
    // 登录可能更新 token：在登录完成后重新绑定请求身份。
    if (!current.isLatest()) return;
    current = scope.begin();
    const [detail, rows] = await Promise.all([
      nightApi.storeDetail(storeId.value), nightApi.storeProducts(storeId.value),
    ]);
    if (!current()) return;
    const row = rows.find(p => p.id === productId.value);
    if (!row || (promotionId.value && row.seckill?.id !== promotionId.value)) {
      error.value = true;
      return;
    }
    product.value = { ...row, asSeckill: !!promotionId.value };
    buildingId.value = detail.buildingId;
    storeOpen.value = detail.state === "open";
    loadedIdentity = identity();
  } catch {
    if (current.isLatest()) error.value = true;
  } finally {
    if (current.isLatest()) {
      loading.value = false;
      if (!current()) error.value = true;
    }
  }
}
/** 生效价（秒杀口径同首页/货架）：秒杀身份行价格=秒杀价，划线=夜售价 */
const onSeckill = computed(
  () => !!product.value?.asSeckill && !!product.value?.seckill,
);
const price = computed(() =>
  onSeckill.value && product.value?.seckill
    ? product.value.seckill.price
    : product.value?.price ?? 0,
);
const originalPrice = computed(() => {
  const p = product.value;
  if (!p) return 0;
  return onSeckill.value ? p.price : p.originalPrice ?? 0;
});
/** 促销/秒杀倒计时统一挂 promotion 位（秒杀价签与倒计时同源展示） */
const promo = computed(() => {
  const p = product.value;
  if (!p) return null;
  if (onSeckill.value && p.seckill)
    return { type: "seckill", endsAt: p.seckill.endsAt };
  return p.promotion;
});
/** 详情多图（IK9SNR 同口径）：images[] 优先，无则退单图 */
const gallery = computed(() => {
  const images = (product.value?.images ?? []).filter(
    (url): url is string => typeof url === "string" && !!url,
  );
  return images.length
    ? images
    : product.value?.image
      ? [product.value.image]
      : [];
});
const soldOut = computed(() => !!product.value?.soldOut);
const stockHint = computed(() => {
  const rest = product.value?.stock ?? 0;
  return rest > 0 && rest <= 5 ? `仅剩 ${rest} 件` : "";
});
/** 限购标注：周期限购常驻；秒杀生效时常驻「每人限购 1 件」（同白天） */
const limitText = computed(() => {
  const p = product.value;
  if (!p) return "";
  if (onSeckill.value) return "每人限购 1 件";
  if (p.purchaseLimitMeta)
    return (
      (({ once: "每人终身", weekly: "每人每周", monthly: "每人每月" } as Record<
        string,
        string
      >)[p.purchaseLimitMeta.kind] || "每人") + `限购 ${p.purchaseLimitMeta.qty} 件`
    );
  return "";
});
/** 店铺营业态：休息中可看详情，加购拦截（服务端窗口校验兜底） */
const storeOpen = ref(false);
const qty = computed(() =>
  product.value
    ? cart.quantityOf(
        storeId.value,
        product.value.id,
        onSeckill.value,
        onSeckill.value ? product.value.seckill?.id : undefined,
      )
    : 0,
);
const add = async () => {
  const p = product.value;
  if (!p || loading.value || error.value) return;
  if (loadedIdentity !== identity()) {
    error.value = true; storeOpen.value = false;
    return;
  }
  if (!storeOpen.value) {
    uni.showToast({ title: "店铺休息中，开门后再来选购", icon: "none" });
    return;
  }
  if (onSeckill.value && p.seckill && new Date(p.seckill.endsAt).getTime() <= Date.now()) {
    uni.showToast({ title: "秒杀活动已结束，请刷新店铺", icon: "none" });
    return;
  }
  if (soldOut.value || qty.value >= Math.min(p.stock, onSeckill.value ? 1 : 999, p.purchaseLimitMeta?.qty ?? 999)) {
    uni.showToast({ title: p.stock ? "已达到可购数量" : "已抢完，看看别的吧", icon: "none" });
    return;
  }
  if (session.needsPhone) {
    phoneGateOpen.value = true;
    return;
  }
  const result = cart.setQuantity(
    { id: storeId.value, buildingId: buildingId.value, buildingName: "" },
    onSeckill.value && p.seckill
      ? { ...p, asSeckill: true, price: p.seckill.price, originalPrice: p.price, promotion: { ...p.seckill, type: "seckill" } }
      : p,
    qty.value + 1,
  );
  if (result === false) {
    uni.showToast({
      title:
        onSeckill.value &&
        cart.linesOf(storeId.value).some((l) => l.asSeckill && l.productId !== p.id)
          ? "每单仅支持一种秒杀商品"
          : "请先移除购物车中的该商品，再切换购买方式",
      icon: "none",
    });
    return;
  }
  uni.showToast({ title: "已放进购物车", icon: "success" });
};
const phoneGateOpen = ref(false);
const onPhoneBound = () => {
  phoneGateOpen.value = false;
  void add();
};
/** 购物车入口：夜场无弹层（与首页同口径），跳购物车 Tab */
const goCart = () => uni.switchTab({ url: "/pages/cart/index" });
/** 分享：落首页（businessType=night），接收者按地址定店（与夜分享链路一致） */
onShareAppMessage(() => {
  track("share", productId.value);
  const p = product.value;
  const c = session.user?.campusId;
  if (!p)
    return {
      title: "本楼夜宵店，好物送到寝室",
      path: c ? `/pages/index/index?campus=${c}&businessType=night` : "/pages/index/index?businessType=night",
    };
  return {
    title: `¥${fenToYuan(price.value)} ${p.name} 点击抢购>>`,
    path: c ? `/pages/index/index?campus=${c}&businessType=night` : "/pages/index/index?businessType=night",
    imageUrl: p.image || undefined,
  };
});
onShareTimeline(() => {
  const p = product.value;
  const c = session.user?.campusId;
  if (!p) return { title: "本楼夜宵店，好物送到寝室" };
  return {
    title: `¥${fenToYuan(price.value)} ${p.name} 点击抢购>>`,
    query: c ? `campus=${c}&businessType=night` : "businessType=night",
  };
});
const serviceOpen = ref(false);
const NIGHT_GUARANTEES = [
  { title: "本楼夜宵店现货", sub: "楼长备足才开门营业" },
  { title: "下单即送", sub: "楼长亲自送到寝室" },
];
</script>
<template>
  <ProductDetailView
    :loading="loading"
    :error="error"
    :has-product="!!product"
    :gallery="gallery"
    :name="product?.name || ''"
    :subtitle="product?.subtitle || ''"
    :visual-tag="promo ? PROMO_TAG[promo.type] : ''"
    :visual-tag-promo="!!promo"
    :price="price"
    :original-price="originalPrice"
    :show-original-price="originalPrice > price"
    :promo="promo"
    :now="now"
    :sold-out="soldOut"
    :stock-hint="stockHint"
    :limit-text="limitText"
    :guarantees="NIGHT_GUARANTEES"
    :description="product?.description || ''"
    :extra-note="limitText && product?.purchaseLimitMeta ? '含待支付订单计算限购；未支付订单超时关单后额度自动释放。' : ''"
    story-eyebrow="本楼夜宵店"
    story-title="夜里饿了，不用下楼。"
    story-desc="楼长自营本楼夜宵店，营业中下单，直接送到你的寝室门口。"
    :cart-count="cart.countOf(storeId)"
    :cta-label="soldOut ? '已抢完' : '加入购物车'"
    :cta-disabled="soldOut"
    @retry="load"
    @service="serviceOpen = true"
    @cart="goCart"
    @add="add"
  />
  <PhoneGate
    v-if="phoneGateOpen && session.needsPhone"
    @bound="onPhoneBound"
    @close="phoneGateOpen = false"
  />
  <ServiceSheet :visible="serviceOpen" @close="serviceOpen = false" />
</template>
