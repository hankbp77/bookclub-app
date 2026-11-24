import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { isAdmin } from '@/utils/admin';
import { decryptProfilePii } from '@/lib/server/piiCrypto';
import { CURRENT_CONSENT_VERSION } from '@/constants/marketingTerms';
import { jsonNoStore } from '@/lib/server/jsonNoStore';

export const dynamic = 'force-dynamic';

type TriStateInput = 'agreed' | 'rejected' | 'unconfirmed';

function parseTriState(val: unknown): TriStateInput | null {
  if (val === 'agreed' || val === 'rejected' || val === 'unconfirmed') {
    return val;
  }
  return null;
}

function getSourceLabel(src: string | null | undefined): string {
  switch (src) {
    case 'signup': return '회원가입';
    case 'popup': return '안내팝업';
    case 'consent_page': return '동의페이지';
    case 'mypage': return '마이페이지';
    case 'external_survey': return '외부 설문';
    case 'system': return '시스템';
    default: return src || '미응답';
  }
}

function getActionLabel(act: string | null | undefined): string {
  switch (act) {
    case 'agree': return '최초 동의';
    case 'update': return '설정 변경';
    case 'reject': return '명시적 거부';
    case 'withdraw': return '수신 철회';
    default: return act || '변경';
  }
}

function getStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case 'agreed': return '동의';
    case 'rejected': return '거부';
    case 'withdrawn': return '철회';
    case 'unanswered':
    default: return '미응답';
  }
}

