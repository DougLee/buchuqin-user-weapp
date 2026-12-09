import { request } from "./request";
import type { WechatPayParams } from "../types";

export type ParcelMode = "downstairs" | "room";
export type ParcelSize = "small" | "medium" | "large";
export type OrderStatus =
  | "pending_payment"
  | "waiting"
  | "accepted"
  | "delivering"
  | "delivered"
  | "completed"
  | "closed";
export type ParcelRole = "buyer" | "runner";
export type OrderAction =
  | "accept"
  | "cancel"
  | "pay"
  | "tip"
  | "pickup"
  | "deliver"
  | "confirm"
  | "verify"
  | "correct"
  | "report"
  | "handoff-accept"
  | "handoff-ready";
export interface Station {
  id: string;
  name: string;
  needName?: boolean;
  needPhone?: boolean;
  open?: boolean;
}
export interface Building extends Station {
  downstairs: boolean;
  room: boolean;
  point: string;
  freeAccess: boolean;
  requirement?: string;
}
export interface Entry {
  enabled: boolean;
  open: boolean;
  verified: boolean;
  agreed: boolean;
  boundBuildingId?: string;
  service: {
    stations: Station[];
    buildings: Building[];
    prices: Record<ParcelSize, Record<ParcelMode, number>>;
    tips: number[];
    openAt?: string;
    closeAt?: string;
    pickupMinutes?: number;
  };
}
export interface QuoteInput {
  stationId: string;
  buildingId: string;
  size: ParcelSize;
  mode: ParcelMode;
  couponId?: string;
}
export interface ParcelQuote {
  fee: number;
  discount: number;
  payable: number;
}
export interface OrderInput extends QuoteInput {
  requestId: string;
  quotedFee: number;
  authorized: boolean;
  pickupCode: string;
  pickupName: string;
  pickupPhone: string;
  contactName: string;
  contactPhone: string;
  floor: string;
  room: string;
  pickupScreenshot?: string;
}
export interface ParcelOrder extends QuoteInput {
  id: string;
  buyerId?: string;
  runnerId?: string;
  formerRunner?: boolean;
  status: OrderStatus;
  stationName: string;
  buildingName: string;
  fee: number;
  discount: number;
  tip: number;
  reward: number;
  pickupCode?: string;
  pickupName?: string;
  pickupPhone?: string;
  contactName?: string;
  contactPhone?: string;
  floor?: string;
  room?: string;
  point?: string;
  receiptCode?: string;
  pickupScreenshot?: string;
  acceptedAt?: string;
  effectiveAt?: string;
  acceptBy?: string;
  pickupBy?: string;
  createdAt: string;
  completedAt?: string;
  pickupPhoto?: string;
  deliveryPhoto?: string;
  actions: OrderAction[];
  requirement?: string;
  payBy?: string;
  pickedAt?: string;
  deliveredAt?: string;
  tips?: number[];
  servicePhone?: string;
  gzhBound?: boolean;
  gzhQrcodeUrl?: string;
  issueStatus?: string;
  refunds?: { amount: number; status: string }[];
  events?: {
    id?: string;
    kind?: string;
    label?: string;
    text?: string;
    message?: string;
    createdAt?: string;
  }[];
}
export interface ParcelCoupon {
  id: string;
  name: string;
  amount: number;
  minSpend: number;
  status?: string;
  startsAt?: string;
  endsAt?: string;
  reason?: string;
}
export interface ParcelEarning {
  id?: string;
  orderId: string;
  amount: number;
  status: string;
  billPeriod?: string | null;
  createdAt?: string;
}
export interface ParcelEarningBill {
  id: string;
  campusName: string | null;
  period: string;
  status: string;
  payable: number;
  transferAmount: number | null;
  paidAt: string | null;
  transferRecordedAt: string | null;
  carryIn: number;
  carryOut: number;
  differencePeriod: string | null;
  differenceSources: { period: string; amount: number }[];
}
export interface Page<T> {
  list: T[];
  total: number;
  userBuildingId?: string | null;
  userBuildingName?: string;
}
interface Payment {
  payment?: WechatPayParams;
  paid?: boolean;
}
const enc = encodeURIComponent;
function query(values: Record<string, string | number | undefined>) {
  return Object.keys(values)
    .filter((k) => values[k] !== undefined && values[k] !== "")
    .map((k) => enc(k) + "=" + enc(String(values[k])))
    .join("&");
}
const get = <T>(route: string, silent = false) =>
  request<T>("/parcel" + route, { silent });
const post = <T>(route: string, data?: object) =>
  request<T>("/parcel" + route, { method: "POST", data });
export const parcelApi = {
  entry: (silent = false) => get<Entry>("/entry", silent),
  quote: (data: QuoteInput) => post<ParcelQuote>("/quote", data),
  create: (data: OrderInput) => post<ParcelOrder>("/orders", data),
  order: (id: string, silent = false) =>
    get<ParcelOrder>("/orders/" + enc(id), silent),
  orders: (role: ParcelRole, page = 1, active = false) =>
    get<Page<ParcelOrder>>(
      "/orders?" + query({ role, page, active: active ? "true" : undefined }),
    ),
  hall: (
    page = 1,
    filters: { stationId?: string; buildingId?: string; mode?: string } = {},
    options: { pageSize?: number; silent?: boolean } = {},
  ) =>
    get<Page<ParcelOrder>>(
      "/hall?" + query({ ...filters, page, pageSize: options.pageSize }),
      options.silent,
    ),
  act: (id: string, action: OrderAction, body?: object) =>
    post<ParcelOrder>("/orders/" + enc(id) + "/" + action, body),
  pay: (id: string) => post<Payment>("/orders/" + enc(id) + "/pay"),
  tip: (id: string, amount: number) =>
    post<Payment>("/orders/" + enc(id) + "/tip", { amount }),
  agree: () => post("/runner/agree"),
  bind: (buildingId: string) => post("/runner/bind", { buildingId }),
  coupons: () =>
    get<{ available: ParcelCoupon[]; owned: ParcelCoupon[] }>("/coupons"),
  claim: (id: string) => post("/coupons/" + enc(id) + "/claim"),
  earnings: (page = 1) =>
    get<Page<ParcelEarning>>("/earnings?" + query({ page })),
  earningBills: (page = 1) =>
    get<Page<ParcelEarningBill>>("/earnings?" + query({ view: "bills", page })),
};
