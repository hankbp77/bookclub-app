"use client";

import React, { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';

interface ConsentMember {
  id: string;
  name: string;
  email: string;
  phone: string;
  status: 'unanswered' | 'agreed' | 'rejected' | 'withdrawn';
  privacy_marketing_consent: boolean;
  email_marketing_consent: boolean;
  sms_marketing_consent: boolean;
  is_email_eligible: boolean;
  is_sms_eligible: boolean;
  consent_version: string;
  consent_source: string;
  consented_at: string | null;
  updated_at: string | null;
  survey_name?: string | null;
  survey_responded_at?: string | null;
  survey_reference?: string | null;
  registered_by_admin?: string | null;
  admin_registered_at?: string | null;
  created_at: string;
}

interface SummaryData {
  total_members: number;
  email_eligible_count: number;
  sms_eligible_count: number;
  unanswered_count: number;
  rejected_or_withdrawn_count: number;
}

interface HistoryItem {
  id: string;
  user_id: string;
  status: string;
  privacy_marketing_consent: boolean;
  email_marketing_consent: boolean;
  sms_marketing_consent: boolean;
  action_type: string;
  consent_version: string;
  consent_source: string;
  survey_name?: string | null;
  survey_responded_at?: string | null;
  survey_reference?: string | null;
  registered_by_admin?: string | null;
  admin_registered_at?: string | null;
  created_at: string;
}

type TriStateInput = 'agreed' | 'rejected' | 'unconfirmed';

interface PreviewDiffItem {
  field: string;
  label: string;
  input_state: TriStateInput;
  before: boolean;
  after: boolean;
  changed: boolean;
}

interface ExternalSurveyPreview {
  member: {
    id: string;
    name: string;
    email: string;
    phone: string;
  };
  before: {
    status: string;
    status_label: string;
    privacy_marketing_consent: boolean;
    email_marketing_consent: boolean;
    sms_marketing_consent: boolean;
    is_email_eligible: boolean;
    is_sms_eligible: boolean;
    consent_source: string;
    consent_source_label: string;
    consented_at: string | null;
  };
  after: {
    status: string;
    status_label: string;
    action_type: string;
    action_label: string;
    privacy_marketing_consent: boolean;
    email_marketing_consent: boolean;
    sms_marketing_consent: boolean;
    is_email_eligible: boolean;
    is_sms_eligible: boolean;
    consent_source: string;
    consent_source_label: string;
    consented_at: string;
  };
  diff: PreviewDiffItem[];
  has_any_change: boolean;
  evidence: {
    survey_name: string;
    survey_responded_at: string;
    survey_reference: string;
    registered_by_admin: string;
    consent_source: string;
    consent_version: string;
  };
}

interface ConflictDetails {
  type: 'duplicate_survey_response' | 'newer_record_exists';
  message: string;
  survey_responded_at?: string;
  registered_at?: string;
  registered_by?: string;
  latest_record?: {
    source_label: string;
    action_label: string;
    status_label: string;
    event_at: string;
    privacy_marketing_consent: boolean;
    email_marketing_consent: boolean;
    sms_marketing_consent: boolean;
  };
}

export default function MarketingConsentManager() {
  const [members, setMembers] = useState<ConsentMember[]>([]);
  const [summary, setSummary] = useState<SummaryData>({
    total_members: 0,
    email_eligible_count: 0,
    sms_eligible_count: 0,
    unanswered_count: 0,
    rejected_or_withdrawn_count: 0
  });

  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'email_eligible' | 'sms_eligible' | 'unanswered' | 'rejected_or_withdrawn'>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  // 이력 모달 상태
  const [selectedUserForHistory, setSelectedUserForHistory] = useState<ConsentMember | null>(null);
  const [historyList, setHistoryList] = useState<HistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  // 엑셀 다운로드 중 상태
  const [isDownloading, setIsDownloading] = useState(false);

  // 외부 설문 동의 등록 모달 상태
  const [isSurveyModalOpen, setIsSurveyModalOpen] = useState(false);
  const [surveySearchQuery, setSurveySearchQuery] = useState('');
  const [surveySearchResults, setSurveySearchResults] = useState<ConsentMember[]>([]);
  const [surveySearchLoading, setSurveySearchLoading] = useState(false);
  const [hasSearchedMembers, setHasSearchedMembers] = useState(false);
  const [selectedSurveyMember, setSelectedSurveyMember] = useState<ConsentMember | null>(null);

  // 항목별 응답 입력 (기본값: 'unconfirmed' - 기본값으로 동의를 체크하지 않음)
  const [privacyChoice, setPrivacyChoice] = useState<TriStateInput>('unconfirmed');
  const [emailChoice, setEmailChoice] = useState<TriStateInput>('unconfirmed');
  const [smsChoice, setSmsChoice] = useState<TriStateInput>('unconfirmed');

  // 외부 동의 근거 입력
  const [surveyName, setSurveyName] = useState('');
  const [surveyRespondedAt, setSurveyRespondedAt] = useState('');
  const [surveyReference, setSurveyReference] = useState('');

  // 미리보기 / 충돌 안내 / 저장 상태
  const [previewData, setPreviewData] = useState<ExternalSurveyPreview | null>(null);
  const [conflictData, setConflictData] = useState<ConflictDetails | null>(null);
  const [surveyModalError, setSurveyModalError] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [commitLoading, setCommitLoading] = useState(false);

  const fetchMembers = async () => {
    setLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const params = new URLSearchParams({
        search,
        filter,
        page: String(currentPage),
        limit: '20'
      });

      const res = await fetch(`/api/admin/marketing-consents?${params.toString()}`, {
        headers: {
          Authorization: `Bearer ${session.access_token}`
        },
        cache: 'no-store'
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        alert(err.error || '회원 마케팅 동의 목록을 불러오지 못했습니다.');
        return;
      }

      const data = await res.json();
      setMembers(data.members || []);
      setSummary(data.summary || {
        total_members: 0,
        email_eligible_count: 0,
        sms_eligible_count: 0,
        unanswered_count: 0,
        rejected_or_withdrawn_count: 0
      });
      setTotalPages(data.pagination?.totalPages || 1);
      setTotalCount(data.pagination?.total || 0);

    } catch (e) {
      console.error(e);
      alert('데이터 요청에 실패했습니다.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setCurrentPage(1);
  }, [search, filter]);

  useEffect(() => {
    fetchMembers();
  }, [search, filter, currentPage]);

  // 특정 회원의 이력 조회
  const handleOpenHistory = async (member: ConsentMember) => {
    setSelectedUserForHistory(member);
    setHistoryLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const res = await fetch(`/api/admin/marketing-consents/${member.id}/history`, {
        headers: {
          Authorization: `Bearer ${session.access_token}`
        }
      });

      if (res.ok) {
        const data = await res.json();
        setHistoryList(data.history || []);
      } else {
        alert('이력을 불러오지 못했습니다.');
      }
    } catch (e) {
      console.error(e);
      alert('이력 조회 중 오류가 발생했습니다.');
    } finally {
      setHistoryLoading(false);
    }
  };

  // 엑셀 다운로드 핸들러
  const handleDownloadExcel = async () => {
    setIsDownloading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        alert('로그인이 필요합니다.');
        return;
      }

      const params = new URLSearchParams({
        search,
        filter
      });

      const res = await fetch(`/api/admin/marketing-consents/download?${params.toString()}`, {
        headers: {
          Authorization: `Bearer ${session.access_token}`
        }
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        alert(err.error || '엑셀 다운로드에 실패했습니다.');
        return;
      }

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      
      const contentDisposition = res.headers.get('Content-Disposition');
      let filename = 'marketing_consent_list.xlsx';
      if (contentDisposition) {
        const match = contentDisposition.match(/filename="?([^"]+)"?/);
        if (match?.[1]) filename = match[1];
      }
      
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);

    } catch (e) {
      console.error('Download error:', e);
      alert('다운로드 중 오류가 발생했습니다.');
    } finally {
      setIsDownloading(false);
    }
  };

  // 외부 설문 등록 모달 열기 (초기화 포함)
  const handleOpenSurveyModal = (preselectedMember?: ConsentMember) => {
    setSurveySearchQuery(preselectedMember ? preselectedMember.email || preselectedMember.name : '');
    setSurveySearchResults(preselectedMember ? [preselectedMember] : []);
    setHasSearchedMembers(Boolean(preselectedMember));
    setSelectedSurveyMember(preselectedMember || null);
    setPrivacyChoice('unconfirmed');
    setEmailChoice('unconfirmed');
    setSmsChoice('unconfirmed');
    setSurveyName('');
    setSurveyRespondedAt('');
    setSurveyReference('');
    setPreviewData(null);
    setConflictData(null);
    setSurveyModalError(null);
    setIsSurveyModalOpen(true);
  };

  const resetPreviewState = () => {
    setPreviewData(null);
    setConflictData(null);
    setSurveyModalError(null);
  };

  // 외부 설문 모달 내 기존 회원 검색 (이름만 일치한다고 자동 연결하지 않고 명시적으로 선택하도록 함)
  const handleSearchSurveyMembers = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const q = surveySearchQuery.trim();
    if (!q) {
      setSurveyModalError('이름, 이메일 또는 연락처를 입력해 검색해 주세요.');
      return;
    }

    setSurveySearchLoading(true);
    setSurveyModalError(null);
    setSelectedSurveyMember(null); // 검색 시 자동 연결하지 않고 명시적 선택 유도
    setPreviewData(null);
    setConflictData(null);

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const params = new URLSearchParams({
        search: q,
        filter: 'all',
        page: '1',
        limit: '50'
      });

      const res = await fetch(`/api/admin/marketing-consents?${params.toString()}`, {
        headers: {
          Authorization: `Bearer ${session.access_token}`
        },
        cache: 'no-store'
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setSurveyModalError(err.error || '회원 검색에 실패했습니다.');
        return;
      }

      const data = await res.json();
      setSurveySearchResults(data.members || []);
      setHasSearchedMembers(true);
    } catch (err) {
      console.error(err);
      setSurveyModalError('회원 검색 중 오류가 발생했습니다.');
    } finally {
      setSurveySearchLoading(false);
    }
  };

  // 변경사항 미리보기 및 충돌 검사 요청
  const handlePreviewExternalSurvey = async () => {
    setSurveyModalError(null);
    setConflictData(null);
    setPreviewData(null);

    if (!selectedSurveyMember) {
      setSurveyModalError('대상 회원을 검색 결과에서 직접 선택해 주세요.');
      return;
    }
    if (privacyChoice === 'unconfirmed' && emailChoice === 'unconfirmed' && smsChoice === 'unconfirmed') {
      setSurveyModalError('최소 1개 이상의 항목에 대해 설문 응답(동의 또는 미동의/거부)을 입력해 주세요.');
      return;
    }
    if (!surveyName.trim()) {
      setSurveyModalError('설문명을 입력해 주세요.');
      return;
    }
    if (!surveyRespondedAt) {
      setSurveyModalError('실제 설문 응답 일시를 입력해 주세요.');
      return;
    }
    if (!surveyReference.trim()) {
      setSurveyModalError('응답번호 또는 증빙자료 참조를 입력해 주세요.');
      return;
    }

    const parsedDate = new Date(surveyRespondedAt);
    if (isNaN(parsedDate.getTime())) {
      setSurveyModalError('유효한 설문 응답 일시를 입력해 주세요.');
      return;
    }

    setPreviewLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        setSurveyModalError('로그인 세션이 만료되었습니다.');
        return;
      }

      const res = await fetch('/api/admin/marketing-consents/external-survey', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`
        },
        body: JSON.stringify({
          mode: 'preview',
          user_id: selectedSurveyMember.id,
          privacy_marketing_consent: privacyChoice,
          email_marketing_consent: emailChoice,
          sms_marketing_consent: smsChoice,
          survey_name: surveyName.trim(),
          survey_responded_at: parsedDate.toISOString(),
          survey_reference: surveyReference.trim()
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.conflict) {
          setConflictData(data.conflict);
        }
        setSurveyModalError(data.error || '사전 검증에 실패했습니다.');
        return;
      }

      setPreviewData(data.preview);
    } catch (err) {
      console.error(err);
      setSurveyModalError('미리보기 요청 중 네트워크 오류가 발생했습니다.');
    } finally {
      setPreviewLoading(false);
    }
  };

  // 최종 외부 설문 동의 저장 요청
  const handleCommitExternalSurvey = async () => {
    if (!selectedSurveyMember || !previewData) return;

    setCommitLoading(true);
    setSurveyModalError(null);
    setConflictData(null);

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        setSurveyModalError('로그인 세션이 만료되었습니다.');
        return;
      }

      const parsedDate = new Date(surveyRespondedAt);
      const res = await fetch('/api/admin/marketing-consents/external-survey', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`
        },
        body: JSON.stringify({
          mode: 'commit',
          user_id: selectedSurveyMember.id,
          privacy_marketing_consent: privacyChoice,
          email_marketing_consent: emailChoice,
          sms_marketing_consent: smsChoice,
          survey_name: surveyName.trim(),
          survey_responded_at: parsedDate.toISOString(),
          survey_reference: surveyReference.trim()
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.conflict) {
          setConflictData(data.conflict);
        }
        setSurveyModalError(data.error || '외부 설문 동의 등록에 실패했습니다.');
        setPreviewData(null);
        return;
      }

      alert(`${selectedSurveyMember.name} (${selectedSurveyMember.email}) 회원의 외부 설문 동의가 정상 등록되었습니다.`);
      setIsSurveyModalOpen(false);
      await fetchMembers();
    } catch (err) {
      console.error(err);
      setSurveyModalError('저장 처리 중 네트워크 오류가 발생했습니다.');
    } finally {
      setCommitLoading(false);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'agreed':
        return <span style={{ padding: '4px 10px', background: '#dcfce7', color: '#15803d', borderRadius: '12px', fontSize: '0.8rem', fontWeight: 600 }}>동의</span>;
      case 'rejected':
        return <span style={{ padding: '4px 10px', background: '#fee2e2', color: '#b91c1c', borderRadius: '12px', fontSize: '0.8rem', fontWeight: 600 }}>거부</span>;
      case 'withdrawn':
        return <span style={{ padding: '4px 10px', background: '#fef3c7', color: '#b45309', borderRadius: '12px', fontSize: '0.8rem', fontWeight: 600 }}>철회</span>;
      case 'unanswered':
      default:
        return <span style={{ padding: '4px 10px', background: '#f3f4f6', color: '#6b7280', borderRadius: '12px', fontSize: '0.8rem', fontWeight: 600 }}>미응답</span>;
    }
  };

  const getSourceLabel = (src: string) => {
    switch (src) {
      case 'signup': return '회원가입';
      case 'popup': return '안내팝업';
      case 'consent_page': return '동의페이지';
      case 'mypage': return '마이페이지';
      case 'external_survey': return '외부 설문';
      default: return src || '-';
    }
  };

  const getActionLabel = (act: string) => {
    switch (act) {
      case 'agree': return '최초 동의';
      case 'update': return '설정 변경';
      case 'reject': return '명시적 거부';
      case 'withdraw': return '수신 철회';
      default: return act;
    }
  };

  const getTriStateLabel = (choice: TriStateInput) => {
    switch (choice) {
      case 'agreed': return '동의 확인';
      case 'rejected': return '미동의(거부) 확인';
      case 'unconfirmed': return '응답 미확인 (기존 상태 유지)';
    }
  };

  return (
    <div>
      {/* 통계 요약 카드 */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px', marginBottom: '28px' }}>
        
        <div style={{ background: '#f8fafc', padding: '20px', borderRadius: '14px', border: '1px solid #e2e8f0' }}>
          <div style={{ fontSize: '0.85rem', color: '#64748b', marginBottom: '8px' }}>전체 회원 수</div>
          <div style={{ fontSize: '1.6rem', fontWeight: 700, color: '#0f172a' }}>
            {summary.total_members.toLocaleString()} <span style={{ fontSize: '0.9rem', fontWeight: 500 }}>명</span>
          </div>
        </div>

        <div style={{ background: '#eff6ff', padding: '20px', borderRadius: '14px', border: '1px solid #bfdbfe' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <span style={{ fontSize: '0.85rem', color: '#1d4ed8', fontWeight: 600 }}>📨 이메일 발송 가능</span>
            <span style={{ fontSize: '0.75rem', background: '#dbeafe', color: '#1e40af', padding: '2px 8px', borderRadius: '8px' }}>개인정보+이메일</span>
          </div>
          <div style={{ fontSize: '1.6rem', fontWeight: 700, color: '#1e3a8a' }}>
            {summary.email_eligible_count.toLocaleString()} <span style={{ fontSize: '0.9rem', fontWeight: 500 }}>명</span>
          </div>
          <div style={{ fontSize: '0.74rem', color: '#60a5fa', marginTop: '4px' }}>
            전체 중 {summary.total_members ? Math.round((summary.email_eligible_count / summary.total_members) * 100) : 0}%
          </div>
        </div>

        <div style={{ background: '#f0fdf4', padding: '20px', borderRadius: '14px', border: '1px solid #bbf7d0' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <span style={{ fontSize: '0.85rem', color: '#15803d', fontWeight: 600 }}>📱 문자(SMS) 발송 가능</span>
            <span style={{ fontSize: '0.75rem', background: '#dcfce7', color: '#166534', padding: '2px 8px', borderRadius: '8px' }}>개인정보+문자</span>
          </div>
          <div style={{ fontSize: '1.6rem', fontWeight: 700, color: '#14532d' }}>
            {summary.sms_eligible_count.toLocaleString()} <span style={{ fontSize: '0.9rem', fontWeight: 500 }}>명</span>
          </div>
          <div style={{ fontSize: '0.74rem', color: '#4ade80', marginTop: '4px' }}>
            전체 중 {summary.total_members ? Math.round((summary.sms_eligible_count / summary.total_members) * 100) : 0}%
          </div>
        </div>

        <div style={{ background: '#fafafa', padding: '20px', borderRadius: '14px', border: '1px solid #e5e7eb' }}>
          <div style={{ fontSize: '0.85rem', color: '#6b7280', marginBottom: '8px' }}>⏳ 미응답 회원</div>
          <div style={{ fontSize: '1.6rem', fontWeight: 700, color: '#4b5563' }}>
            {summary.unanswered_count.toLocaleString()} <span style={{ fontSize: '0.9rem', fontWeight: 500 }}>명</span>
          </div>
        </div>

        <div style={{ background: '#fff1f2', padding: '20px', borderRadius: '14px', border: '1px solid #fecdd3' }}>
          <div style={{ fontSize: '0.85rem', color: '#be123c', marginBottom: '8px' }}>🚫 거부 및 철회</div>
          <div style={{ fontSize: '1.6rem', fontWeight: 700, color: '#9f1239' }}>
            {summary.rejected_or_withdrawn_count.toLocaleString()} <span style={{ fontSize: '0.9rem', fontWeight: 500 }}>명</span>
          </div>
        </div>

      </div>

      {/* 검색 & 필터 & 액션 바 */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px', marginBottom: '20px' }}>
        
        {/* 필터 탭 */}
        <div style={{ display: 'flex', gap: '8px', overflowX: 'auto', paddingBottom: '4px' }}>
          {[
            { id: 'all', label: '전체' },
            { id: 'email_eligible', label: '📨 이메일 발송 대상' },
            { id: 'sms_eligible', label: '📱 문자 발송 대상' },
            { id: 'unanswered', label: '⏳ 미응답' },
            { id: 'rejected_or_withdrawn', label: '🚫 거부·철회자' },
          ].map(t => (
            <button
              key={t.id}
              onClick={() => setFilter(t.id as any)}
              style={{
                padding: '8px 16px',
                borderRadius: '8px',
                border: '1px solid',
                borderColor: filter === t.id ? 'var(--accent, #1e3a8a)' : '#e5e7eb',
                background: filter === t.id ? 'var(--accent, #1e3a8a)' : '#fff',
                color: filter === t.id ? '#fff' : '#4b5563',
                fontSize: '0.88rem',
                fontWeight: filter === t.id ? 700 : 500,
                cursor: 'pointer',
                whiteSpace: 'nowrap'
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* 검색, 외부 설문 동의 등록 및 엑셀 다운로드 버튼 */}
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
          <input
            type="text"
            placeholder="이름, 이메일, 전화번호 검색"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{
              padding: '9px 14px',
              border: '1px solid #d1d5db',
              borderRadius: '8px',
              fontSize: '0.88rem',
              width: '230px'
            }}
          />

          <button
            type="button"
            onClick={() => handleOpenSurveyModal()}
            style={{
              padding: '9px 16px',
              background: '#1e3a8a',
              color: '#fff',
              border: 'none',
              borderRadius: '8px',
              fontSize: '0.88rem',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              whiteSpace: 'nowrap'
            }}
          >
            <span>📝</span>
            <span>외부 설문 동의 등록</span>
          </button>

          <button
            onClick={handleDownloadExcel}
            disabled={isDownloading}
            style={{
              padding: '9px 18px',
              background: '#15803d',
              color: '#fff',
              border: 'none',
              borderRadius: '8px',
              fontSize: '0.88rem',
              fontWeight: 600,
              cursor: isDownloading ? 'not-allowed' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              whiteSpace: 'nowrap'
            }}
          >
            <span>📊</span>
            <span>{isDownloading ? '다운로드 중...' : '엑셀 다운로드'}</span>
          </button>
        </div>

      </div>

      <div style={{ fontSize: '0.84rem', color: '#6b7280', marginBottom: '14px' }}>
        총 <strong>{totalCount.toLocaleString()}</strong>명의 회원이 조회되었습니다.
        <span style={{ marginLeft: '10px', color: '#9ca3af' }}>
          * 발송 대상 명단은 개인정보 마케팅 이용 동의와 해당 채널 수신 동의를 모두 충족한 회원만 포함되며, 탈퇴·철회한 회원은 자동 제외됩니다.
        </span>
      </div>

      {/* 회원 테이블 */}
      <div style={{ overflowX: 'auto', border: '1px solid #e5e7eb', borderRadius: '12px' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.86rem' }}>
          <thead>
            <tr style={{ background: '#f9fafb', borderBottom: '1px solid #e5e7eb', color: '#4b5563' }}>
              <th style={{ padding: '12px 16px' }}>회원명</th>
              <th style={{ padding: '12px 16px' }}>이메일</th>
              <th style={{ padding: '12px 16px' }}>연락처</th>
              <th style={{ padding: '12px 14px', textAlign: 'center' }}>개인정보 동의</th>
              <th style={{ padding: '12px 14px', textAlign: 'center' }}>이메일 동의</th>
              <th style={{ padding: '12px 14px', textAlign: 'center' }}>문자 동의</th>
              <th style={{ padding: '12px 16px', textAlign: 'center' }}>상태</th>
              <th style={{ padding: '12px 16px' }}>최종 설정일시</th>
              <th style={{ padding: '12px 14px', textAlign: 'center' }}>신청경로</th>
              <th style={{ padding: '12px 16px', textAlign: 'center' }}>관리 / 이력</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={10} style={{ padding: '60px 0', textAlign: 'center', color: '#9ca3af' }}>
                  회원 데이터를 불러오는 중...
                </td>
              </tr>
            ) : members.length === 0 ? (
              <tr>
                <td colSpan={10} style={{ padding: '60px 0', textAlign: 'center', color: '#9ca3af' }}>
                  검색 및 필터 조건에 일치하는 회원이 없습니다.
                </td>
              </tr>
            ) : (
              members.map(m => (
                <tr key={m.id} style={{ borderBottom: '1px solid #f3f4f6' }}>
                  <td style={{ padding: '12px 16px', fontWeight: 600, color: '#111827' }}>
                    {m.name}
                  </td>
                  <td style={{ padding: '12px 16px', color: '#4b5563' }}>
                    {m.email}
                  </td>
                  <td style={{ padding: '12px 16px', color: '#4b5563' }}>
                    {m.phone || '-'}
                  </td>
                  <td style={{ padding: '12px 14px', textAlign: 'center' }}>
                    {m.privacy_marketing_consent ? (
                      <span style={{ color: '#16a34a', fontWeight: 600 }}>동의</span>
                    ) : (
                      <span style={{ color: '#9ca3af' }}>미동의</span>
                    )}
                  </td>
                  <td style={{ padding: '12px 14px', textAlign: 'center' }}>
                    {m.email_marketing_consent ? (
                      <span style={{ color: '#16a34a', fontWeight: 600 }}>동의</span>
                    ) : (
                      <span style={{ color: '#9ca3af' }}>미동의</span>
                    )}
                  </td>
                  <td style={{ padding: '12px 14px', textAlign: 'center' }}>
                    {m.sms_marketing_consent ? (
                      <span style={{ color: '#16a34a', fontWeight: 600 }}>동의</span>
                    ) : (
                      <span style={{ color: '#9ca3af' }}>미동의</span>
                    )}
                  </td>
                  <td style={{ padding: '12px 16px', textAlign: 'center' }}>
                    {getStatusBadge(m.status)}
                  </td>
                  <td style={{ padding: '12px 16px', color: '#6b7280', fontSize: '0.8rem' }}>
                    {m.consented_at ? new Date(m.consented_at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) : '-'}
                  </td>
                  <td style={{ padding: '12px 14px', textAlign: 'center', fontSize: '0.8rem', color: '#6b7280' }}>
                    {getSourceLabel(m.consent_source)}
                  </td>
                  <td style={{ padding: '12px 16px', textAlign: 'center' }}>
                    <div style={{ display: 'inline-flex', gap: '6px', alignItems: 'center' }}>
                      <button
                        type="button"
                        onClick={() => handleOpenSurveyModal(m)}
                        style={{
                          padding: '4px 9px',
                          background: '#eff6ff',
                          border: '1px solid #bfdbfe',
                          borderRadius: '6px',
                          fontSize: '0.76rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                          color: '#1d4ed8',
                          whiteSpace: 'nowrap'
                        }}
                      >
                        설문등록
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenHistory(m)}
                        style={{
                          padding: '4px 10px',
                          background: '#f3f4f6',
                          border: '1px solid #d1d5db',
                          borderRadius: '6px',
                          fontSize: '0.78rem',
                          cursor: 'pointer',
                          color: '#374151',
                          whiteSpace: 'nowrap'
                        }}
                      >
                        이력
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* 페이지네이션 */}
      {totalPages > 1 && (
        <div style={{ display: 'flex', justifyContent: 'center', gap: '6px', marginTop: '24px' }}>
          <button
            onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
            disabled={currentPage === 1}
            style={{
              padding: '6px 12px',
              border: '1px solid #d1d5db',
              background: '#fff',
              borderRadius: '6px',
              cursor: currentPage === 1 ? 'not-allowed' : 'pointer'
            }}
          >
            이전
          </button>
          {Array.from({ length: totalPages }, (_, i) => i + 1).map(p => (
            <button
              key={p}
              onClick={() => setCurrentPage(p)}
              style={{
                padding: '6px 12px',
                border: '1px solid',
                borderColor: currentPage === p ? 'var(--accent, #1e3a8a)' : '#d1d5db',
                background: currentPage === p ? 'var(--accent, #1e3a8a)' : '#fff',
                color: currentPage === p ? '#fff' : '#374151',
                borderRadius: '6px',
                cursor: 'pointer',
                fontWeight: currentPage === p ? 700 : 400
              }}
            >
              {p}
            </button>
          ))}
          <button
            onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
            disabled={currentPage === totalPages}
            style={{
              padding: '6px 12px',
              border: '1px solid #d1d5db',
              background: '#fff',
              borderRadius: '6px',
              cursor: currentPage === totalPages ? 'not-allowed' : 'pointer'
            }}
          >
            다음
          </button>
        </div>
      )}

      {/* 외부 설문 동의 등록 모달 */}
      {isSurveyModalOpen && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0,0,0,0.55)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 99999,
          padding: '20px'
        }}>
          <div style={{
            background: '#fff',
            borderRadius: '16px',
            maxWidth: '760px',
            width: '100%',
            maxHeight: '90vh',
            display: 'flex',
            flexDirection: 'column',
            boxShadow: '0 24px 48px rgba(0,0,0,0.25)',
            overflow: 'hidden'
          }}>
            {/* 모달 헤더 */}
            <div style={{ padding: '20px 24px', borderBottom: '1px solid #e5e7eb', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#f8fafc' }}>
              <div>
                <h3 style={{ fontSize: '1.18rem', fontWeight: 700, margin: '0 0 4px', color: '#0f172a' }}>
                  외부 설문 동의 등록
                </h3>
                <p style={{ fontSize: '0.82rem', color: '#64748b', margin: 0 }}>
                  별도 설문으로 수집된 마케팅 수신 동의 응답을 기존 회원 계정에 연결하고 근거를 기록합니다.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsSurveyModalOpen(false)}
                style={{ background: 'none', border: 'none', fontSize: '1.4rem', color: '#94a3b8', cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>

            {/* 모달 본문 */}
            <div style={{ padding: '24px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: '22px' }}>
              
              {/* STEP 1: 기존 회원 검색 및 명시적 선택 */}
              <div style={{ border: '1px solid #e2e8f0', borderRadius: '12px', padding: '18px' }}>
                <div style={{ fontSize: '0.92rem', fontWeight: 700, color: '#1e293b', marginBottom: '6px' }}>
                  1. 대상 기존 회원 검색·선택
                </div>
                <p style={{ fontSize: '0.8rem', color: '#64748b', margin: '0 0 12px' }}>
                  이름·이메일·연락처로 검색한 뒤 동명이인 여부에 유의하여 이메일과 연락처를 확인하고 대상 회원을 직접 선택해 주세요. (이름 일치만으로 자동 연결되지 않습니다.)
                </p>

                <form onSubmit={handleSearchSurveyMembers} style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
                  <input
                    type="text"
                    placeholder="회원 이름, 이메일 또는 연락처 입력"
                    value={surveySearchQuery}
                    onChange={(e) => setSurveySearchQuery(e.target.value)}
                    style={{
                      flex: 1,
                      padding: '9px 14px',
                      border: '1px solid #cbd5e1',
                      borderRadius: '8px',
                      fontSize: '0.88rem'
                    }}
                  />
                  <button
                    type="submit"
                    disabled={surveySearchLoading}
                    style={{
                      padding: '9px 18px',
                      background: '#334155',
                      color: '#fff',
                      border: 'none',
                      borderRadius: '8px',
                      fontSize: '0.86rem',
                      fontWeight: 600,
                      cursor: surveySearchLoading ? 'not-allowed' : 'pointer',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    {surveySearchLoading ? '검색 중...' : '회원 검색'}
                  </button>
                </form>

                {/* 검색 결과 목록 */}
                {hasSearchedMembers && (
                  <div style={{ maxHeight: '190px', overflowY: 'auto', border: '1px solid #e5e7eb', borderRadius: '8px', marginBottom: selectedSurveyMember ? '14px' : 0 }}>
                    {surveySearchResults.length === 0 ? (
                      <div style={{ padding: '20px', textAlign: 'center', fontSize: '0.84rem', color: '#9ca3af' }}>
                        검색 조건에 일치하는 회원이 없습니다.
                      </div>
                    ) : (
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                        <thead>
                          <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e5e7eb', color: '#475569' }}>
                            <th style={{ padding: '8px 12px', textAlign: 'left' }}>이름</th>
                            <th style={{ padding: '8px 12px', textAlign: 'left' }}>이메일</th>
                            <th style={{ padding: '8px 12px', textAlign: 'left' }}>연락처</th>
                            <th style={{ padding: '8px 10px', textAlign: 'center' }}>현재 상태</th>
                            <th style={{ padding: '8px 12px', textAlign: 'center' }}>선택</th>
                          </tr>
                        </thead>
                        <tbody>
                          {surveySearchResults.map(candidate => {
                            const isSelected = selectedSurveyMember?.id === candidate.id;
                            return (
                              <tr
                                key={candidate.id}
                                style={{
                                  borderBottom: '1px solid #f1f5f9',
                                  background: isSelected ? '#eff6ff' : '#fff'
                                }}
                              >
                                <td style={{ padding: '8px 12px', fontWeight: 600, color: '#0f172a' }}>{candidate.name}</td>
                                <td style={{ padding: '8px 12px', color: '#334155' }}>{candidate.email}</td>
                                <td style={{ padding: '8px 12px', color: '#334155' }}>{candidate.phone || '-'}</td>
                                <td style={{ padding: '8px 10px', textAlign: 'center' }}>{getStatusBadge(candidate.status)}</td>
                                <td style={{ padding: '8px 12px', textAlign: 'center' }}>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedSurveyMember(candidate);
                                      resetPreviewState();
                                    }}
                                    style={{
                                      padding: '4px 10px',
                                      background: isSelected ? '#1d4ed8' : '#f1f5f9',
                                      color: isSelected ? '#fff' : '#334155',
                                      border: isSelected ? 'none' : '1px solid #cbd5e1',
                                      borderRadius: '6px',
                                      fontSize: '0.78rem',
                                      fontWeight: 600,
                                      cursor: 'pointer'
                                    }}
                                  >
                                    {isSelected ? '선택됨 ✓' : '선택'}
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    )}
                  </div>
                )}

                {/* 선택된 회원의 현재 동의 상태 상세 카드 */}
                {selectedSurveyMember && (
                  <div style={{ background: '#f8fafc', border: '1px solid #bfdbfe', borderRadius: '10px', padding: '14px 16px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
                      <div>
                        <span style={{ fontSize: '0.76rem', background: '#dbeafe', color: '#1e40af', padding: '2px 8px', borderRadius: '6px', fontWeight: 700, marginRight: '8px' }}>
                          선택된 대상 회원
                        </span>
                        <strong style={{ fontSize: '0.92rem', color: '#0f172a' }}>
                          {selectedSurveyMember.name}
                        </strong>
                        <span style={{ fontSize: '0.84rem', color: '#475569', marginLeft: '8px' }}>
                          ({selectedSurveyMember.email} / {selectedSurveyMember.phone || '연락처 미등록'})
                        </span>
                      </div>
                      <div>{getStatusBadge(selectedSurveyMember.status)}</div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px', fontSize: '0.82rem', background: '#fff', padding: '10px 12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                      <div>
                        <span style={{ color: '#64748b' }}>개인정보 마케팅 이용: </span>
                        <strong style={{ color: selectedSurveyMember.privacy_marketing_consent ? '#16a34a' : '#64748b' }}>
                          {selectedSurveyMember.privacy_marketing_consent ? '동의' : '미동의'}
                        </strong>
                      </div>
                      <div>
                        <span style={{ color: '#64748b' }}>이메일 수신: </span>
                        <strong style={{ color: selectedSurveyMember.email_marketing_consent ? '#16a34a' : '#64748b' }}>
                          {selectedSurveyMember.email_marketing_consent ? '동의' : '미동의'}
                        </strong>
                      </div>
                      <div>
                        <span style={{ color: '#64748b' }}>문자(SMS) 수신: </span>
                        <strong style={{ color: selectedSurveyMember.sms_marketing_consent ? '#16a34a' : '#64748b' }}>
                          {selectedSurveyMember.sms_marketing_consent ? '동의' : '미동의'}
                        </strong>
                      </div>
                    </div>

                    <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: '8px', display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
                      <span>최근 신청경로: <strong>{getSourceLabel(selectedSurveyMember.consent_source)}</strong></span>
                      <span>
                        최종 설정일시:{' '}
                        <strong>
                          {selectedSurveyMember.consented_at
                            ? new Date(selectedSurveyMember.consented_at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })
                            : '기록 없음'}
                        </strong>
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* STEP 2: 항목별 설문 응답 입력 */}
              <div style={{ border: '1px solid #e2e8f0', borderRadius: '12px', padding: '18px' }}>
                <div style={{ fontSize: '0.92rem', fontWeight: 700, color: '#1e293b', marginBottom: '6px' }}>
                  2. 항목별 설문 응답 입력
                </div>
                <p style={{ fontSize: '0.8rem', color: '#64748b', margin: '0 0 14px' }}>
                  설문에서 실제 응답이 확인된 항목만 <strong>동의 확인</strong> 또는 <strong>미동의(거부) 확인</strong>으로 선택하세요. 확인되지 않은 항목은 기본값인 <strong>응답 미확인(기존 상태 유지)</strong>으로 두면 임의로 변경되지 않습니다.
                </p>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {[
                    {
                      id: 'privacy',
                      title: '개인정보 마케팅 이용 동의',
                      desc: '마케팅 목적의 개인정보 수집·이용 동의 여부 (이메일·문자 발송 대상이 되려면 필수)',
                      value: privacyChoice,
                      setter: setPrivacyChoice
                    },
                    {
                      id: 'email',
                      title: '광고성 정보 이메일 수신 동의',
                      desc: '이메일 채널을 통한 광고성 정보 수신 동의 여부',
                      value: emailChoice,
                      setter: setEmailChoice
                    },
                    {
                      id: 'sms',
                      title: '광고성 정보 문자(SMS) 수신 동의',
                      desc: '문자(SMS/MMS) 채널을 통한 광고성 정보 수신 동의 여부',
                      value: smsChoice,
                      setter: setSmsChoice
                    }
                  ].map(item => (
                    <div
                      key={item.id}
                      style={{
                        padding: '12px 14px',
                        borderRadius: '10px',
                        border: '1px solid #e5e7eb',
                        background: '#fafafa',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '12px'
                      }}
                    >
                      <div>
                        <div style={{ fontSize: '0.88rem', fontWeight: 600, color: '#111827' }}>{item.title}</div>
                        <div style={{ fontSize: '0.76rem', color: '#6b7280', marginTop: '2px' }}>{item.desc}</div>
                      </div>
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        {(['unconfirmed', 'agreed', 'rejected'] as TriStateInput[]).map(opt => {
                          const active = item.value === opt;
                          const bg =
                            !active
                              ? '#fff'
                              : opt === 'agreed'
                              ? '#16a34a'
                              : opt === 'rejected'
                              ? '#dc2626'
                              : '#475569';
                          return (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => {
                                item.setter(opt);
                                resetPreviewState();
                              }}
                              style={{
                                padding: '6px 12px',
                                borderRadius: '6px',
                                border: active ? 'none' : '1px solid #cbd5e1',
                                background: bg,
                                color: active ? '#fff' : '#334155',
                                fontSize: '0.8rem',
                                fontWeight: active ? 700 : 500,
                                cursor: 'pointer'
                              }}
                            >
                              {getTriStateLabel(opt)}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* STEP 3: 외부 동의 근거 기록 */}
              <div style={{ border: '1px solid #e2e8f0', borderRadius: '12px', padding: '18px' }}>
                <div style={{ fontSize: '0.92rem', fontWeight: 700, color: '#1e293b', marginBottom: '6px' }}>
                  3. 외부 동의 근거 기록 (신청 경로: 외부 설문)
                </div>
                <p style={{ fontSize: '0.8rem', color: '#64748b', margin: '0 0 14px' }}>
                  실제 설문 응답 일시와 관리자가 등록한 시각은 별도로 분리 저장되며, 현재 로그인한 등록 관리자 계정도 변경 이력에 함께 기록됩니다.
                </p>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '14px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                      설문명 <span style={{ color: '#dc2626' }}>*</span>
                    </label>
                    <input
                      type="text"
                      placeholder="예: 한경 언더라인 1기 회원 설문조사"
                      value={surveyName}
                      onChange={(e) => {
                        setSurveyName(e.target.value);
                        resetPreviewState();
                      }}
                      style={{
                        width: '100%',
                        padding: '9px 12px',
                        border: '1px solid #cbd5e1',
                        borderRadius: '8px',
                        fontSize: '0.85rem',
                        boxSizing: 'border-box'
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                      실제 설문 응답 일시 <span style={{ color: '#dc2626' }}>*</span>
                    </label>
                    <input
                      type="datetime-local"
                      value={surveyRespondedAt}
                      onChange={(e) => {
                        setSurveyRespondedAt(e.target.value);
                        resetPreviewState();
                      }}
                      style={{
                        width: '100%',
                        padding: '8px 12px',
                        border: '1px solid #cbd5e1',
                        borderRadius: '8px',
                        fontSize: '0.85rem',
                        boxSizing: 'border-box'
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                      응답번호 또는 증빙자료 참조 <span style={{ color: '#dc2626' }}>*</span>
                    </label>
                    <input
                      type="text"
                      placeholder="예: 응답 시트 Row #14 / FORM-2026-014"
                      value={surveyReference}
                      onChange={(e) => {
                        setSurveyReference(e.target.value);
                        resetPreviewState();
                      }}
                      style={{
                        width: '100%',
                        padding: '9px 12px',
                        border: '1px solid #cbd5e1',
                        borderRadius: '8px',
                        fontSize: '0.85rem',
                        boxSizing: 'border-box'
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* 충돌 또는 오류 안내 */}
              {(surveyModalError || conflictData) && (
                <div style={{
                  background: '#fef2f2',
                  border: '1px solid #fecaca',
                  borderRadius: '10px',
                  padding: '14px 16px',
                  color: '#991b1b',
                  fontSize: '0.84rem',
                  lineHeight: 1.55
                }}>
                  <div style={{ fontWeight: 700, marginBottom: conflictData ? '6px' : 0 }}>
                    ⚠️ {conflictData?.type === 'newer_record_exists'
                      ? '최신 동의/철회 기록 보호 안내 (덮어쓰기 차단)'
                      : conflictData?.type === 'duplicate_survey_response'
                      ? '중복 설문 응답 등록 방지 안내'
                      : surveyModalError}
                  </div>
                  {conflictData && (
                    <div>
                      <p style={{ margin: '0 0 8px' }}>{conflictData.message}</p>
                      {conflictData.latest_record && (
                        <div style={{ background: '#fff', padding: '10px 12px', borderRadius: '8px', border: '1px solid #fca5a5', fontSize: '0.8rem', color: '#7f1d1d' }}>
                          <div>• <strong>최신 기록 경로:</strong> {conflictData.latest_record.source_label} ({conflictData.latest_record.action_label})</div>
                          <div>• <strong>최신 처리 일시:</strong> {new Date(conflictData.latest_record.event_at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}</div>
                          <div>
                            • <strong>최신 설정 상태:</strong> {conflictData.latest_record.status_label} (개인정보: {conflictData.latest_record.privacy_marketing_consent ? '동의' : '미동의'}, 이메일: {conflictData.latest_record.email_marketing_consent ? '동의' : '미동의'}, 문자: {conflictData.latest_record.sms_marketing_consent ? '동의' : '미동의'})
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* STEP 4: 저장 전 변경사항 미리보기 */}
              {previewData && (
                <div style={{
                  border: '2px solid #1d4ed8',
                  borderRadius: '12px',
                  padding: '18px',
                  background: '#eff6ff'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
                    <div style={{ fontSize: '0.94rem', fontWeight: 700, color: '#1e3a8a' }}>
                      🔍 저장 전 변경 항목 미리보기
                    </div>
                    <span style={{ fontSize: '0.78rem', background: '#dbeafe', color: '#1e40af', padding: '3px 10px', borderRadius: '12px', fontWeight: 600 }}>
                      신청 경로: 외부 설문 | 등록 관리자: {previewData.evidence.registered_by_admin}
                    </span>
                  </div>

                  <div style={{ background: '#fff', borderRadius: '10px', border: '1px solid #bfdbfe', overflow: 'hidden', marginBottom: '12px' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.83rem' }}>
                      <thead>
                        <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569' }}>
                          <th style={{ padding: '10px 12px', textAlign: 'left' }}>항목</th>
                          <th style={{ padding: '10px 12px', textAlign: 'center' }}>설문 입력값</th>
                          <th style={{ padding: '10px 12px', textAlign: 'center' }}>변경 전</th>
                          <th style={{ padding: '10px 12px', textAlign: 'center' }}>변경 후</th>
                          <th style={{ padding: '10px 12px', textAlign: 'center' }}>변경 여부</th>
                        </tr>
                      </thead>
                      <tbody>
                        {previewData.diff.map(d => (
                          <tr key={d.field} style={{ borderBottom: '1px solid #f1f5f9' }}>
                            <td style={{ padding: '10px 12px', fontWeight: 600, color: '#0f172a' }}>{d.label}</td>
                            <td style={{ padding: '10px 12px', textAlign: 'center', color: '#475569' }}>
                              {getTriStateLabel(d.input_state)}
                            </td>
                            <td style={{ padding: '10px 12px', textAlign: 'center', color: d.before ? '#16a34a' : '#64748b' }}>
                              {d.before ? '동의' : '미동의'}
                            </td>
                            <td style={{ padding: '10px 12px', textAlign: 'center', fontWeight: 700, color: d.after ? '#16a34a' : '#dc2626' }}>
                              {d.after ? '동의' : '미동의'}
                            </td>
                            <td style={{ padding: '10px 12px', textAlign: 'center' }}>
                              {d.changed ? (
                                <span style={{ padding: '2px 8px', background: '#fef3c7', color: '#b45309', borderRadius: '8px', fontSize: '0.76rem', fontWeight: 700 }}>
                                  변경됨
                                </span>
                              ) : (
                                <span style={{ color: '#94a3b8', fontSize: '0.76rem' }}>유지</span>
                              )}
                            </td>
                          </tr>
                        ))}
                        <tr style={{ background: '#f8fafc' }}>
                          <td style={{ padding: '10px 12px', fontWeight: 700, color: '#0f172a' }}>종합 상태 및 발송 가능 채널</td>
                          <td style={{ padding: '10px 12px', textAlign: 'center', color: '#475569' }}>
                            {previewData.after.action_label}
                          </td>
                          <td style={{ padding: '10px 12px', textAlign: 'center' }}>
                            {previewData.before.status_label} (이메일:{previewData.before.is_email_eligible ? '가능' : '불가'} / 문자:{previewData.before.is_sms_eligible ? '가능' : '불가'})
                          </td>
                          <td style={{ padding: '10px 12px', textAlign: 'center', fontWeight: 700, color: '#1e3a8a' }}>
                            {previewData.after.status_label} (이메일:{previewData.after.is_email_eligible ? '가능' : '불가'} / 문자:{previewData.after.is_sms_eligible ? '가능' : '불가'})
                          </td>
                          <td style={{ padding: '10px 12px', textAlign: 'center' }}>
                            {previewData.before.status !== previewData.after.status ? (
                              <span style={{ padding: '2px 8px', background: '#dbeafe', color: '#1d4ed8', borderRadius: '8px', fontSize: '0.76rem', fontWeight: 700 }}>
                                상태 변경
                              </span>
                            ) : (
                              <span style={{ color: '#94a3b8', fontSize: '0.76rem' }}>상태 동일</span>
                            )}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  <div style={{ fontSize: '0.79rem', color: '#1e3a8a', display: 'flex', flexWrap: 'wrap', gap: '16px' }}>
                    <span>• <strong>설문명:</strong> {previewData.evidence.survey_name}</span>
                    <span>• <strong>실제 설문 응답 일시:</strong> {new Date(previewData.evidence.survey_responded_at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}</span>
                    <span>• <strong>응답번호/증빙참조:</strong> {previewData.evidence.survey_reference}</span>
                  </div>
                </div>
              )}

            </div>

            {/* 모달 푸터 액션 버튼 */}
            <div style={{ padding: '16px 24px', borderTop: '1px solid #e5e7eb', background: '#f8fafc', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
              <button
                type="button"
                onClick={() => setIsSurveyModalOpen(false)}
                style={{
                  padding: '9px 18px',
                  background: '#e2e8f0',
                  color: '#334155',
                  border: 'none',
                  borderRadius: '8px',
                  fontWeight: 600,
                  fontSize: '0.88rem',
                  cursor: 'pointer'
                }}
              >
                취소
              </button>

              <div style={{ display: 'flex', gap: '10px' }}>
                <button
                  type="button"
                  onClick={handlePreviewExternalSurvey}
                  disabled={previewLoading || commitLoading}
                  style={{
                    padding: '9px 18px',
                    background: '#fff',
                    color: '#1e3a8a',
                    border: '1px solid #1e3a8a',
                    borderRadius: '8px',
                    fontWeight: 700,
                    fontSize: '0.88rem',
                    cursor: (previewLoading || commitLoading) ? 'not-allowed' : 'pointer'
                  }}
                >
                  {previewLoading ? '검증 중...' : '변경사항 미리보기'}
                </button>

                <button
                  type="button"
                  onClick={handleCommitExternalSurvey}
                  disabled={!previewData || commitLoading}
                  style={{
                    padding: '9px 22px',
                    background: !previewData ? '#94a3b8' : '#1e3a8a',
                    color: '#fff',
                    border: 'none',
                    borderRadius: '8px',
                    fontWeight: 700,
                    fontSize: '0.88rem',
                    cursor: (!previewData || commitLoading) ? 'not-allowed' : 'pointer'
                  }}
                >
                  {commitLoading ? '등록 중...' : '외부 설문 동의 저장'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 변경 이력 확인 모달 */}
      {selectedUserForHistory && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0,0,0,0.5)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 99999,
          padding: '20px'
        }}>
          <div style={{
            background: '#fff',
            borderRadius: '16px',
            maxWidth: '640px',
            width: '100%',
            maxHeight: '85vh',
            display: 'flex',
            flexDirection: 'column',
            boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
            overflow: 'hidden'
          }}>
            {/* 모달 헤더 */}
            <div style={{ padding: '20px 24px', borderBottom: '1px solid #e5e7eb', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h3 style={{ fontSize: '1.15rem', fontWeight: 700, margin: '0 0 4px', color: '#111827' }}>
                  마케팅 동의 변경 이력
                </h3>
                <p style={{ fontSize: '0.84rem', color: '#6b7280', margin: 0 }}>
                  {selectedUserForHistory.name} ({selectedUserForHistory.email})
                </p>
              </div>
              <button
                onClick={() => setSelectedUserForHistory(null)}
                style={{ background: 'none', border: 'none', fontSize: '1.4rem', color: '#9ca3af', cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>

            {/* 모달 본문 (이력 리스트) */}
            <div style={{ padding: '24px', overflowY: 'auto', flex: 1 }}>
              {historyLoading ? (
                <div style={{ textAlign: 'center', padding: '40px 0', color: '#9ca3af' }}>
                  이력을 불러오는 중...
                </div>
              ) : historyList.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '40px 0', color: '#9ca3af' }}>
                  기록된 변경 이력이 없습니다.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  {historyList.map(h => (
                    <div
                      key={h.id}
                      style={{
                        padding: '16px',
                        border: '1px solid #e5e7eb',
                        borderRadius: '10px',
                        background: '#f9fafb'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', flexWrap: 'wrap', gap: '6px' }}>
                        <span style={{ fontWeight: 700, color: '#1e293b', fontSize: '0.9rem' }}>
                          {getActionLabel(h.action_type)}
                        </span>
                        <span style={{ fontSize: '0.78rem', color: '#94a3b8' }}>
                          {h.consent_source === 'external_survey' && h.survey_responded_at
                            ? `실제 설문 응답일시: ${new Date(h.survey_responded_at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}`
                            : new Date(h.created_at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}
                        </span>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', fontSize: '0.82rem', marginBottom: '8px' }}>
                        <div>개인정보: <strong style={{ color: h.privacy_marketing_consent ? '#16a34a' : '#64748b' }}>{h.privacy_marketing_consent ? '동의' : '미동의'}</strong></div>
                        <div>이메일: <strong style={{ color: h.email_marketing_consent ? '#16a34a' : '#64748b' }}>{h.email_marketing_consent ? '동의' : '미동의'}</strong></div>
                        <div>문자(SMS): <strong style={{ color: h.sms_marketing_consent ? '#16a34a' : '#64748b' }}>{h.sms_marketing_consent ? '동의' : '미동의'}</strong></div>
                      </div>
                      <div style={{ fontSize: '0.76rem', color: '#64748b', display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
                        <span>신청경로: <strong>{getSourceLabel(h.consent_source)}</strong></span>
                        <span>약관버전: <strong>{h.consent_version}</strong></span>
                      </div>
                      {h.consent_source === 'external_survey' && (
                        <div style={{
                          marginTop: '10px',
                          paddingTop: '10px',
                          borderTop: '1px dashed #cbd5e1',
                          fontSize: '0.76rem',
                          color: '#334155',
                          display: 'grid',
                          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                          gap: '6px'
                        }}>
                          <div>• 설문명: <strong>{h.survey_name || '-'}</strong></div>
                          <div>• 응답번호/증빙참조: <strong>{h.survey_reference || '-'}</strong></div>
                          <div>
                            • 설문 응답일시:{' '}
                            <strong>
                              {h.survey_responded_at
                                ? new Date(h.survey_responded_at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })
                                : '-'}
                            </strong>
                          </div>
                          <div>
                            • 관리자 등록시각:{' '}
                            <strong>
                              {h.admin_registered_at
                                ? new Date(h.admin_registered_at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })
                                : new Date(h.created_at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}
                            </strong>
                          </div>
                          <div>• 등록 관리자: <strong>{h.registered_by_admin || '-'}</strong></div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 모달 푸터 */}
            <div style={{ padding: '16px 24px', borderTop: '1px solid #e5e7eb', textAlign: 'right' }}>
              <button
                onClick={() => setSelectedUserForHistory(null)}
                style={{
                  padding: '8px 20px',
                  background: '#f3f4f6',
                  color: '#374151',
                  border: 'none',
                  borderRadius: '6px',
                  fontWeight: 600,
                  fontSize: '0.88rem',
                  cursor: 'pointer'
                }}
              >
                닫기
              </button>
            </div>

          </div>
        </div>
      )}

    </div>
  );
}
