// 로그인 화면: 서버 액션으로 로그인 후 역할별 화면으로 이동 (세션 쿠키는 서버가 HttpOnly 로 저장)
"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/axios";
import { Lock, User, Loader2, ArrowRight } from "lucide-react";
import { adminLoginAction, requestCodeAction, verifyCodeAction } from "./actions";
import { pickRedirectPath, sanitizeNext } from "./redirect";

const ERROR_MESSAGES: Record<string, string> = {
  ROLE_UNAVAILABLE: "권한 정보를 불러오지 못했습니다. 다시 로그인 해주세요.",
};

function LoginFallback() {
  // 단순 fallback
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="flex items-center gap-2 text-gray-700">
        <Loader2 className="animate-spin" />
        Loading...
      </div>
    </div>
  );
}

function SubmitButton({ label, pendingLabel }: { label: string; pendingLabel: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="w-full bg-indigo-900 hover:bg-indigo-800 text-white font-bold py-3 rounded-xl transition-all shadow-lg shadow-indigo-500/30 flex items-center justify-center gap-2"
    >
      {pending ? (
        <>
          <Loader2 className="animate-spin" />
          {pendingLabel}
        </>
      ) : (
        <>
          {label} <ArrowRight size={18} />
        </>
      )}
    </button>
  );
}

function LoginInner() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const nextParam = sanitizeNext(searchParams.get("next"));
  const errorParam = searchParams.get("error");
  // 2단계(인증 코드 입력)는 주소의 step=code 와 email 로 이어진다 (서버 액션이 그 주소로 보낸다)
  const emailParam = searchParams.get("email") ?? "";
  const codeStep = searchParams.get("step") === "code" && !!emailParam;
  // 관리자는 같은 화면에서 방식만 바꿔 이메일 + 비밀번호로 들어온다 (주소의 mode=admin)
  const adminMode = searchParams.get("mode") === "admin";

  const [errorDismissed, setErrorDismissed] = useState(false);
  const error = errorParam && !errorDismissed ? ERROR_MESSAGES[errorParam] ?? errorParam : "";

  // 이미 로그인돼 있으면 바로 역할별 화면으로 (세션 쿠키는 /api 프록시가 서버에서 읽는다)
  useEffect(() => {
    let mounted = true;

    (async () => {
      try {
        const res = await api.get("/users/me");
        const target = pickRedirectPath(res.data?.role as string | undefined, nextParam);
        if (mounted && target) router.replace(target);
      } catch {
        // 로그인 전이면 401 — 로그인 화면 그대로
      }
    })();

    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="max-w-md w-full bg-white rounded-2xl shadow-xl overflow-hidden border border-gray-100">
        <div className="bg-indigo-900 px-8 py-10 text-center">
          <div className="mx-auto w-16 h-16 bg-white/10 backdrop-blur-sm rounded-2xl flex items-center justify-center mb-4 text-white">
            <Lock size={32} />
          </div>
          <h1 className="text-2xl font-bold text-white">관리자 시스템</h1>
          <p className="text-indigo-200 text-sm mt-2">{adminMode ? "관리자 로그인" : "강사 로그인 · 이메일 인증"}</p>
        </div>

        <form action={adminMode ? adminLoginAction : codeStep ? verifyCodeAction : requestCodeAction} onChange={() => setErrorDismissed(true)} className="p-8 space-y-6">
          {error && (
            <div className="bg-red-50 text-red-600 text-sm p-3 rounded-lg flex items-center gap-2 font-medium">
              🚨 {error}
            </div>
          )}

          {nextParam && <input type="hidden" name="next" value={nextParam} />}

          {adminMode ? (
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1" htmlFor="admin-email">관리자 이메일</label>
                <div className="relative">
                  <User className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
                  <input id="admin-email" type="email" name="email" required autoComplete="username"
                    className="w-full pl-10 pr-4 py-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none transition-all" />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1" htmlFor="admin-password">비밀번호</label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
                  <input id="admin-password" type="password" name="password" required autoComplete="current-password"
                    className="w-full pl-10 pr-4 py-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none transition-all" />
                </div>
              </div>
            </div>
          ) : codeStep ? (
            <div>
              <input type="hidden" name="email" value={emailParam} />
              <p className="text-sm text-gray-600 mb-3">{emailParam} 로 보낸 인증 코드를 입력하세요.</p>
              <label className="block text-sm font-medium text-gray-700 mb-1" htmlFor="login-code">인증 코드</label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
                <input
                  id="login-code"
                  name="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={10}
                  required
                  autoFocus
                  className="w-full pl-10 pr-4 py-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none transition-all tracking-widest"
                  placeholder="인증 코드"
                />
              </div>
              <p className="mt-3 text-xs text-gray-500">
                <Link href={nextParam ? `/login?next=${encodeURIComponent(nextParam)}` : "/login"} className="underline underline-offset-2 hover:text-gray-700">
                  다른 이메일로 받기
                </Link>
              </p>
            </div>
          ) : (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1" htmlFor="login-email">이메일</label>
              <div className="relative">
                <User className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
                <input
                  id="login-email"
                  type="text"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  name="email"
                  required
                  className="w-full pl-10 pr-4 py-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none transition-all"
                  placeholder="admin@example.com"
                />
              </div>
              <p className="mt-2 text-xs text-gray-500">관리자가 등록한 이메일로 인증 코드를 보냅니다.</p>
            </div>
          )}

          <SubmitButton label={adminMode ? "관리자 로그인" : codeStep ? "확인" : "인증 코드 받기"} pendingLabel={adminMode ? "로그인 중..." : codeStep ? "확인 중..." : "보내는 중..."} />
        </form>
        <p className="text-center text-xs text-gray-500">
          {adminMode
            ? <Link href="/login" className="underline underline-offset-2 hover:text-gray-700">강사 로그인으로 돌아가기</Link>
            : <Link href="/login?mode=admin" className="underline underline-offset-2 hover:text-gray-700">관리자 로그인</Link>}
        </p>
        <p className="mt-4 text-center text-xs text-gray-400">
          <Link href="/legal/terms" className="underline underline-offset-2 hover:text-gray-600">이용약관</Link>
          <span className="mx-2">·</span>
          <Link href="/legal/privacy" className="underline underline-offset-2 hover:text-gray-600">개인정보처리방침</Link>
        </p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<LoginFallback />}>
      <LoginInner />
    </Suspense>
  );
}
