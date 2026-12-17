/** 微信登录换取临时 code（全端共用，request / bootCampus / session / parcel 复用） */
export function wxLoginCode(): Promise<string> {
  return new Promise((resolve, reject) => {
    if (typeof uni.login !== "function") {
      reject(new Error("uni.login 不可用"));
      return;
    }
    uni.login({
      provider: "weixin",
      success: (res) =>
        res?.code
          ? resolve(String(res.code))
          : reject(new Error("uni.login 未返回 code")),
      fail: reject,
    });
  });
}
