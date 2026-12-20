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
function compressPhoto(path: string): Promise<string> {
  return new Promise((resolve) => {
    if (typeof uni.compressImage !== "function") {
      resolve(path);
      return;
    }
    uni.compressImage({
      src: path,
      quality: 75,
      compressedWidth: 1600,
      success: (r) => resolve(r?.tempFilePath || path),
      fail: () => resolve(path),
    });
  });
}

function uploadOnce(
  url: string,
  filePath: string,
  stage: string,
  owner: string,
): Promise<{ id?: string; retryable?: boolean; message?: string }> {
  return new Promise((resolve) =>
    uni.uploadFile({
      url,
      filePath,
      name: "file",
      timeout: 45000,
      formData: { stage },
      header: { Authorization: "Bearer " + owner },
      success: (r) => {
        if (owner !== token()) {
          resolve({ message: "账号已切换", retryable: false });
          return;
        }
        try {
          const b = JSON.parse(r.data) as ApiResult<{ id: string }>;
          if (r.statusCode >= 200 && r.statusCode < 300 && b.code === 0 && b.data?.id) {
            resolve({ id: b.data.id });
            return;
          }
          resolve({
            message: b?.message || (r.statusCode === 413 ? "照片体积过大，请重拍" : `上传失败(${r.statusCode})`),
            retryable: r.statusCode >= 500 || r.statusCode === 429 || r.statusCode === 408,
          });
        } catch {
          resolve({
            message: r.statusCode === 413 ? "照片体积过大，请重拍" : `照片上传异常(${r.statusCode})`,
            retryable: r.statusCode >= 500,
          });
        }
      },
      fail: () => resolve({ message: "网络波动导致上传失败，请重试", retryable: true }),
    }),
  );
}

export async function uploadParcelPhoto(
  order: string | null,
  path: string,
  stage: string,
): Promise<string> {
  const owner = token();
  if (!owner) throw new Error("请重新登录");
  const url = order ? photoPath(order) : BASE_URL + "/parcel/photos";
  const filePath = await compressPhoto(path);
  let lastError = "照片上传失败，请重试";
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) {
      await new Promise((r) => setTimeout(r, 600 * attempt));
    }
    const res = await uploadOnce(url, filePath, stage, owner);
    if (res.id) return res.id;
    lastError = res.message || lastError;
    if (!res.retryable) break;
  }
  throw new Error(lastError);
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
