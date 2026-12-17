import type { WechatPayParams } from "../types";

export interface LocalPreviewPayOptions {
  orderId: string;
  endpoint: string;
  content: string;
  errorMessage: string;
}

/** 微信收银台统一封装（白天 / 夜宵 / 跑腿共用） */
export function requestWechatPay(params: WechatPayParams): Promise<void> {
  return new Promise((resolve, reject) =>
    uni.requestPayment({
      provider: "wxpay",
      timeStamp: params.timeStamp,
      nonceStr: params.nonceStr,
      package: params.package,
      signType: params.signType,
      paySign: params.paySign,
      success: () => resolve(),
      fail: reject,
    }),
  );
}

/**
 * 拉起微信支付（含开发环境 H5 本地预览模拟分支）。
 * 返回 true 表示支付完成，false 表示用户取消或失败。
 */
export async function executeWechatPay(
  params: WechatPayParams,
  preview?: LocalPreviewPayOptions,
): Promise<boolean> {
  try {
    // #ifdef H5
    if (
      preview &&
      import.meta.env.DEV &&
      import.meta.env.VITE_NIGHT_LOCAL_PREVIEW === "true" &&
      params.appId === "LOCAL_PREVIEW_ONLY"
    ) {
      const choice = await uni.showModal({
        title: "本机模拟支付",
        content: preview.content,
        confirmText: "模拟支付",
        cancelText: "取消",
      });
      if (!choice.confirm) return false;
      const response = await fetch(preview.endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: preview.orderId }),
      });
      if (!response.ok) throw new Error(preview.errorMessage);
      return true;
    }
    // #endif
    await requestWechatPay(params);
    return true;
  } catch {
    return false;
  }
}
