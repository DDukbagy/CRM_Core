// 로그인(이메일 인증 코드)·로그아웃 서버 액션: 세션 쿠키는 서버가 HttpOnly 로 쓰고 지운다
"use server";

import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { pickRedirectPath, sanitizeNext } from "./redirect";

const ROLE_UNAVAILABLE = "권한 정보를 불러오지 못했습니다. 다시 로그인 해주세요.";
const CUSTOMER_NOT_ALLOWED = "일반 회원은 관리자 웹페이지에 접속할 수 없습니다.";

function loginUrl(error: string, next: string | null) {
  const params = new URLSearchParams({ error });
  if (next) params.set("next", next);
  return `/login?${params.toString()}`;
}

/**
 * 로그인한 사용자의 역할을 백엔드에서 읽는다 (서버에서 서버로 호출, 브라우저에 백엔드 주소를 노출하지 않음).
 * 등록된 이메일이면 백엔드가 이때 사용자를 만든다. 등록되지 않은 이메일이면 403 과 이유를 준다.
 */
async function fetchMyRole(accessToken: string): Promise<{ role: string | null; denied?: string }> {
  const base = process.env.API_BASE_URL;
  if (!base) return { role: null };

  try {
    const res = await fetch(`${base.replace(/\/$/, "")}/users/me`, {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    });
    if (res.status === 403) {
      const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      return { role: null, denied: body?.error?.message ?? "이용할 수 없는 계정입니다." };
    }
    if (!res.ok) return { role: null };
    const data = (await res.json()) as { role?: string };
    return { role: data.role ?? null };
  } catch {
    return { role: null };
  }
}

function codeUrl(email: string, next: string | null, error?: string) {
  const params = new URLSearchParams({ step: "code", email });
  if (next) params.set("next", next);
  if (error) params.set("error", error);
  return `/login?${params.toString()}`;
}

const EMAIL_FORMAT = /^[A-Za-z0-9_%+-]+(\.[A-Za-z0-9_%+-]+)*@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;

/** 1단계: 등록된 이메일로 인증 코드를 보낸다 (비밀번호는 쓰지 않는다) */
export async function requestCodeAction(formData: FormData) {
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const next = sanitizeNext(String(formData.get("next") || "") || null);
  if (!EMAIL_FORMAT.test(email)) redirect(loginUrl("이메일 주소를 확인해 주세요.", next));

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
  if (error) {
    const limited = /rate limit|security purposes/i.test(error.message);
    redirect(loginUrl(limited ? "잠시 후 다시 요청해 주세요." : "인증 코드를 보내지 못했습니다.", next));
  }
  redirect(codeUrl(email, next));
}

/** 2단계: 메일로 받은 코드를 확인하고 역할에 맞는 화면으로 보낸다 */
export async function verifyCodeAction(formData: FormData) {
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const token = String(formData.get("code") || "").replace(/\D/g, "");
  const next = sanitizeNext(String(formData.get("next") || "") || null);
  if (token.length < 6) redirect(codeUrl(email, next, "메일로 받은 인증 코드를 입력해 주세요."));

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.verifyOtp({ email, token, type: "email" });
  if (error || !data.session) {
    redirect(codeUrl(email, next, "인증 코드가 맞지 않거나 시간이 지났습니다."));
  }

  const { role, denied } = await fetchMyRole(data.session.access_token);
  if (!role) {
    await supabase.auth.signOut({ scope: "local" });
    redirect(loginUrl(denied ?? ROLE_UNAVAILABLE, next));
  }

  const target = pickRedirectPath(role, next);
  if (!target) {
    await supabase.auth.signOut({ scope: "local" });
    redirect(loginUrl(CUSTOMER_NOT_ALLOWED, next));
  }

  redirect(target);
}

export async function logoutAction() {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}
