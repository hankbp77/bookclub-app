"use client";
import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabaseClient';
import ApologyPopup from '@/components/ApologyPopup';
import EventPopup from '@/components/EventPopup';


const RECOMMENDATIONS = [
  { body: <>쏟아지는 경제·재테크 이슈를<br className="hidden md:inline" /> 책으로 차분히 정리하고 싶어요.</>, target: '경제 흐름을 잡고 싶은 30대 직장인' },
  { body: <>주식, 자기계발, 예술까지<br className="hidden md:inline" /> 필요한 분야를 골라 시야를 넓히고 싶어요.</>, target: '관심사를 넓히고 싶은 20대 대학생' },
  { body: <>혼자서는 미루기 쉬운 독서를<br className="hidden md:inline" /> 다른 사람들과 꾸준히 이어가고 싶어요.</>, target: '함께 읽는 힘이 필요한 40대 직장인' },
  { body: <>정해진 책보다 관심이 생긴 순간,<br className="hidden md:inline" /> 원하는 신간을 골라 읽고 싶어요.</>, target: '내 취향대로 고르고 싶은 30대 독서가' },
  { body: <>하루 30분씩 읽으며<br className="hidden md:inline" /> 꾸준한 독서 습관을 만들고 싶어요.</>, target: '독서 루틴을 만들고 싶은 20대 사회초년생' }
];

const formatCycleDate = (value?: string | null, includeYear = false) => {
  if (!value) return '';
  const [year, month, day] = value.split('-').map(Number);
  return includeYear ? `${year}년 ${month}월 ${day}일` : `${month}월 ${day}일`;
};

const formatKoreanTimestampDate = (value?: string | null) => {
  if (!value) return '';
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: 'long',
    day: 'numeric',
  }).format(new Date(value));
};

