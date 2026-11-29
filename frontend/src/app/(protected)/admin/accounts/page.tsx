"use client";

// 관리자 계정 등록: 강사는 관리자가, 관리자는 최고 관리자가 등록한다
// 등록된 사람은 그 이메일로 인증 코드를 받아 처음 로그인한다 (비밀번호 없음). 등록이 곧 승인이다
import React, { useCallback, useEffect, useState } from "react";
import { api, apiErrorMessage } from "@/lib/axios";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { Loader2 } from "lucide-react";
import { adminNav } from "../nav";

type Registration = { id: number; email: string; display_name: string; role: "INSTRUCTOR" | "ADMIN"; created_at: string | null };
const ROLE_LABEL: Record<Registration["role"], string> = { INSTRUCTOR: "강사", ADMIN: "관리자" };
const EMPTY = { display_name: "", email: "", phone: "", role: "INSTRUCTOR" as Registration["role"] };

export default function AdminAccountsPage() {
  const [items, setItems] = useState<Registration[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await api.get("/admin/account-registrations");
      setItems(r.data ?? []);
    } catch (e) {
      setError(apiErrorMessage(e, "등록 목록을 불러오지 못했습니다."));
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true); setError(null); setNotice(null);
    try {
      const body = { display_name: form.display_name.trim(), email: form.email.trim().toLowerCase(), phone: form.phone.trim() || null, role: form.role };
      await api.post("/admin/account-registrations", body);
      setNotice(`${body.display_name}님을 ${ROLE_LABEL[form.role]}(으)로 등록했습니다. ${body.email} 로 인증하면 들어올 수 있습니다.`);
      setForm(EMPTY);
      await load();
    } catch (err) {
      setError(apiErrorMessage(err, "등록하지 못했습니다."));
    } finally { setSaving(false); }
  }

  async function cancel(r: Registration) {
    if (!window.confirm(`${r.display_name}님(${r.email})의 등록을 취소할까요?`)) return;
    setError(null); setNotice(null);
    try {
      await api.delete(`/admin/account-registrations/${r.id}`);
    } catch (err) {
      setError(apiErrorMessage(err, "취소하지 못했습니다."));
    }
    await load();
  }

  const input = "mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-gray-400";

  return (
    <DashboardLayout navItems={adminNav} userLabel={{ initial: "A", name: "관리자", role: "Admin" }} headerFallback="계정 등록">
      <div className="space-y-6 p-6">
        <div>
          <h1 className="text-xl font-bold text-gray-900">계정 등록</h1>
          <p className="mt-1 text-sm text-gray-500">
            강사와 관리자는 직접 가입하지 않습니다. 여기서 등록하면 그 이메일로 인증 코드를 받아 로그인합니다. 관리자는 최고 관리자만 등록할 수 있습니다.
          </p>
        </div>

        {notice && <div className="rounded-lg bg-green-50 px-4 py-3 text-sm text-green-700">{notice}</div>}
        {error && <div className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-600">{error}</div>}

        <form onSubmit={submit} className="grid max-w-2xl grid-cols-1 gap-4 rounded-xl border border-gray-200 bg-white p-5 sm:grid-cols-2">
          <label className="text-sm font-medium text-gray-700">이름
            <input className={input} value={form.display_name} onChange={e => setForm({ ...form, display_name: e.target.value })} maxLength={40} required />
          </label>
          <label className="text-sm font-medium text-gray-700">이메일
            <input className={input} type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} placeholder="instructor@example.com" required />
          </label>
          <label className="text-sm font-medium text-gray-700">전화번호 (선택)
            <input className={input} value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} maxLength={20} />
          </label>
          <label className="text-sm font-medium text-gray-700">역할
            <select className={input} value={form.role} onChange={e => setForm({ ...form, role: e.target.value as Registration["role"] })}>
              <option value="INSTRUCTOR">강사</option>
              <option value="ADMIN">관리자 (최고 관리자만 등록 가능)</option>
            </select>
          </label>
          <div className="sm:col-span-2">
            <button type="submit" disabled={saving} className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-50">
              {saving ? "등록 중..." : "등록"}
            </button>
          </div>
        </form>

        <div>
          <h2 className="text-sm font-medium text-gray-700">첫 로그인 대기</h2>
          {loading ? (
            <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div>
          ) : items.length === 0 ? (
            <div className="mt-2 rounded-xl border border-dashed border-gray-200 py-10 text-center text-sm text-gray-400">대기 중인 등록이 없습니다.</div>
          ) : (
            <div className="mt-2 overflow-x-auto rounded-xl border border-gray-200 bg-white">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-left text-xs text-gray-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">이름</th>
                    <th className="px-4 py-3 font-medium">이메일</th>
                    <th className="px-4 py-3 font-medium">역할</th>
                    <th className="px-4 py-3 font-medium">등록한 날</th>
                    <th className="px-4 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {items.map(r => (
                    <tr key={r.id}>
                      <td className="px-4 py-3 font-medium text-gray-900">{r.display_name}</td>
                      <td className="px-4 py-3 text-gray-700">{r.email}</td>
                      <td className="px-4 py-3 text-gray-700">{ROLE_LABEL[r.role]}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-gray-500">{r.created_at ? new Date(r.created_at).toLocaleDateString("ko-KR") : "-"}</td>
                      <td className="px-4 py-3 text-right">
                        <button onClick={() => cancel(r)} className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50">등록 취소</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </DashboardLayout>
  );
}
