-- ==========================================================
-- 외부 설문 동의 등록 기능 지원 마이그레이션
-- 1. consent_source 에 'external_survey' 추가
-- 2. 외부 설문 근거 기록 컬럼 추가 (설문명, 실제 설문 응답 일시, 응답번호/증빙참조, 등록 관리자, 관리자 등록 시각)
-- 3.同一 설문 응답 중복 등록 방지 유니크 인덱스 생성
-- 4. 트리거(prepare_marketing_consent, audit_marketing_consent) 보완:
--    - external_survey 경로 허용
--    - 외부 설문 등록 시 실제 설문 응답 일시(survey_responded_at / consented_at) 보존
--    - 이력 테이블에 외부 설문 근거 및 등록 관리자/등록 시각 자동 기록
-- ==========================================================
BEGIN;

-- 1. marketing_consents 컬럼 추가
ALTER TABLE public.marketing_consents
  ADD COLUMN IF NOT EXISTS survey_name text,
  ADD COLUMN IF NOT EXISTS survey_responded_at timestamptz,
  ADD COLUMN IF NOT EXISTS survey_reference text,
  ADD COLUMN IF NOT EXISTS registered_by_admin text,
  ADD COLUMN IF NOT EXISTS admin_registered_at timestamptz;

-- 2. marketing_consent_history 컬럼 추가
ALTER TABLE public.marketing_consent_history
  ADD COLUMN IF NOT EXISTS survey_name text,
  ADD COLUMN IF NOT EXISTS survey_responded_at timestamptz,
  ADD COLUMN IF NOT EXISTS survey_reference text,
  ADD COLUMN IF NOT EXISTS registered_by_admin text,
  ADD COLUMN IF NOT EXISTS admin_registered_at timestamptz;

-- 3. consent_source 체크 제약조건 갱신 ('external_survey' 추가)
ALTER TABLE public.marketing_consents
  DROP CONSTRAINT IF EXISTS marketing_consents_consent_source_check;

ALTER TABLE public.marketing_consents
  ADD CONSTRAINT marketing_consents_consent_source_check
  CHECK (consent_source IN ('signup', 'popup', 'consent_page', 'mypage', 'system', 'external_survey'));

-- 4. 같은 설문 응답(설문명 + 응답번호/증빙참조) 중복 등록 방지 인덱스
CREATE UNIQUE INDEX IF NOT EXISTS idx_marketing_consent_history_unique_survey_ref
  ON public.marketing_consent_history (lower(btrim(survey_name)), lower(btrim(survey_reference)))
  WHERE consent_source = 'external_survey'
    AND survey_name IS NOT NULL
    AND survey_reference IS NOT NULL;

-- 5. prepare_marketing_consent 트리거 함수 갱신
CREATE OR REPLACE FUNCTION public.prepare_marketing_consent()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  same_choices boolean := false;
  had_channel boolean := false;
  effective_consent_ts timestamptz;