export async function POST(req: Request) {
  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return jsonNoStore({ error: '로그인 정보가 만료되었습니다. 다시 로그인해 주세요.' }, { status: 401 });
    }
    const match = authHeader.match(/^Bearer ([^\s]+)$/);
    const token = match?.[1];

    if (!token) {
      return jsonNoStore({ error: '로그인 정보가 만료되었습니다. 다시 로그인해 주세요.' }, { status: 401 });
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!serviceRoleKey) {
      return jsonNoStore({ error: '서버 설정 오류입니다.' }, { status: 500 });
    }

    const supabaseAuth = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } }
    });

    const { data: { user: adminUser }, error: userError } = await supabaseAuth.auth.getUser(token);
    if (userError || !adminUser) {
      return jsonNoStore({ error: '로그인 정보가 만료되었습니다. 다시 로그인해 주세요.' }, { status: 401 });
    }

    const adminEmail = adminUser.email?.trim().toLowerCase() || '';
    if (!adminEmail || !isAdmin(adminEmail)) {
      return jsonNoStore({ error: '관리자 허용 목록에 등록된 계정만 외부 설문 동의를 등록할 수 있습니다.' }, { status: 403 });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return jsonNoStore({ error: '잘못된 요청 형식입니다.' }, { status: 400 });
    }

    const mode: 'preview' | 'commit' = body.mode === 'commit' ? 'commit' : 'preview';
    const targetUserId = typeof body.user_id === 'string' ? body.user_id.trim() : '';
    const surveyName = typeof body.survey_name === 'string' ? body.survey_name.trim() : '';
    const surveyRespondedAtRaw = typeof body.survey_responded_at === 'string' ? body.survey_responded_at.trim() : '';
    const surveyReference = typeof body.survey_reference === 'string' ? body.survey_reference.trim() : '';

    const privacyInput = parseTriState(body.privacy_marketing_consent);
    const emailInput = parseTriState(body.email_marketing_consent);
    const smsInput = parseTriState(body.sms_marketing_consent);

    if (!targetUserId) {
      return jsonNoStore({ error: '대상 회원을 먼저 검색하여 명시적으로 선택해 주세요.' }, { status: 400 });
    }

    if (!privacyInput || !emailInput || !smsInput) {
      return jsonNoStore({ error: '개인정보 마케팅 이용, 이메일 수신, 문자 수신 항목의 응답 상태를 올바르게 지정해 주세요.' }, { status: 400 });
    }

    if (privacyInput === 'unconfirmed' && emailInput === 'unconfirmed' && smsInput === 'unconfirmed') {
      return jsonNoStore({ error: '최소 1개 이상의 항목에 대해 설문 응답(동의 또는 미동의/거부)이 확인되어야 등록할 수 있습니다.' }, { status: 400 });
    }

    if (!surveyName) {
      return jsonNoStore({ error: '설문명을 입력해 주세요.' }, { status: 400 });
    }

    if (!surveyRespondedAtRaw) {
      return jsonNoStore({ error: '실제 설문 응답 일시를 입력해 주세요.' }, { status: 400 });
    }

    const respondedDate = new Date(surveyRespondedAtRaw);
    if (isNaN(respondedDate.getTime())) {
      return jsonNoStore({ error: '유효한 설문 응답 일시 형식이 아닙니다.' }, { status: 400 });
    }

    const nowDate = new Date();
    if (respondedDate.getTime() > nowDate.getTime() + 5 * 60 * 1000) {
      return jsonNoStore({ error: '설문 응답 일시는 현재 시각 이후(미래)로 설정할 수 없습니다.' }, { status: 400 });
    }

    if (!surveyReference) {
      return jsonNoStore({ error: '응답번호 또는 증빙자료 참조를 입력해 주세요.' }, { status: 400 });
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

    // 1. 대상 회원이 실제 활성 회원인지 확인
    const { data: authTarget, error: authTargetErr } = await supabaseAdmin.auth.admin.getUserById(targetUserId);
    if (authTargetErr || !authTarget?.user) {
      return jsonNoStore({ error: '선택한 회원 계정을 찾을 수 없거나 이미 탈퇴한 회원입니다.' }, { status: 404 });
    }

    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('id, name, phone, phone_enc, created_at')
      .eq('id', targetUserId)
      .maybeSingle();

    if (!profile) {
      return jsonNoStore({ error: '선택한 회원의 프로필 정보를 찾을 수 없습니다.' }, { status: 404 });
    }

    let decryptedPhone = profile.phone || '';
    if (profile.phone_enc) {
      try {
        decryptedPhone = await decryptProfilePii(profile.phone_enc, {
          profileId: profile.id,
          field: 'phone'
        });
      } catch {
        decryptedPhone = profile.phone || '';
      }
    }

    // 2. 현재 동의 상태 및 기존 변경 이력 조회
    const { data: currentConsent } = await supabaseAdmin
      .from('marketing_consents')
      .select('*')
      .eq('user_id', targetUserId)
      .maybeSingle();

    const { data: userHistory } = await supabaseAdmin
      .from('marketing_consent_history')
      .select('*')
      .eq('user_id', targetUserId)
      .order('created_at', { ascending: false });

    // 3. 중복 설문 응답 검사 (전체 이력에서 동일 설문명 + 동일 응답번호/증빙참조가 있는지 확인)
    const { data: duplicateHistoryRows } = await supabaseAdmin
      .from('marketing_consent_history')
      .select('id, user_id, survey_name, survey_reference, survey_responded_at, admin_registered_at, registered_by_admin, created_at')
      .eq('consent_source', 'external_survey')
      .ilike('survey_name', surveyName)
      .ilike('survey_reference', surveyReference)
      .limit(5);

    const exactDuplicate = (duplicateHistoryRows || []).find(
      row =>
        (row.survey_name || '').trim().toLowerCase() === surveyName.toLowerCase() &&
        (row.survey_reference || '').trim().toLowerCase() === surveyReference.toLowerCase()
    );

    if (exactDuplicate) {
      const isSameUser = exactDuplicate.user_id === targetUserId;
      return jsonNoStore({
        error: isSameUser
          ? `이미 동일한 설문 응답(${surveyName} / ${surveyReference})이 해당 회원에게 등록되어 있습니다.`
          : `동일한 설문 응답(${surveyName} / ${surveyReference})이 이미 다른 회원 계정에 등록되어 있어 중복 등록할 수 없습니다.`,
        conflict: {
          type: 'duplicate_survey_response',
          message: isSameUser
            ? `해당 회원에게 동일한 설문 응답(${surveyName} / 참조: ${surveyReference})이 이미 등록되어 있습니다.`
            : `동일한 설문명(${surveyName})과 응답번호/증빙참조(${surveyReference})가 이미 다른 회원에게 등록되어 있습니다.`,
          registered_at: exactDuplicate.admin_registered_at || exactDuplicate.created_at,
          registered_by: exactDuplicate.registered_by_admin || '-'
        }
      }, { status: 409 });
    }

    // 4. 최신 기록 보호: 설문 응답 일시 이후에 홈페이지(또는 최신 설문)에서 동의를 변경·거부·철회한 기록이 있는지 검사
    const surveyRespondedMs = respondedDate.getTime();
    const newerConflicts: Array<{
      source: string;
      source_label: string;
      action_type: string;
      action_label: string;
      status: string;
      status_label: string;
      event_at: string;
      privacy_marketing_consent: boolean;
      email_marketing_consent: boolean;
      sms_marketing_consent: boolean;
    }> = [];

    for (const h of (userHistory || [])) {
      if (h.action_type === 'periodic_notice') continue;
      // 이력의 실제 의사표시 시각: 외부 설문이면 survey_responded_at, 홈페이지면 created_at
      const effectiveHistDateStr = (h.consent_source === 'external_survey' && h.survey_responded_at)
        ? h.survey_responded_at
        : h.created_at;
      const histMs = new Date(effectiveHistDateStr).getTime();
      if (!isNaN(histMs) && histMs > surveyRespondedMs) {
        newerConflicts.push({
          source: h.consent_source,
          source_label: getSourceLabel(h.consent_source),
          action_type: h.action_type,
          action_label: getActionLabel(h.action_type),
          status: h.status,
          status_label: getStatusLabel(h.status),
          event_at: effectiveHistDateStr,
          privacy_marketing_consent: Boolean(h.privacy_marketing_consent),
          email_marketing_consent: Boolean(h.email_marketing_consent),
          sms_marketing_consent: Boolean(h.sms_marketing_consent)
        });
      }
    }

    // 만약 history에 없더라도 currentConsent에 명시적 응답(동의/거부/철회)이 있고 그 시각이 설문 응답 일시보다 최신인 경우 보호
    if (newerConflicts.length === 0 && currentConsent && currentConsent.status !== 'unanswered') {
      const currentEffectiveDateStr =
        (currentConsent.consent_source === 'external_survey' && currentConsent.survey_responded_at)
          ? currentConsent.survey_responded_at
          : (currentConsent.consented_at || currentConsent.updated_at);
      if (currentEffectiveDateStr) {
        const currentMs = new Date(currentEffectiveDateStr).getTime();
        // signup 시 unanswered로만 생성된 초기 행은 위 status !== 'unanswered'로 이미 제외됨
        if (!isNaN(currentMs) && currentMs > surveyRespondedMs) {
          newerConflicts.push({
            source: currentConsent.consent_source,
            source_label: getSourceLabel(currentConsent.consent_source),
            action_type: currentConsent.status === 'withdrawn' ? 'withdraw' : currentConsent.status === 'rejected' ? 'reject' : 'update',
            action_label: getStatusLabel(currentConsent.status),
            status: currentConsent.status,
            status_label: getStatusLabel(currentConsent.status),
            event_at: currentEffectiveDateStr,
            privacy_marketing_consent: Boolean(currentConsent.privacy_marketing_consent),
            email_marketing_consent: Boolean(currentConsent.email_marketing_consent),
            sms_marketing_consent: Boolean(currentConsent.sms_marketing_consent)
          });
        }
      }
    }

    if (newerConflicts.length > 0) {
      const latestConflict = newerConflicts[0];
      const conflictTimeKst = new Date(latestConflict.event_at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' });
      const surveyTimeKst = respondedDate.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' });
      return jsonNoStore({
        error: `설문 응답 일시(${surveyTimeKst}) 이후에 회원이 [${latestConflict.source_label}]에서 직접 설정(${latestConflict.action_label} · ${conflictTimeKst})한 최신 기록이 존재하여 과거 설문으로 덮어쓸 수 없습니다.`,
        conflict: {
          type: 'newer_record_exists',
          message: `설문 응답 일시(${surveyTimeKst}) 이후에 [${latestConflict.source_label}]에서 '${latestConflict.action_label}' 처리된 최신 기록(${conflictTimeKst})이 존재합니다. 회원의 최신 의사표시 보호를 위해 과거 설문 응답으로 덮어쓰지 않습니다.`,
          survey_responded_at: respondedDate.toISOString(),
          latest_record: latestConflict,
          conflicts: newerConflicts
        }
      }, { status: 409 });
    }

    // 5. 항목별 병합 계산 (응답이 확인된 항목만 적용, 미확인 항목은 기존 상태 유지)
    const oldStatus: 'unanswered' | 'agreed' | 'rejected' | 'withdrawn' = currentConsent?.status || 'unanswered';
    const oldPrivacy = Boolean(currentConsent?.privacy_marketing_consent);
    const oldEmail = Boolean(currentConsent?.email_marketing_consent);
    const oldSms = Boolean(currentConsent?.sms_marketing_consent);

    let nextPrivacy = privacyInput === 'unconfirmed' ? oldPrivacy : (privacyInput === 'agreed');
    let nextEmail = emailInput === 'unconfirmed' ? oldEmail : (emailInput === 'agreed');
    let nextSms = smsInput === 'unconfirmed' ? oldSms : (smsInput === 'agreed');

    // 개인정보 마케팅 이용 동의가 명시적으로 거부된 경우, 채널 수신도 활성화될 수 없음
    if (privacyInput === 'rejected') {
      nextPrivacy = false;
      nextEmail = false;
      nextSms = false;
    }

    // 이메일 또는 문자 수신에 동의했으나 개인정보 마케팅 이용 동의가 없는 경우 검증 오류 반환
    if ((nextEmail || nextSms) && !nextPrivacy) {
      return jsonNoStore({
        error: '이메일 또는 문자(SMS) 수신 동의를 적용하려면 [개인정보 마케팅 이용 동의]도 동의 상태여야 합니다. 설문의 개인정보 마케팅 이용 동의 여부를 확인해 주세요.'
      }, { status: 400 });
    }

    const wasAgreedOrWithdrawn = oldStatus === 'agreed' || oldStatus === 'withdrawn';
    let nextStatus: 'unanswered' | 'agreed' | 'rejected' | 'withdrawn';
    let nextAction: 'agree' | 'update' | 'reject' | 'withdraw';

    if (nextPrivacy) {
      nextStatus = 'agreed';
      nextAction = oldStatus === 'agreed' ? 'update' : 'agree';
    } else {
      nextEmail = false;
      nextSms = false;
      if (wasAgreedOrWithdrawn) {
        nextStatus = 'withdrawn';
        nextAction = 'withdraw';
      } else {
        nextStatus = 'rejected';
        nextAction = 'reject';
      }
    }

    const oldEmailEligible = oldPrivacy && oldEmail && oldStatus === 'agreed';
    const oldSmsEligible = oldPrivacy && oldSms && oldStatus === 'agreed';
    const nextEmailEligible = nextPrivacy && nextEmail && nextStatus === 'agreed';
    const nextSmsEligible = nextPrivacy && nextSms && nextStatus === 'agreed';

    const diffItems = [
      {
        field: 'privacy_marketing_consent',
        label: '개인정보 마케팅 이용 동의',
        input_state: privacyInput,
        before: oldPrivacy,
        after: nextPrivacy,
        changed: oldPrivacy !== nextPrivacy
      },
      {
        field: 'email_marketing_consent',
        label: '광고성 정보 이메일 수신 동의',
        input_state: emailInput,
        before: oldEmail,
        after: nextEmail,
        changed: oldEmail !== nextEmail
      },
      {
        field: 'sms_marketing_consent',
        label: '광고성 정보 문자(SMS) 수신 동의',
        input_state: smsInput,
        before: oldSms,
        after: nextSms,
        changed: oldSms !== nextSms
      }
    ];

    const previewPayload = {
      member: {
        id: profile.id,
        name: profile.name || '미등록',
        email: authTarget.user.email || '',
        phone: decryptedPhone
      },
      before: {
        status: oldStatus,
        status_label: getStatusLabel(oldStatus),
        privacy_marketing_consent: oldPrivacy,
        email_marketing_consent: oldEmail,
        sms_marketing_consent: oldSms,
        is_email_eligible: oldEmailEligible,
        is_sms_eligible: oldSmsEligible,
        consent_source: currentConsent?.consent_source || '-',
        consent_source_label: getSourceLabel(currentConsent?.consent_source),
        consented_at: currentConsent?.consented_at || null
      },
      after: {
        status: nextStatus,
        status_label: getStatusLabel(nextStatus),
        action_type: nextAction,
        action_label: getActionLabel(nextAction),
        privacy_marketing_consent: nextPrivacy,
        email_marketing_consent: nextEmail,
        sms_marketing_consent: nextSms,
        is_email_eligible: nextEmailEligible,
        is_sms_eligible: nextSmsEligible,
        consent_source: 'external_survey',
        consent_source_label: '외부 설문',
        consented_at: respondedDate.toISOString()
      },
      diff: diffItems,
      has_any_change:
        oldStatus !== nextStatus ||
        oldPrivacy !== nextPrivacy ||
        oldEmail !== nextEmail ||
        oldSms !== nextSms,
      evidence: {
        survey_name: surveyName,
        survey_responded_at: respondedDate.toISOString(),
        survey_reference: surveyReference,
        registered_by_admin: adminEmail,
        consent_source: 'external_survey',
        consent_version: CURRENT_CONSENT_VERSION
      }
    };

    if (mode === 'preview') {
      return jsonNoStore({
        success: true,
        mode: 'preview',
        preview: previewPayload
      });
    }

    // 6. Commit (실제 DB 저장)
    const adminRegisteredAt = new Date().toISOString();
    const confirmDueDate = new Date(respondedDate.getTime());
    confirmDueDate.setFullYear(confirmDueDate.getFullYear() + 2);

    const nextConfirmDue =
      nextStatus === 'agreed' && (nextEmail || nextSms)
        ? confirmDueDate.toISOString()
        : null;

    const upsertRow = {
      user_id: targetUserId,
      status: nextStatus,
      privacy_marketing_consent: nextPrivacy,
      email_marketing_consent: nextEmail,
      sms_marketing_consent: nextSms,
      consent_version: CURRENT_CONSENT_VERSION,
      consent_source: 'external_survey',
      consented_at: respondedDate.toISOString(),
      next_confirm_due: nextConfirmDue,
      survey_name: surveyName,
      survey_responded_at: respondedDate.toISOString(),
      survey_reference: surveyReference,
      registered_by_admin: adminEmail,
      admin_registered_at: adminRegisteredAt,
      updated_at: adminRegisteredAt
    };

    const { data: savedConsent, error: upsertErr } = await supabaseAdmin
      .from('marketing_consents')
      .upsert(upsertRow, { onConflict: 'user_id' })
      .select('*')
      .maybeSingle();

    if (upsertErr) {
      console.error('Failed to upsert external survey consent:', upsertErr);
      if (upsertErr.code === '23505') {
        return jsonNoStore({
          error: `이미 동일한 설문 응답(${surveyName} / ${surveyReference})이 등록되어 있습니다.`
        }, { status: 409 });
      }
      return jsonNoStore({ error: '외부 설문 동의 저장 중 오류가 발생했습니다.' }, { status: 500 });
    }

    // DB 트리거(audit_marketing_consent)가 이력을 생성했는지 확인하고, 없을 경우 보완 삽입
    const { data: verifyHist } = await supabaseAdmin
      .from('marketing_consent_history')
      .select('id')
      .eq('user_id', targetUserId)
      .eq('consent_source', 'external_survey')
      .eq('survey_name', surveyName)
      .eq('survey_reference', surveyReference)
      .limit(1);

    if (!verifyHist || verifyHist.length === 0) {
      const { error: histErr } = await supabaseAdmin
        .from('marketing_consent_history')
        .insert({
          user_id: targetUserId,
          status: nextStatus,
          privacy_marketing_consent: nextPrivacy,
          email_marketing_consent: nextEmail,
          sms_marketing_consent: nextSms,
          action_type: nextAction,
          consent_version: CURRENT_CONSENT_VERSION,
          consent_source: 'external_survey',
          survey_name: surveyName,
          survey_responded_at: respondedDate.toISOString(),
          survey_reference: surveyReference,
          registered_by_admin: adminEmail,
          admin_registered_at: adminRegisteredAt,
          created_at: adminRegisteredAt
        });

      if (histErr) {
        console.error('Failed to insert fallback external survey consent history:', histErr);
        return jsonNoStore({ error: '외부 설문 동의 이력 저장 중 오류가 발생했습니다.' }, { status: 500 });
      }
    }

    return jsonNoStore({
      success: true,
      mode: 'commit',
      consent: savedConsent || upsertRow,
      preview: {
        ...previewPayload,
        evidence: {
          ...previewPayload.evidence,
          admin_registered_at: adminRegisteredAt
        }
      }
    });

  } catch (error: any) {
    console.error('POST /api/admin/marketing-consents/external-survey error:', error);
    return jsonNoStore({ error: '외부 설문 동의 처리 중 서버 오류가 발생했습니다.' }, { status: 500 });
  }
}
