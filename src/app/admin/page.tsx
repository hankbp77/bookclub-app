"use client";
import React, { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { isAdmin } from '@/utils/admin';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import ContentManager from './ContentManager';
import EventManager from './EventManager';
import InsightManager from './InsightManager';
import MembersManager from './MembersManager';
import ShippingManager from './ShippingManager';
import InquiryManager from './InquiryManager';
import CyclesManager from './CyclesManager';
import GroupsManager from './GroupsManager';
import NoticeManager from './NoticeManager';
import MarketingConsentManager from './MarketingConsentManager';

// 관리자 메뉴 묶음 (왼쪽 사이드바)
const ADMIN_MENU_GROUPS: { title: string; items: { key: string; label: string }[] }[] = [
  {
    title: '운영',
    items: [
      { key: 'shipping', label: '책 발송 관리' },
      { key: 'cycles', label: '기수 관리' },
      { key: 'content', label: '기수별 도서 관리' },
    ],
  },
  {
    title: '회원',
    items: [
      { key: 'members', label: '회원 관리' },
      { key: 'marketing', label: '마케팅 동의 관리' },
      { key: 'inquiries', label: '고객 센터 문의' },
    ],
  },
  {
    title: '콘텐츠',
    items: [
      { key: 'groups', label: '독서모임 관리' },
      { key: 'events', label: '이벤트 관리' },
      { key: 'insights', label: '인사이트 관리' },
      { key: 'notices', label: '공지사항 관리' },
    ],
  },
];

const ADMIN_TAB_KEYS = ADMIN_MENU_GROUPS.flatMap((g) => g.items.map((i) => i.key));

export default function AdminPage() {
  const router = useRouter();
  const [user, setUser] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function checkAdminAndFetchData() {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        window.dispatchEvent(
          new CustomEvent('open-login', {
            detail: {
              mode: 'login',
              returnTo: '/admin',
            },
          })
        );
        return;
      }

      if (!isAdmin(session.user.email)) {
        alert("접근 권한이 없습니다. 관리자 계정으로 로그인해주세요.");
        router.push('/');
        return;
      }
      
      setUser(session.user);
      setLoading(false);
    }

    checkAdminAndFetchData();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || !session || !isAdmin(session.user?.email)) {
        router.push('/');
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [router]);

  const [activeTab, setActiveTabState] = useState('shipping');

  // 새로고침해도 보던 메뉴가 유지되도록 주소(?tab=...)에 현재 메뉴를 기록
  useEffect(() => {
    const tabFromUrl = new URLSearchParams(window.location.search).get('tab');
    if (tabFromUrl && ADMIN_TAB_KEYS.includes(tabFromUrl)) {
      setActiveTabState(tabFromUrl);
    }
  }, []);

  const setActiveTab = (tab: string) => {
    setActiveTabState(tab);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', tab);
    window.history.replaceState(window.history.state, '', url.toString());
  };

  if (loading) return <div style={{ padding: '100px', textAlign: 'center' }}>데이터를 불러오는 중...</div>;

  return (
    <div style={{ background: '#f5f7fa', minHeight: '100vh', fontFamily: 'var(--sans)', paddingTop: '64px' }}>
      <main style={{ maxWidth: '1440px', margin: '0 auto', padding: '40px 4vw' }}>
        <h1 style={{ fontFamily: 'var(--serif)', fontSize: '2rem', fontWeight: 700, marginBottom: '24px', color: 'var(--text)' }}>
          관리자 대시보드
        </h1>

        <div className="admin-layout">
        {/* SIDEBAR — 메뉴를 운영/회원/콘텐츠 묶음으로 세로 배치 */}
        <aside className="admin-nav" aria-label="관리자 메뉴">
          {ADMIN_MENU_GROUPS.map((group) => (
            <div key={group.title} className="admin-nav-group">
              <p className="admin-nav-title">{group.title}</p>
              {group.items.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveTab(item.key)}
                  className={`admin-nav-item ${activeTab === item.key ? 'active' : ''}`}
                  aria-current={activeTab === item.key ? 'page' : undefined}
                >
                  {item.label}
                </button>
              ))}
            </div>
          ))}
        </aside>

        {/* CONTENT */}
        <div style={{ background: '#fff', borderRadius: '16px', padding: '32px', boxShadow: '0 4px 12px rgba(0,0,0,0.03)', minWidth: 0 }}>
          {activeTab === 'shipping' && <ShippingManager />}
          {activeTab === 'cycles' && <CyclesManager />}
          {activeTab === 'content' && <ContentManager />}
          {activeTab === 'members' && <MembersManager />}
          {activeTab === 'marketing' && <MarketingConsentManager />}
          {activeTab === 'groups' && <GroupsManager />}
          {activeTab === 'events' && <EventManager />}
          {activeTab === 'insights' && <InsightManager />}
          {activeTab === 'inquiries' && <InquiryManager />}
          {activeTab === 'notices' && <NoticeManager />}
        </div>
        </div>
      </main>
    </div>
  );
}