BEGIN
  IF TG_OP='UPDATE' AND NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'Cannot change the consent owner';
  END IF;
  IF NEW.status IS NULL OR NEW.status NOT IN ('unanswered','agreed','rejected','withdrawn')
    OR NEW.consent_source IS NULL OR NEW.consent_source NOT IN ('signup','popup','consent_page','mypage','system','external_survey')
    OR NEW.consent_version IS NULL OR length(NEW.consent_version)=0
    OR NEW.privacy_marketing_consent IS NULL OR NEW.email_marketing_consent IS NULL OR NEW.sms_marketing_consent IS NULL
  THEN RAISE EXCEPTION 'Invalid marketing consent'; END IF;
  IF (NEW.email_marketing_consent OR NEW.sms_marketing_consent) AND NOT NEW.privacy_marketing_consent THEN
    RAISE EXCEPTION 'Marketing privacy consent is required for either channel';
  END IF;
  IF NEW.status IN ('unanswered','rejected','withdrawn') AND
    (NEW.privacy_marketing_consent OR NEW.email_marketing_consent OR NEW.sms_marketing_consent)
  THEN RAISE EXCEPTION 'Non-consenting status cannot have active consent flags'; END IF;
  IF NEW.status='agreed' AND NOT NEW.privacy_marketing_consent THEN
    RAISE EXCEPTION 'Agreed status requires marketing privacy consent';
  END IF;

  -- 외부 설문 동의 등록인 경우 근거 필수 검증
  IF NEW.consent_source='external_survey' THEN
    IF NEW.survey_name IS NULL OR length(btrim(NEW.survey_name))=0
      OR NEW.survey_responded_at IS NULL
      OR NEW.survey_reference IS NULL OR length(btrim(NEW.survey_reference))=0
      OR NEW.registered_by_admin IS NULL OR length(btrim(NEW.registered_by_admin))=0
    THEN
      RAISE EXCEPTION 'External survey consent requires survey_name, survey_responded_at, survey_reference, and registered_by_admin';
    END IF;
    NEW.admin_registered_at := COALESCE(NEW.admin_registered_at, now());
  ELSE
    -- 일반 홈페이지 경로로 변경할 때는 외부 설문 메타데이터를 현재 상태 행에서 초기화(이력에는 보존됨)
    NEW.survey_name := NULL;
    NEW.survey_responded_at := NULL;
    NEW.survey_reference := NULL;
    NEW.registered_by_admin := NULL;
    NEW.admin_registered_at := NULL;
  END IF;

  IF TG_OP='UPDATE' THEN
    -- 모든 항목 OFF는 기존 동의가 있으면 철회로 처리합니다.
    IF NEW.status='rejected' AND OLD.status IN ('agreed','withdrawn') THEN NEW.status:='withdrawn'; END IF;
    IF NEW.status='unanswered' AND OLD.status<>'unanswered' THEN
      RAISE EXCEPTION 'An explicit decision cannot be reset to unanswered';
    END IF;
    NEW.created_at:=OLD.created_at;
    same_choices := ROW(NEW.status,NEW.privacy_marketing_consent,NEW.email_marketing_consent,NEW.sms_marketing_consent,NEW.consent_version)
      IS NOT DISTINCT FROM ROW(OLD.status,OLD.privacy_marketing_consent,OLD.email_marketing_consent,OLD.sms_marketing_consent,OLD.consent_version);
    IF same_choices AND NEW.consent_source <> 'external_survey' THEN
      NEW.consent_source:=OLD.consent_source;
      NEW.consented_at:=OLD.consented_at;
      NEW.next_confirm_due:=OLD.next_confirm_due;
      NEW.last_confirmed_at:=OLD.last_confirmed_at;
      NEW.updated_at:=OLD.updated_at;
      NEW.survey_name:=OLD.survey_name;
      NEW.survey_responded_at:=OLD.survey_responded_at;
      NEW.survey_reference:=OLD.survey_reference;
      NEW.registered_by_admin:=OLD.registered_by_admin;
      NEW.admin_registered_at:=OLD.admin_registered_at;
      RETURN NEW;
    END IF;
    had_channel:=OLD.status='agreed' AND OLD.privacy_marketing_consent AND (OLD.email_marketing_consent OR OLD.sms_marketing_consent);
  ELSE
    NEW.created_at:=now();
  END IF;

  NEW.updated_at:=now();

  IF NEW.consent_source='external_survey' THEN
    effective_consent_ts := NEW.survey_responded_at;
  ELSE
    effective_consent_ts := now();
  END IF;

  IF NEW.status='agreed' THEN
    IF NEW.consent_source='external_survey' THEN
      NEW.consented_at := effective_consent_ts;
    ELSIF TG_OP='UPDATE' AND OLD.status='agreed' THEN
      NEW.consented_at := OLD.consented_at;
    ELSE
      NEW.consented_at := effective_consent_ts;
    END IF;

    IF NEW.email_marketing_consent OR NEW.sms_marketing_consent THEN
      IF TG_OP='UPDATE' AND had_channel AND NEW.consent_source <> 'external_survey' THEN
        -- 채널 변경 때마다 정기 안내 기한을 뒤로 미루지 않습니다.
        NEW.next_confirm_due:=COALESCE(OLD.next_confirm_due,OLD.consented_at + interval '2 years',now());
        NEW.last_confirmed_at:=OLD.last_confirmed_at;
      ELSE
        NEW.next_confirm_due:=effective_consent_ts + interval '2 years';
        NEW.last_confirmed_at:=NULL;
      END IF;
    ELSE
      NEW.next_confirm_due:=NULL;
      NEW.last_confirmed_at:=NULL;
    END IF;
  ELSE
    IF NEW.consent_source='external_survey' THEN
      NEW.consented_at := effective_consent_ts;
    ELSE
      NEW.consented_at := NULL;
    END IF;
    NEW.next_confirm_due:=NULL;
    NEW.last_confirmed_at:=NULL;
  END IF;
  RETURN NEW;
END $$;

-- 6. audit_marketing_consent 트리거 함수 갱신
CREATE OR REPLACE FUNCTION public.audit_marketing_consent()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE action text;
BEGIN
  IF TG_OP='UPDATE' THEN
    IF ROW(NEW.status,NEW.privacy_marketing_consent,NEW.email_marketing_consent,NEW.sms_marketing_consent,NEW.consent_version)
      IS NOT DISTINCT FROM ROW(OLD.status,OLD.privacy_marketing_consent,OLD.email_marketing_consent,OLD.sms_marketing_consent,OLD.consent_version)
      AND NEW.consent_source <> 'external_survey'
    THEN RETURN NEW; END IF;
  ELSIF NEW.status='unanswered' THEN
    RETURN NEW;
  END IF;

  IF NEW.status='withdrawn' THEN action:='withdraw';
  ELSIF NEW.status='rejected' THEN action:='reject';
  ELSIF TG_OP='INSERT' THEN action:='agree';
  ELSIF OLD.status<>'agreed' THEN action:='agree';
  ELSE action:='update'; END IF;

  INSERT INTO public.marketing_consent_history (
    user_id,status,privacy_marketing_consent,email_marketing_consent,sms_marketing_consent,
    action_type,consent_version,consent_source,created_at,
    survey_name,survey_responded_at,survey_reference,registered_by_admin,admin_registered_at
  ) VALUES (
    NEW.user_id,NEW.status,NEW.privacy_marketing_consent,NEW.email_marketing_consent,NEW.sms_marketing_consent,
    action,NEW.consent_version,NEW.consent_source,NEW.updated_at,
    NEW.survey_name,NEW.survey_responded_at,NEW.survey_reference,NEW.registered_by_admin,NEW.admin_registered_at
  );
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.prepare_marketing_consent() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.audit_marketing_consent() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