export default function Home() {
  const [books, setBooks] = useState<any[]>([]);
  const [cycleLabel, setCycleLabel] = useState<string>('로딩중...');
  const [activeCycle, setActiveCycle] = useState<any>(null);
  const [loadingBooks, setLoadingBooks] = useState(true);
  const [faqOpen, setFaqOpen] = useState<number | null>(null);
  const [membershipStatus, setMembershipStatus] = useState<'none' | 'closing' | 'closed' | 'loading'>('loading');
  // 지금 구독 신청(모집) 기간인 기수가 있는지 — null 은 확인 중
  const [subscriptionOpen, setSubscriptionOpen] = useState<boolean | null>(null);
  const [nextCycleName, setNextCycleName] = useState<string | null>(null);

  const [user, setUser] = useState<any>(null);
  const router = useRouter();

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
    });
    return () => {
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    async function fetchStatus() {
      try {
        const res = await fetch(`/api/cycles/subscribers-count`);
        if (res.ok) {
          const data = await res.json();
          setMembershipStatus(data.status);
        } else {
          setMembershipStatus('none');
        }
      } catch (e) {
        setMembershipStatus('none');
      }
    }
    fetchStatus();
  }, []);

  // 모집 기간 확인: 구독 신청 기간 안에 있는 기수가 하나도 없으면 모집 마감으로 표시
  useEffect(() => {
    async function fetchOpenCycles() {
      try {
        const res = await fetch('/api/cycles/open', { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          setSubscriptionOpen(Array.isArray(data.cycles) && data.cycles.length > 0);
        }
      } catch (e) {
        // 확인 실패 시에는 기존 동작(정원 기준)만 사용
      }
      const { data: nextCycles } = await supabase
        .from('cycles')
        .select('name, label')
        .eq('status', 'upcoming')
        .order('subscription_start_date', { ascending: true })
        .limit(1);
      if (nextCycles && nextCycles.length > 0) {
        setNextCycleName(nextCycles[0].name || nextCycles[0].label || null);
      }
    }
    fetchOpenCycles();
  }, []);

  const handleSubscribeClick = async (e: React.MouseEvent) => {
    e.preventDefault();
    if (membershipStatus === 'closed' || subscriptionOpen === false) return;
    if (!user) {
      window.dispatchEvent(new CustomEvent('open-login'));
      return;
    }
    router.push('/payment');
  };

  useEffect(() => {
    async function loadBooks() {
      const { data: cycles } = await supabase.from('cycles').select('*').eq('status', 'active').order('start_date', { ascending: false }).limit(1);
      if (cycles && cycles.length > 0) {
        const cycle = cycles[0];
        setCycleLabel(cycle.label);
        setActiveCycle(cycle);
        const { data: bData } = await supabase.from('books').select('*').eq('cycle_id', cycle.id).order('order_idx', { ascending: true }).order('created_at', { ascending: true });
        if (bData) {
          const sortedBooks = [...bData].slice(0, 25);
          const formatted = sortedBooks.map((b: any, i: number) => {
            const colors = [
              { bg: '#3b4b72', bgDark: '#121931' }, // CES 2026 (블루)
              { bg: '#c0392b', bgDark: '#7b241c' }, // 정리 (레드)
              { bg: '#c9a000', bgDark: '#7a6000' }, // 리츠 (골드)
              { bg: '#2ecc40', bgDark: '#1a7a26' }, // 퍼지키즈 (그린)
              { bg: '#171717', bgDark: '#000000' }, // 철학 (다크)
              { bg: '#605856', bgDark: '#3b3433' }, // 투자 (그레이)
            ];
            const c = colors[i % colors.length];
            return {
              id: b.id,
              title: b.title,
              author: b.author,
              genre: b.genre,
              color: `book-${(i % 6) + 1}`,
              bg: b.bg || c.bg,
              bgDark: b.bgDark || c.bgDark,
              img: b.cover,
              tags: b.tags || [],
              desc: b.description,
              lecture: b.lecture,
              is_new: b.is_new || false,
              ebook_url: b.ebook_url || '',
              benefit: b.lecture ? '+ 저자 강연권' : ''
            };
          });
          setBooks(formatted);
        }
      } else {
        setCycleLabel('준비된 기수가 없습니다.');
      }
      setLoadingBooks(false);
    }
    loadBooks();
  }, []);

  // Scroll reveal observer
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('visible');
          }
        });
      },
      { threshold: 0.15, rootMargin: '0px 0px -40px 0px' }
    );
    document.querySelectorAll('.reveal').forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [books]);

  return (
    <>
        <>
          {/* HERO */}
          <section className="hero" style={{ paddingBottom: '40px', minHeight: 'auto' }}>
            <div className="hero-title-container">
              <p className="hero-slogan">책 속에서 우연히 발견한 한 문장이<br className="hidden md:inline" /> 당신의 인생을 바꿔놓을 수도 있습니다.</p>
              <h1 className="hero-underline-title">
                <span className="underline-draw"></span>
                <span className="text-reveal-container">
                  {'언더라인'.split('').map((char, i) => (
                    <span key={i} className="char-reveal" style={{ animationDelay: `${0.3 + i * 0.25}s` }}>{char}</span>
                  ))}
                </span>
              </h1>
            </div>
             <p className="hero-sub hero-sub-animate" style={{ maxWidth: '640px', marginTop: '40px', textAlign: 'center' }}>
              하루 30분, 3개월 동안 꾸준히<br />
              독서 루틴을 만들어 가는<br />
              한경 독서클럽, 언더라인입니다.<br />
              <br />
              더 넓은 세상, 인생의 교양, 성장의 지혜를 찾는 모두를 위한 독서클럽,<br />
              한경 언더라인에 오신 걸 환영합니다.
            </p>

            {/* CSS styles for Hero animation */}
            <style>{`
              @import url('https://fonts.googleapis.com/css2?family=Gowun+Batang:wght@400;700&display=swap');
              .hero {
                min-height: auto !important;
                justify-content: flex-start !important;
              }
              .hero-title-container {
                display: flex;
                flex-direction: column;
                align-items: center;
                margin-bottom: 24px;
                padding-top: 48px;
              }
              .hero-slogan {
                font-size: 1.15rem;
                font-weight: 500;
                color: var(--text-mid);
                margin-bottom: 16px;
                text-align: center;
                opacity: 0;
                transform: translateY(12px);
                animation: fadeUpSlogan 0.8s 0.8s cubic-bezier(0.25, 0.46, 0.45, 0.94) forwards;
              }
              .hero-underline-title {
                position: relative;
                font-family: 'Gowun Batang', var(--serif);
                font-size: clamp(2.8rem, 6vw, 4.2rem);
                font-weight: 700;
                color: var(--text);
                line-height: 1.2;
                padding-bottom: 10px;
                display: inline-block;
                letter-spacing: -0.01em;
              }
              .underline-draw {
                position: absolute;
                bottom: 0;
                left: 0;
                width: 100%;
                height: 6px;
                background-color: var(--accent);
                transform: scaleX(0);
                transform-origin: left;
                animation: drawLine 1.2s 0.1s cubic-bezier(0.22, 1, 0.36, 1) forwards;
              }
              .text-reveal-container {
                display: inline-block;
              }
              .char-reveal {
                display: inline-block;
                opacity: 0;
                animation: charRevealAnim 0.5s ease forwards;
              }
              @keyframes charRevealAnim {
                from { opacity: 0; }
                to   { opacity: 1; }
              }
              .hero-sub-animate {
                opacity: 0;
                transform: translateY(12px);
                animation: fadeUpSub 0.8s 1.6s cubic-bezier(0.25, 0.46, 0.45, 0.94) forwards !important;
              }
              @keyframes drawLine { to { transform: scaleX(1); } }
              @keyframes revealText { to { opacity: 1; transform: translateY(0); } }
              @keyframes fadeUpSlogan { to { opacity: 1; transform: translateY(0); } }
              @keyframes fadeUpSub { to { opacity: 1; transform: translateY(0); } }
            `}</style>

            {/* HERO BOOK ROLLING */}
            {books.length > 0 && (
              <div className="hero-book-rolling" style={{ maxWidth: '960px', width: '100%', marginTop: '48px', opacity: 0, animation: 'fadeUpHeroBooks 0.6s 1.8s ease forwards' }}>
                <style>{`
                  @keyframes fadeUpHeroBooks {
                    from { opacity: 0; transform: translateY(16px); }
                    to { opacity: 1; transform: translateY(0); }
                  }
                  .hero-book-rolling {
                    overflow: hidden;
                    -webkit-mask-image: linear-gradient(to right, transparent 0%, #000 8%, #000 92%, transparent 100%);
                    mask-image: linear-gradient(to right, transparent 0%, #000 8%, #000 92%, transparent 100%);
                  }
                  .hero-rolling-track {
                    display: flex;
                    gap: 24px;
                    width: max-content;
                    animation: heroBookScroll 40s linear infinite;
                  }
                  @keyframes heroBookScroll {
                    0% { transform: translateX(0); }
                    100% { transform: translateX(-50%); }
                  }
                  .hero-rolling-item {
                    flex-shrink: 0;
                    width: 120px;
                    text-align: center;
                    pointer-events: none;
                    user-select: none;
                  }
                  .hero-rolling-cover {
                    width: 120px;
                    height: 180px;
                    border-radius: 4px 10px 10px 4px;
                    overflow: hidden;
                    box-shadow: -3px 5px 16px rgba(0,0,0,0.15);
                    margin-bottom: 10px;
                  }
                  .hero-rolling-cover img {
                    width: 100%;
                    height: 100%;
                    object-fit: cover;
                    display: block;
                  }
                  .hero-rolling-title {
                    font-size: 0.72rem;
                    font-weight: 600;
                    color: var(--text);
                    line-height: 1.35;
                    margin-bottom: 2px;
                    white-space: nowrap;
                    overflow: hidden;
                    text-overflow: ellipsis;
                  }
                  .hero-rolling-author {
                    font-size: 0.65rem;
                    color: var(--text-muted);
                  }
                  @media (max-width: 600px) {
                    .hero-rolling-item { width: 100px; }
                    .hero-rolling-cover { width: 100px; height: 150px; }
                    .hero-rolling-track { gap: 16px; }
                  }
                `}</style>
                <div className="hero-rolling-track">
                  {[...books.slice(0, 10), ...books.slice(0, 10)].map((book, i) => (
                    <div key={i} className="hero-rolling-item" style={{ position: 'relative' }}>
                      {book.is_new && <div style={{ position: 'absolute', top: '-8px', left: '-8px', width: '36px', height: '36px', background: 'linear-gradient(135deg, #e74c3c 0%, #c0392b 100%)', color: '#fff', fontSize: '0.55rem', fontWeight: 800, borderRadius: '50%', zIndex: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', letterSpacing: '0.03em', boxShadow: '0 3px 10px rgba(231,76,60,0.5)', transform: 'rotate(-12deg)' }}>NEW</div>}
                      <div className="hero-rolling-cover">
                        <img src={book.img} alt={book.title} />
                      </div>
                      <p className="hero-rolling-title">{book.title}</p>
                      <p className="hero-rolling-author">{book.author}</p>
                    </div>
                  ))}
                </div>
                <div style={{ textAlign: 'center', marginTop: '32px' }}>
                  <Link href="/books" style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '14px 36px', background: 'var(--accent)', color: '#fff', border: 'none', borderRadius: '100px', fontSize: '0.95rem', fontWeight: 600, cursor: 'pointer', boxShadow: '0 4px 20px rgba(252,102,64,0.35)', textDecoration: 'none', transition: 'all 0.2s' }}>
                    전체 도서 보러가기 →
                  </Link>
                </div>
              </div>
            )}
          </section>
        </>

      {/* 가입 혜택 */}
      <section className="service-section">
        <div className="service-inner">
          <div className="service-header reveal">
            <p className="section-label">언더라인 회원이 되면</p>
            <h2 className="section-title">다양한 혜택으로<br />책 읽는 즐거움이 커집니다.</h2>
          </div>
          <div className="service-cards" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
            <div className="service-card reveal" style={{ transitionDelay: '0.1s' }}>
              <div className="card-icon"><img src="/uploads/benefit_welcome_v2.jpg" alt="웰컴 굿즈" /></div>
              <p className="card-tag">독서 습관을 만드는</p>
              <h3 className="card-title">웰컴 굿즈</h3>
              <p className="card-desc">30분을 기록할 수 있는 모래시계와 독서노트, 엽서 세트를 드립니다.<br />(가입 시, 최초 1회 무료 배송)</p>
            </div>
            <div className="service-card reveal" style={{ transitionDelay: '0.2s' }}>
              <div className="card-icon"><img src="/uploads/books-4-update.jpg" alt="도서" /></div>
              <p className="card-tag">경제부터 인문, 예술까지</p>
              <h3 className="card-title">도서 4권 제공</h3>
              <p className="card-desc">신간부터 스테디셀러까지, 전체 도서 목록 중 4권을 선택해 받아보실 수 있습니다. 신간은 매달 업데이트합니다.</p>
            </div>
            <div className="service-card reveal" style={{ transitionDelay: '0.3s' }}>
              <div className="card-icon"><img src="/uploads/benefit_booktalk.png" alt="북토크" /></div>
              <p className="card-tag">저자와의 만남</p>
              <h3 className="card-title">북토크 무료 초대</h3>
              <p className="card-desc">수시로 진행하는 오프라인 저자 북토크에 클럽 회원님 중 선착순 무료 참석 기회가 주어집니다.</p>
            </div>
            <div className="service-card reveal" style={{ transitionDelay: '0.4s' }}>
              <div className="card-icon"><img src="/uploads/benefit_arte.jpg" alt="아르떼/필" /></div>
              <p className="card-tag">한경 문화 행사 초대 이벤트</p>
              <h3 className="card-title">한경 아르떼/필 티켓</h3>
              <p className="card-desc">한경아르떼 전시회 및 한경아르떼필 오케스트라 연주회 티켓 증정 등 다양한 이벤트 참여 기회를 제공합니다.</p>
            </div>
          </div>
        </div>
      </section>

      {/* 독서클럽 소개 */}
      <section className="service-section" style={{ background: 'var(--bg)' }}>
        <div className="service-inner">
          <div className="service-header reveal">
            <p className="section-label">독서클럽 소개</p>
            <h2 className="section-title">하루 30분,<br />삶이 바뀌는 독서 루틴</h2>
            <p className="service-lead">한경 언더라인 독서클럽</p>
            <p className="section-desc">당신의 30분은 어디에 쓰이나요?<br />이 짧은 시간이 쌓이면 세상을 바라보는 생각과 시선,<br />그리고 삶이 달라집니다.<br /><br />'책'을 통해 나를 만들어가는 시간 —<br />오늘의 30분이 내일의 당신을 만듭니다.</p>
          </div>
        </div>
      </section>

      {/* FLOW */}
      <section className="flow-section">
        <div className="flow-inner">
          <div className="flow-header reveal">
            <p className="section-label">가입 플로우</p>
            <h2 className="section-title">시작은 간단합니다</h2>
            <p className="section-desc">4단계로 완성되는 나만의 독서 생활</p>
          </div>
          <div className="flow-steps">
            <div className="flow-step reveal" style={{ transitionDelay: '0.05s' }}>
              <div className="step-circle">01</div>
              <p className="step-num">STEP 1</p>
              <h4 className="step-title">북클럽 가입</h4>
              <p className="step-desc">기수별 가입 진행</p>
            </div>
            <div className="flow-step reveal" style={{ transitionDelay: '0.15s' }}>
              <div className="step-circle">02</div>
              <p className="step-num">STEP 2</p>
              <h4 className="step-title">웰컴 굿즈 수령</h4>
              <p className="step-desc">신청 기간 종료 후<br />집으로 배송</p>
            </div>
            <div className="flow-step reveal" style={{ transitionDelay: '0.25s' }}>
              <div className="step-circle">03</div>
              <p className="step-num">STEP 3</p>
              <h4 className="step-title">도서 선택</h4>
              <p className="step-desc">3개월간 총 4권<br />자유 선택</p>
            </div>
            <div className="flow-step reveal" style={{ transitionDelay: '0.35s' }}>
              <div className="step-circle">04</div>
              <p className="step-num">STEP 4</p>
              <h4 className="step-title">집으로 배송</h4>
              <p className="step-desc">도서를 선택한 달에 배송</p>
            </div>
          </div>
        </div>
      </section>

      {/* RECOMMENDATIONS */}
      <section className="review-section">
        <div className="review-inner">
          <div className="review-header reveal">
            <p className="section-label">한경 언더라인</p>
            <h2 className="section-title">이런 분들에게<br />추천해요</h2>
          </div>
          <div className="review-marquee reveal">
            <div className="marquee-track">
              {[...RECOMMENDATIONS, ...RECOMMENDATIONS].map((r, i) => (
                <div key={i} className="review-card mini">
                  <p className="review-quote">{r.body}</p>
                  <p className="review-author">{r.target}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* PLAN */}
      <section className="plan-section" id="plan">
        <div className="plan-inner">
          <p className="section-label plan-label reveal">구독 플랜</p>
          <h2 className="section-title plan-title reveal">지금, 한경 언더라인 독서클럽을<br />시작하세요.</h2>


          <div className="plan-card reveal">
            <p className="plan-name">한경 언더라인 독서클럽 3개월권</p>
            <p className="plan-price"><span className="price-number">45,000</span><span className="price-unit">원</span></p>
            <p className="plan-period">3개월 구독 · 일시납</p>
            
            {activeCycle?.recruitment_start_date && activeCycle?.recruitment_end_date && (
              <div style={{
                marginTop: '16px',
                padding: '12px 16px',
                background: 'rgba(255, 255, 255, 0.08)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                borderRadius: '8px',
                fontSize: '0.9rem',
                fontWeight: 600,
                color: '#f3f4f6',
                textAlign: 'center',
                wordBreak: 'keep-all',
                lineHeight: '1.4'
              }}>
                {(() => {
                  const startYear = activeCycle.recruitment_start_date.split('-')[0];
                  const endYear = activeCycle.recruitment_end_date.split('-')[0];
                  const sameYear = startYear === endYear;
                  
                  const startLabel = formatCycleDate(activeCycle.recruitment_start_date, !sameYear);
                  const endLabel = formatCycleDate(activeCycle.recruitment_end_date, !sameYear);
                  const cycleNumberLabel = activeCycle.name?.match(/\d+기/)?.[0] || activeCycle.label || activeCycle.name || '현재 기수';
                  
                  return `${cycleNumberLabel} 모집 기간 : ${startLabel} ~ ${endLabel}`;
                })()}
              </div>
            )}
            
            {(() => {
              // 정원이 찼거나(기존) 모집 기간이 끝났으면 마감
              const isMembershipClosed = membershipStatus === 'closed' || subscriptionOpen === false;
              const closedCycleName = activeCycle?.name || activeCycle?.label || '이번 기수';
              return (
                <>
                <button
                  onClick={handleSubscribeClick}
                  className="plan-btn"
                  disabled={isMembershipClosed}
                  style={{
                    marginTop: activeCycle?.recruitment_start_date && activeCycle?.recruitment_end_date ? '20px' : '24px',
                    display: 'inline-block',
                    width: '100%',
                    border: 'none',
                    cursor: isMembershipClosed ? 'not-allowed' : 'pointer',
                    textDecoration: 'none',
                    textAlign: 'center',
                    background: isMembershipClosed ? 'var(--button-disable)' : undefined,
                    boxShadow: isMembershipClosed ? 'none' : undefined,
                    color: isMembershipClosed ? '#fff' : undefined,
                    transform: isMembershipClosed ? 'none' : undefined,
                  }}
                >
                  {isMembershipClosed ? '모집 마감' : '구독 신청하기'}
                </button>
                {isMembershipClosed && (
                  <p style={{ marginTop: '14px', fontSize: '0.85rem', lineHeight: 1.6, textAlign: 'center', color: 'rgba(255,255,255,0.75)' }}>
                    {closedCycleName} 모집이 마감되었어요.<br />
                    {nextCycleName || '다음 기수'}에서 만나요.
                  </p>
                )}
                </>
              );
            })()}

          </div>

          {/* 유의사항 */}
          <div style={{ marginTop: '36px', padding: '28px 32px', background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '16px', textAlign: 'left' }}>
            <p style={{ fontSize: '0.82rem', fontWeight: 700, color: 'rgba(255,255,255,0.65)', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '6px' }}>
              ⓘ 유의사항
            </p>
            <div style={{ fontSize: '0.78rem', color: 'rgba(255,255,255,0.4)', lineHeight: 1.85, display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <p>※ 한경 언더라인 독서클럽은 3개월 단위의 기수제 멤버십 서비스로 운영됩니다.</p>
              <p>※ 구독 문의 : 전화 02-360-4555 (운영시간 10:00 ~ 16:00, 주말·공휴일·점심시간 제외) 또는 하단 1:1 문의</p>
              
              <p style={{ marginTop: '12px', fontWeight: 600, color: 'rgba(255,255,255,0.5)', borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '14px' }}>
                ── 중도해약 및 환불 안내 ──
              </p>
              <p><strong style={{ color: 'rgba(255,255,255,0.55)' }}>청약철회 (전액 환불):</strong> 결제일로부터 7일 이내에 요청 시 전액 환불이 가능합니다. 단, 지류 도서 및 웰컴굿즈가 이미 발송되었거나 e-book 등 디지털 콘텐츠를 다운로드·열람한 경우에는 청약철회가 제한될 수 있습니다.</p>
              <p><strong style={{ color: 'rgba(255,255,255,0.55)' }}>중도 해지 환불 공식:</strong> 결제 개시 후 중도 해지 시에는 총 결제금액에서 이미 제공된 리워드의 실제 판매가와 발생한 배송비를 공제한 후 차액을 환불해 드립니다.</p>
              <p style={{ padding: '8px 12px', background: 'rgba(255,255,255,0.05)', borderRadius: '8px', fontWeight: 500, color: 'rgba(255,255,255,0.5)' }}>
                환불금액 = 총 결제금액 - 기제공 혜택 상당액(지류도서/웰컴굿즈/e-book 등) - 발생 배송비
              </p>
              <p>차감 금액의 총합이 결제 금액을 초과하는 경우 추가 비용은 청구되지 않으며 환불 금액은 없는 것으로 합니다.</p>
              <p><strong style={{ color: 'rgba(255,255,255,0.55)' }}>디지털 콘텐츠 기준:</strong> e-book 및 PDF 다운로드 또는 열람이 개시된 경우 해당 콘텐츠는 이미 이용된 것으로 간주하여 환불 금액 산정 시 정가 차감됩니다.</p>
              <p><strong style={{ color: 'rgba(255,255,255,0.55)' }}>신용카드 결제 시:</strong> 환불은 카드취소로만 가능하며, 카드 결제 요금을 부분 취소하기 어려운 경우는 전액 취소 후 차액 납입을 요청할 수 있습니다.</p>
            </div>
          </div>

        </div>
      </section>

      {/* FAQ */}
      <section className="faq-section" id="faq">
        <div className="faq-inner">
          <p className="section-label reveal">FAQ</p>
          <h2 className="section-title reveal">자주 묻는 질문</h2>
          <div className="faq-list reveal">
            {[
              {
                question: '웰컴 굿즈는 언제 배송되나요?',
                answer: (
                  <>
                    모집기간 완료 후 9월 1일부터 순차적으로 배송됩니다.<br />
                    영업일 기준 2주 이내 발송되며,<br />
                    배송 일정이 지연될 경우 개별 안내를 통해 알려드립니다.
                  </>
                ),
              },
              {
                question: '도서는 신청 후 언제 배송되나요?',
                answer: (
                  <>
                    모집기간 완료 후 9월 1일부터 순차적으로 배송됩니다.<br />
                    도서는 매주 금요일, 주 1회 발송되며,<br />
                    택배 배송 특성상 지역에 따라 수령까지 3~5일 정도 소요될 수 있습니다.
                  </>
                ),
              },
              {
                question: '3개월 동안 도서 4권을 한 번에 신청해야 하나요?',
                answer: (
                  <>
                    아닙니다.
                    <br />
                    도서는 한 번에 신청하시거나, 원하시는 시점에 맞춰 1권씩 나누어 신청하실 수 있습니다.
                  </>
                ),
              },
              {
                question: '신간 도서는 언제 업데이트 되나요?',
                answer: (
                  <>
                    신간 도서는 매월 초 홈페이지를 통해 업데이트됩니다.
                    <br />
                    또한 <strong style={{ color: '#fff' }}>한국경제신문 출판사</strong> 카카오톡 채널을 친구 추가하시면 업데이트 소식을 더욱 빠르게 받아보실 수 있습니다.
                  </>
                ),
              },
              {
                question: '가입 이후 중도 환불이 가능한가요?',
                answer: (
                  <>
                    결제일로부터 7일 이내에는 청약철회를 요청하실 수 있습니다.
                    <br />
                    다만 아래의 경우 청약철회가 제한될 수 있습니다.
                    <ul className="faq-sub-list">
                      <li>도서 및 웰컴 키트가 이미 발송된 경우</li>
                      <li>디지털 콘텐츠의 다운로드 또는 열람이 시작된 경우</li>
                      <li>회원 맞춤형으로 제작된 상품이 제공된 경우</li>
                    </ul>
                    자세한 내용은 홈페이지 하단의 환불정책을 참고해 주세요.
                  </>
                ),
              },
              {
                question: '독서 모임은 아무나 개설할 수 있나요?',
                answer: (
                  <>
                    네, 누구나 독서 모임을 개설하실 수 있습니다.
                    <br />
                    원데이 모임부터 정기적으로 운영하는 지속형 모임까지 원하는 컨셉과 방식에 맞춰 자유롭게 개설하고 운영하실 수 있습니다.
                    <br /><br />
                    다만 영업, 광고 등의 목적으로 독서모임이 개설되는 경우 별도 공지 없이 삭제 처리될 수 있습니다.
                  </>
                ),
              },
              {
                question: '도서는 미리 선택할 수 있나요?',
                answer: (
                  <>
                    구독 결제 후 도서는 미리 선택하실 수 있으며,<br />
                    선택한 도서는 이후에도 수정 가능합니다.
                    {activeCycle?.shipping_start_date && (
                      <>
                        <br />
                        단, 도서 발송은 {formatKoreanTimestampDate(activeCycle.shipping_start_date)}부터 순차적으로 진행될 예정입니다.
                      </>
                    )}
                  </>
                ),
              },
              {
                question: '활동 및 참여는 언제부터 시작되나요?',
                answer: (
                  <>
                    {activeCycle?.activity_start_date && (
                      <>
                        독서클럽 활동은 {formatCycleDate(activeCycle.activity_start_date)}부터 시작됩니다.<br />
                      </>
                    )}
                    {activeCycle?.recruitment_start_date && activeCycle?.recruitment_end_date && (
                      <>
                        모집 기간은 {formatCycleDate(activeCycle.recruitment_start_date)}부터 {formatCycleDate(activeCycle.recruitment_end_date)}까지이며,<br />
                      </>
                    )}
                    독서모임 및 각종 이벤트 참여는 모집 종료 후 가능합니다.
                  </>
                ),
              },
            ].map((item, idx) => (
              <div key={idx} className={`faq-item${faqOpen === idx ? ' faq-item--open' : ''}`}>
                <button
                  className="faq-question"
                  onClick={() => setFaqOpen(faqOpen === idx ? null : idx)}
                  aria-expanded={faqOpen === idx}
                >
                  <span className="faq-q-text">Q. {item.question}</span>
                  <span className="faq-icon">{faqOpen === idx ? '−' : '+'}</span>
                </button>
                <div className="faq-answer-wrap" style={{ maxHeight: faqOpen === idx ? '600px' : '0' }}>
                  <div className="faq-answer">{item.answer}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
      <ApologyPopup />
      <EventPopup />
    </>
  );
}
