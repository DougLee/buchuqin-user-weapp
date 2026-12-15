import { BASE_URL } from "../../api/base";
import type { ApiResult } from "../../types";
const photoPath = (order: string) =>
  BASE_URL + "/parcel/orders/" + encodeURIComponent(order) + "/photos";
const token = () => String(uni.getStorageSync("token") || "");
export function choosePhoto(live: boolean): Promise<string> {
  return new Promise((resolve, reject) =>
    uni.chooseImage({
      count: 1,
      sourceType: live ? ["camera"] : ["album", "camera"],
      sizeType: ["compressed"],
      success: (r) =>
        resolve(
          Array.isArray(r.tempFilePaths)
            ? r.tempFilePaths[0]!
            : r.tempFilePaths,
        ),
      fail: reject,
    }),
  );
}
export function choosePhotos(maxCount = 9): Promise<string[]> {
  return new Promise((resolve, reject) =>
    uni.chooseImage({
      count: Math.max(1, Math.min(9, maxCount)),
      sourceType: ["album", "camera"],
      sizeType: ["compressed"],
      success: (r) =>
        resolve(
          Array.isArray(r.tempFilePaths)
            ? r.tempFilePaths.filter(Boolean)
            : r.tempFilePaths
              ? [r.tempFilePaths]
              : [],
        ),
      fail: reject,
    }),
  );
}
export function uploadParcelPhoto(
  order: string | null,
  path: string,
  stage: string,
): Promise<string> {
  const owner = token();
  if (!owner) return Promise.reject(new Error("请重新登录"));
  return new Promise((resolve, reject) =>
    uni.uploadFile({
      url: order ? photoPath(order) : BASE_URL + "/parcel/photos",
      filePath: path,
      name: "file",
      formData: { stage },
      header: { Authorization: "Bearer " + owner },
      success: (r) => {
        if (owner !== token()) {
          reject(new Error("账号已切换"));
          return;
        }
        try {
          const b = JSON.parse(r.data) as ApiResult<{ id: string }>;
          if (
            r.statusCode < 200 ||
            r.statusCode >= 300 ||
            b.code !== 0 ||
            !b.data?.id
          )
            throw Error(b.message || "照片上传失败");
          resolve(b.data.id);
        } catch (e) {
          reject(e);
        }
      },
      fail: () => reject(new Error("照片上传失败，请重试")),
    }),
  );
}
export interface PickupOcrResult {
  available: boolean;
  pickupCode: string;
  pickupCodes?: string[];
  phoneTail: string;
  phone: string;
  message?: string;
}
export function ocrPickupPhoto(path: string): Promise<PickupOcrResult> {
  const owner = token();
  if (!owner) {
    return Promise.resolve({
      available: false,
      pickupCode: "",
      phoneTail: "",
      phone: "",
      message: "请重新登录",
    });
  }
  return new Promise((resolve) =>
    uni.uploadFile({
      url: BASE_URL + "/parcel/ocr-pickup",
      filePath: path,
      name: "file",
      header: { Authorization: "Bearer " + owner },
      success: (r) => {
        if (owner !== token()) {
          resolve({
            available: false,
            pickupCode: "",
            phoneTail: "",
            phone: "",
          });
          return;
        }
        try {
          const b = JSON.parse(r.data) as ApiResult<PickupOcrResult>;
          if (
            r.statusCode >= 200 &&
            r.statusCode < 300 &&
            b.code === 0 &&
            b.data
          ) {
            const codes = Array.isArray(b.data.pickupCodes)
              ? b.data.pickupCodes.map((c) => String(c || "").trim()).filter(Boolean)
              : [];
            const first = String(b.data.pickupCode || codes[0] || "");
            resolve({
              available: Boolean(b.data.available),
              pickupCode: first,
              pickupCodes: codes.length ? codes : first ? [first] : [],
              phoneTail: String(b.data.phoneTail || ""),
              phone: String(b.data.phone || ""),
              message: b.data.message,
            });
            return;
          }
          resolve({
            available: false,
            pickupCode: "",
            phoneTail: "",
            phone: "",
            message: b?.message || "暂未识别出信息，请手动核对",
          });
        } catch {
          resolve({
            available: false,
            pickupCode: "",
            phoneTail: "",
            phone: "",
            message: "暂未识别出信息，请手动核对",
          });
        }
      },
      fail: () =>
        resolve({
          available: false,
          pickupCode: "",
          phoneTail: "",
          phone: "",
          message: "截图识别暂不可用，请手动填写",
        }),
    }),
  );
}
export function downloadPhoto(order: string, id: string): Promise<string> {
  const owner = token();
  if (!owner) return Promise.reject(new Error("请重新登录"));
  return new Promise((resolve, reject) =>
    uni.downloadFile({
      url: photoPath(order) + "/" + encodeURIComponent(id),
      header: { Authorization: "Bearer " + owner },
      success: (r) => {
        if (owner === token() && r.statusCode === 200) resolve(r.tempFilePath);
        else reject(new Error("当前无法查看这张照片"));
      },
      fail: () => reject(new Error("照片加载失败，请重试")),
    }),
  );
}
