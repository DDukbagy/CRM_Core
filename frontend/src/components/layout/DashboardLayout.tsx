// 대시보드 공통 레이아웃: 사이드바 메뉴, 헤더, 로그아웃
"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { logoutAction } from "@/app/login/actions";
import type { LucideIcon } from "lucide-react";
import {
  LayoutDashboard,
  Users,
  Target,
  Settings,
  Calendar,
  Menu,
  X,
  Bell,
  UserCircle,
  FileText,
  TrendingUp,
  NotebookPen,
  BarChart3,
  Megaphone,
} from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  dashboard: LayoutDashboard,
  users: Users,
  target: Target,
  settings: Settings,
  calendar: Calendar,
  filetext: FileText,
  trending: TrendingUp,
  user: UserCircle,
  notebook: NotebookPen,
  chart: BarChart3,
  megaphone: Megaphone,
};

export type SidebarItem = {
  name: string;
  href: string;
  iconKey: keyof typeof ICONS;
};

type DashboardLayoutProps = {
  children: React.ReactNode;
  navItems?: SidebarItem[];
  headerFallback?: string;
  userLabel?: { initial?: string; name?: string; role?: string };
};

const defaultSidebarItems: SidebarItem[] = [
  { name: "대시보드", href: "/", iconKey: "dashboard" },
  { name: "스케줄", href: "/schedule", iconKey: "calendar" },
  { name: "고객 관리", href: "/customers", iconKey: "users" },
  { name: "영업 기회", href: "/leads", iconKey: "target" },
  { name: "설정", href: "/settings", iconKey: "settings" },
];

export default function DashboardLayout({
  children,
  navItems,
  headerFallback = "관리 시스템",
  userLabel,
}: DashboardLayoutProps) {
  const [isSidebarOpen, setSidebarOpen] = useState(true);
  const pathname = usePathname();

  const items = useMemo(() => navItems ?? defaultSidebarItems, [navItems]);

  // active 판정: exact 또는 하위 경로 포함. 여러 메뉴가 맞으면 가장 구체적인(긴) 경로 하나만
  // (예: /instructor/posts 에서 "대시보드"(/instructor)와 "게시물"이 함께 선택되지 않게)
  const matches = (href: string) => {
    if (href === "/") return pathname === "/";
    return pathname === href || pathname.startsWith(`${href}/`);
  };
  const activeHref = items
    .map((item) => item.href)
    .filter(matches)
    .sort((a, b) => b.length - a.length)[0];
  const isActiveHref = (href: string) => href === activeHref;

  const currentTitle =
    items.find((item) => isActiveHref(item.href))?.name ?? headerFallback;

  const initial = userLabel?.initial ?? "K";
  const userName = userLabel?.name ?? "강사님";
  const userRole = userLabel?.role ?? "Instructor";

  // 로그아웃: 세션 쿠키는 HttpOnly 라 서버가 지운다
  // 다시 들어오려면 이메일 인증(관리자는 비밀번호)이 필요하므로 한 번 확인한다
  const onLogout = () => {
    if (window.confirm("로그아웃하면 다시 들어올 때 인증이 필요합니다. 로그아웃할까요?")) logoutAction();
  };

  return (
    <div className="min-h-screen bg-white flex">
      {/* 사이드바 */}
      <aside
        className={`bg-ink text-white transition-[width] duration-200 ${
          isSidebarOpen ? "w-64" : "w-20"
        } fixed inset-y-0 z-50 flex flex-col`}
      >
        <div className="h-16 flex items-center justify-between px-6">
          <span
            className={`font-bold text-lg text-white ${
              !isSidebarOpen && "hidden"
            }`}
          >
            CRM Core
          </span>
          <button
            onClick={() => setSidebarOpen(!isSidebarOpen)}
            className="p-1 rounded text-gray-400 hover:bg-gray-700 hover:text-white"
            aria-label="Toggle sidebar"
          >
            {isSidebarOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>

        <nav className="flex-1 py-4 space-y-1 px-3">
          {items.map((item) => {
            const active = isActiveHref(item.href);
            const Icon = ICONS[item.iconKey];

            return (
              <Link
                key={item.name}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-3 px-3 h-11 rounded-lg transition-colors ${
                  active
                    ? "bg-gray-700 text-white"
                    : "text-gray-400 hover:bg-gray-700/60 hover:text-white"
                }`}
              >
                <Icon size={18} strokeWidth={1.5} />
                <span className={`text-sm ${active ? "font-medium" : ""} ${!isSidebarOpen && "hidden"}`}>
                  {item.name}
                </span>
              </Link>
            );
          })}
        </nav>

        {/* 사용자 정보 섹션 */}
        <div className="p-4 border-t border-gray-700">
          <div className="flex items-center space-x-3 px-2 py-2">
            <div className="w-8 h-8 rounded-full bg-gray-700 flex items-center justify-center text-white font-medium text-xs">
              {initial}
            </div>
            <div className={`${!isSidebarOpen && "hidden"}`}>
              <p className="text-sm font-medium text-white">{userName}</p>
              <p className="text-xs text-gray-400">{userRole}</p>
            </div>
          </div>
        </div>
      </aside>

      {/* 메인 콘텐츠 영역 */}
      <main
        className={`flex-1 transition-all duration-300 ${
          isSidebarOpen ? "ml-64" : "ml-20"
        }`}
      >
        {/* 헤더 */}
        <header className="h-16 bg-white border-b border-gray-200 flex items-center justify-between px-8 sticky top-0 z-40">
          <h1 className="text-base font-medium text-ink">{currentTitle}</h1>

          <div className="flex items-center space-x-4">
            <button className="p-2 text-gray-400 hover:text-blue-600 relative transition-colors">
              <Bell size={20} />
              <span className="absolute top-2 right-2.5 w-2 h-2 bg-red-500 rounded-full border-2 border-white"></span>
            </button>

            <div className="h-8 w-8 bg-gray-100 rounded-full flex items-center justify-center text-gray-500 border border-gray-200">
              <UserCircle size={20} />
            </div>

            {/* 로그아웃 */}
            <button
              onClick={onLogout}
              className="h-9 px-4 rounded-lg border border-gray-300 text-sm text-ink hover:bg-gray-50 transition-colors"
            >
              로그아웃
            </button>
          </div>
        </header>

        {/* 페이지 내용 */}
        <div className="p-8">{children}</div>
      </main>
    </div>
  );
}
