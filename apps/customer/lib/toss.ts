// 토스페이먼츠 결제창 (https://docs.tosspayments.com/sdk/v2/js)
// 1) 백엔드에 주문을 만든다 (금액은 서버가 정한다)  2) 결제창으로 이동한다
// 3) 결제가 끝나면 토스가 /payment/success 로 돌려보내고, 그 화면이 백엔드에 승인을 요청한다
// 결제창 SDK 는 브라우저용이라 지금은 웹에서만 된다 (폰 앱은 WebView 연동이 따로 필요하다)
import { Platform } from "react-native";
import { apiFetch } from "@/lib/api";
import { config } from "@/lib/config";
import type { TossOrderRead } from "@/types/api";

const SDK_URL = "https://js.tosspayments.com/v2/standard";

type TossPaymentsFactory = (clientKey: string) => {
  payment: (params: { customerKey: string }) => {
    requestPayment: (request: Record<string, unknown>) => Promise<void>;
  };
};

let sdk: Promise<TossPaymentsFactory> | null = null;

function loadSdk(): Promise<TossPaymentsFactory> {
  sdk ??= new Promise<TossPaymentsFactory>((resolve, reject) => {
    const ready = () => (window as unknown as { TossPayments?: TossPaymentsFactory }).TossPayments;
    if (ready()) return resolve(ready()!);
    const script = document.createElement("script");
    script.src = SDK_URL;
    script.onload = () => (ready() ? resolve(ready()!) : reject(new Error("결제창을 불러오지 못했습니다.")));
    script.onerror = () => { sdk = null; reject(new Error("결제창을 불러오지 못했습니다.")); };
    document.head.appendChild(script);
  });
  return sdk;
}

export function canPayInApp(): boolean {
  return Platform.OS === "web" && config.tossClientKey !== "";
}

/** 수강권 상품 결제를 시작한다. 결제창으로 넘어가므로, 성공하면 이 함수 뒤의 코드는 실행되지 않는다. */
export async function startPassPayment(passTypeId: number): Promise<void> {
  if (Platform.OS !== "web") throw new Error("앱 결제는 지금 웹에서만 할 수 있습니다.");
  if (!config.tossClientKey) throw new Error("결제가 설정되지 않았습니다.");

  const order = await apiFetch<TossOrderRead>("/payments/toss/orders", { method: "POST", body: { pass_type_id: passTypeId } });
  const TossPayments = await loadSdk();
  const origin = window.location.origin;
  await TossPayments(config.tossClientKey).payment({ customerKey: order.customer_key }).requestPayment({
    method: "CARD",
    amount: { currency: "KRW", value: order.amount },
    orderId: order.order_id,
    orderName: order.order_name,
    successUrl: `${origin}/payment/success`,
    failUrl: `${origin}/payment/fail`,
  });
}
