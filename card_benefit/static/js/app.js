(() => {
  const cardList = document.getElementById("card-list");
  const emptyHint = document.getElementById("empty-hint");
  const inboxToggleBtn = document.getElementById("inbox-toggle");
  const inboxList = document.getElementById("inbox-list");
  const inboxCount = document.getElementById("inbox-count");
  const noBenefitToggleBtn = document.getElementById("no-benefit-toggle");
  const noBenefitList = document.getElementById("no-benefit-list");
  const noBenefitCount = document.getElementById("no-benefit-count");
  const trashToggleBtn = document.getElementById("trash-toggle");
  const trashList = document.getElementById("trash-list");
  const trashCount = document.getElementById("trash-count");
  const alertsBtn = document.getElementById("btn-alerts");
  const alertsTotalCount = document.getElementById("alerts-total-count");
  const alertsModal = document.getElementById("alerts-modal");

  // 결제 알림/혜택없음/휴지통/중복의심 네 가지를 합쳐서 헤더의 "알림"
  // 버튼 하나로 보여준다 - 넷 중 하나라도 render될 때마다 호출해서
  // 버튼 표시 여부/합계 숫자를 최신으로 맞춘다.
  function updateAlertsButton() {
    const total = (state.inbox || []).length
      + (state.no_benefit || []).length
      + (state.trash || []).length
      + (state.suspected_duplicates || []).length;
    alertsBtn.style.display = total ? "" : "none";
    alertsTotalCount.textContent = total ? `${total}` : "";
  }
  alertsBtn.addEventListener("click", () => alertsModal.classList.add("open"));
  document.getElementById("alerts-close").addEventListener("click", () => alertsModal.classList.remove("open"));

  const CARD_COLORS = ["#a78bfa", "#ec4899", "#fab219", "#22c55e", "#3987e5", "#f97316"];

  function hexToRgba(hex, alpha) {
    const h = hex.replace("#", "");
    const r = parseInt(h.substring(0, 2), 16);
    const g = parseInt(h.substring(2, 4), 16);
    const b = parseInt(h.substring(4, 6), 16);
    return `rgba(${r},${g},${b},${alpha})`;
  }

  // 카드/대출/고정지출/보험 박스마다 다른 색 배경 틴트를 입혀서 서로
  // 구분되게 한다(전부 class="card"라 배경이 다 똑같았음). 제목 글씨색은
  // 템플릿이 이미 직접 색을 넣어둔 경우(대출 만기임박 경고 등)는 그대로
  // 둔다 - 장식용 틴트가 그 경고색을 덮어쓰면 안 되므로. 외곽선/네온
  // 테두리도 전부 똑같은 네온 노랑으로 고정했었는데(요청으로 넣었다가
  // 보기 싫다고 원복 요청받음), 배경/제목과 똑같은 색으로 되돌린다.
  function colorForIndex(idx) {
    return CARD_COLORS[idx % CARD_COLORS.length];
  }

  function applyCardColorTint(el, color) {
    const titleEl = el.querySelector(".card-title");
    if (titleEl && !titleEl.style.color) titleEl.style.color = color;
    if (!color.startsWith("#")) {
      // 빌려올 카드 색이 없는 경우(현금/계좌이체 등) - 무채색 기본
      // 테두리만 쓰고 배경 틴트/네온 글로우는 넣지 않는다.
      el.style.borderColor = "var(--border)";
      el.style.boxShadow = "none";
      return;
    }
    el.style.background = `linear-gradient(${hexToRgba(color, 0.07)}, ${hexToRgba(color, 0.07)}), var(--surface)`;
    el.style.borderColor = color;
    el.style.boxShadow = `0 0 7px -2px ${hexToRgba(color, 0.65)}`;
  }

  // 지출 항목은 자기 목록 안에서의 순서가 아니라, 실제로 결제하는 카드의
  // 색을 그대로 따라간다(카드탭에서 그 카드에 준 고유색) - "지출탭 상단
  // 합계박스"(카드별 합계 알약)가 이미 이렇게 계산하던 방식과 동일하게
  // 맞춘다. 카드로 안 내는 항목(현금/계좌이체 등)은 빌려올 카드 색이
  // 없으므로 무채색으로 둔다.
  function colorForCardId(cardId) {
    const idx = state.cards.findIndex((c) => c.id === cardId);
    return idx >= 0 ? colorForIndex(idx) : "var(--text-muted)";
  }

  let state = { cards: [], inbox: [], no_benefit: [], trash: [], loans: [], recurring_payments: [], insurances: [], medical_expenses: [], suspected_duplicates: [], stocks: [], unassigned_attachments: [] };
  let inboxOpen = false;
  let noBenefitOpen = false;
  let trashOpen = false;

  // 알림 모달의 4개 탭(결제 알림/혜택없음/휴지통/중복의심)은 아코디언처럼
  // 하나만 열리게 한다 - 다른 탭을 누르면 이전에 열려있던 건 자동으로
  // 닫고 누른 탭만 연다(같은 탭을 다시 누르면 닫음).
  function toggleAlertTab(which) {
    const wasOpen = { inbox: inboxOpen, noBenefit: noBenefitOpen, trash: trashOpen, dup: dupOpen }[which];
    inboxOpen = false;
    noBenefitOpen = false;
    trashOpen = false;
    dupOpen = false;
    if (!wasOpen) {
      if (which === "inbox") inboxOpen = true;
      else if (which === "noBenefit") noBenefitOpen = true;
      else if (which === "trash") trashOpen = true;
      else if (which === "dup") dupOpen = true;
    }
    render();
  }
  // null = 진짜 이번 달(필터 없음). "YYYY-MM" 문자열이면 카드 탭의 "사용내역"
  // 목록뿐 아니라 한도/잔여/전월실적까지 전부 그 달 기준으로 같이 바뀐다.
  // (배정 모달은 예외 - 알림 자체의 결제 달 기준으로 따로 불러옴, 아래 참고)
  let selectedMonth = null;
  const openLogPanels = new Set(); // benefit id 목록 - 펼쳐진 사용내역 기억
  const openMemoPanels = new Set(); // "card-1", "benefit-3" 같은 키 - 펼쳐진 설명 기억
  const openCompactPanels = new Set(); // card id 목록 - "월/연 횟수 혜택" 펼침 기억
  const openCardNoBenefitPanels = new Set(); // card id 목록 - 카드별 "혜택없음 처리 내역" 펼침 기억

  async function api(url, options) {
    if (selectedMonth) {
      url += (url.includes("?") ? "&" : "?") + "month=" + encodeURIComponent(selectedMonth);
    }
    const res = await fetch(url, options);
    const data = await res.json();
    if (!res.ok) {
      alert(data.error || "오류가 발생했습니다.");
      throw new Error(data.error || "request failed");
    }
    return data;
  }

  function currentMonthStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  }

  function shiftMonthStr(ym, delta) {
    const [y, m] = ym.split("-").map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  }

  // 사용 기간 시작일만 고르면 "시작일+1개월-1일"을 끝나는 날로 자동
  // 계산해서 보여준다(전기요금처럼 매번 "n일~다음달 n-1일" 패턴이라
  // 끝나는 날짜까지 직접 입력할 필요 없게). 31일처럼 다음달에 없는
  // 날짜는 그 달 마지막 날로 자연스럽게 당겨진다(Date 객체가 알아서
  // 처리 - 예: 1/31 + 1개월 = 3/3이 아니라 2월 마지막날이 되게 day를
  // 0으로 줘서 "다음다음달 0일"(=다음달 마지막날) 방식으로 계산).
  function usagePeriodEndDate(startStr) {
    const [y, m, d] = startStr.split("-").map(Number);
    const nextMonthLastDay = new Date(y, m + 1, 0).getDate();
    const endDay = Math.min(d, nextMonthLastDay) - 1;
    const end = endDay >= 1 ? new Date(y, m, endDay) : new Date(y, m - 1, nextMonthLastDay);
    return `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, "0")}-${String(end.getDate()).padStart(2, "0")}`;
  }

  function updateUsagePeriodPreview() {
    const startVal = document.getElementById("recurring-usage-period-start").value;
    const preview = document.getElementById("recurring-usage-period-preview");
    if (!startVal) {
      preview.style.display = "none";
      return;
    }
    preview.textContent = `사용기간: ${shortDateRange(`${startVal} ~ ${usagePeriodEndDate(startVal)}`)}`;
    preview.style.display = "";
  }

  function renderMonthBar() {
    const ym = selectedMonth || currentMonthStr();
    const [y, m] = ym.split("-").map(Number);
    document.getElementById("month-label").textContent = `${y}년 ${m}월`;
    const isCurrent = !selectedMonth;
    document.getElementById("month-today").style.display = isCurrent ? "none" : "";
    document.getElementById("month-next").disabled = isCurrent;
  }

  document.getElementById("month-prev").addEventListener("click", async () => {
    selectedMonth = shiftMonthStr(selectedMonth || currentMonthStr(), -1);
    state = await api("/api/state");
    render();
  });
  document.getElementById("month-next").addEventListener("click", async () => {
    if (!selectedMonth) return;
    const next = shiftMonthStr(selectedMonth, 1);
    selectedMonth = next === currentMonthStr() ? null : next;
    state = await api("/api/state");
    render();
  });
  document.getElementById("month-today").addEventListener("click", async () => {
    selectedMonth = null;
    state = await api("/api/state");
    render();
  });

  function fmt(n) {
    return Number(n).toLocaleString("ko-KR");
  }

  // 대출/고정지출/보험/주식/병원비 요약 박스들이 전부 "조건에 맞는 것만
  // 골라서 특정 필드 합산" 패턴이라 공용 헬퍼로 뺌(예전엔 탭마다 따로
  // filter+reduce를 베껴 썼음).
  function sumBy(list, pred, field) {
    return list.reduce((sum, x) => (pred(x) ? sum + (x[field] || 0) : sum), 0);
  }

  function shortDate(iso) {
    return (iso || "").replaceAll("-", "").slice(2);
  }

  function shortDateRange(range) {
    // "2026-11-19 ~ 2026-12-18"처럼 날짜 두 개가 " ~ "로 이어진 문자열은
    // shortDate를 통째로 적용하면 앞쪽 "20"만 잘려서 뒤쪽은 안 줄어든다.
    // " ~ "로 나눠서 각각 따로 줄인 다음 다시 합친다.
    return (range || "").split(" ~ ").map(shortDate).join(" ~ ");
  }

  function shortCardName(name) {
    return (name || "").replace(/신한카드\s*/g, "").replace(/\s*\([^)]*\)/g, "").trim();
  }

  const CARD_NICKNAMES = [
    [/더모아|the more/i, "더모아"],
    [/discount plan|디스카운트/i, "디카플"],
    [/lady classic|레이디\s*클래식/i, "더레클"],
    [/네이버/i, "네이버"],
  ];

  function cardNickname(card) {
    if (card.short_name) return card.short_name;
    for (const [pattern, nick] of CARD_NICKNAMES) {
      if (pattern.test(card.name || "")) return nick;
    }
    return shortCardName(card.name);
  }

  // 지출 항목 이름 옆에 실제 브랜드 로고를 붙인다(카테고리 상관없이 이름이
  // 걸리면 다 붙임) - 서버(앱이 돌아가는 PC)가 simple-icons CDN/파비콘에서
  // 받아서 static/img/sub_logos/에 캐시해둔 svg 파일을 <img>로 먼저
  // 시도하고, 아직 못 받았거나(막 추가해서 서버 재시작 전) 실패했으면
  // 색깔 글자 배지로 자동 대체한다.
  const SUBSCRIPTION_LOGOS = [
    [/넷플릭스|netflix/i, "netflix", "N", "#E50914"],
    [/디즈니|disney/i, "disneyplus", "D", "#113CCF"],
    [/네이버/i, "naver", "N", "#03C75A"],
    [/쿠팡|coupang/i, "coupang", "C", "#0070F3"],
    [/토스|toss/i, "toss", "T", "#3182F6"],
    [/왓챠|watcha/i, "watcha", "W", "#FF0558"],
    [/웨이브|wavve/i, "wavve", "W", "#1C1C84"],
    [/티빙|tving/i, "tving", "T", "#E6263D"],
    [/유튜브|youtube/i, "youtube", "Y", "#FF0000"],
    [/애플|apple/i, "apple", "A", "#555555"],
    [/스포티파이|spotify/i, "spotify", "S", "#1ED760"],
    [/코웨이|coway/i, "coway", "C", "#0073C6"],
    [/클로드|claude/i, "claude", "C", "#D97757"],
    [/LGU\+|LG\s*유플러스|유플러스/i, "uplus", "L", "#E6007E"],
    [/롯데렌탈|롯데렌터카/i, "lotterental", "L", "#ED1C24"],
    [/골프존|golfzon/i, "golfzon", "G", "#1B8A3D"],
    // "카카오 골프"는 계열사 카카오VX 서비스라 일반 카카오 로고와 다름 -
    // 파일명도 "kakaogolf"로 따로 둬서(백엔드와 동일) 서로 안 겹치게 함.
    // generic 카카오 패턴보다 먼저 와야 함(find가 첫 매칭에서 멈춤).
    [/카카오\s*골프|카카오\s*vx/i, "kakaogolf", "K", "#1B8A3D"],
    [/카카오|kakao/i, "kakao", "K", "#FFCD00", "#3C1E1E"],
  ];
  // 로고 파일이 서버에서 새로 받아져도(흑백 -> 색 등) 브라우저가 예전
  // 이미지를 계속 캐시해서 안 바뀐 것처럼 보이는 문제가 있어서, js/css랑
  // 같은 버전 문자열(파일 바뀔 때마다 값이 바뀜)을 쿼리로 붙여 강제로
  // 새로 받게 한다.
  const LOGO_VERSION = (document.body && document.body.dataset.assetVersion) || "";
  function subscriptionBadge(name) {
    const found = SUBSCRIPTION_LOGOS.find(([pattern]) => pattern.test(name || ""));
    if (!found) return "";
    const [, slug, letter, color, textColor] = found;
    const fallback = `<span style="display:none;align-items:center;justify-content:center;width:16px;height:16px;border-radius:4px;background:${color};color:${textColor || "#fff"};font-size:10px;font-weight:800;">${letter}</span>`;
    const imgStyle = "width:16px;height:16px;object-fit:contain;background:#fff;border-radius:4px;padding:1px;";
    const v = LOGO_VERSION ? `?v=${LOGO_VERSION}` : "";
    // 1순위 simple-icons(svg) 실패하면 2순위 서비스 파비콘(png), 그것도
    // 실패하면 색깔 글자 배지로 - 두 단계 다 서버가 아직 못 받아왔거나
    // (앱 막 켠 직후) 인터넷이 안 되는 경우에 대비.
    return `<span style="display:inline-flex;width:16px;height:16px;flex-shrink:0;">` +
      `<img src="/static/img/sub_logos/${slug}.svg${v}" data-stage="svg" style="${imgStyle}" ` +
      `onerror="if(this.dataset.stage==='svg'){this.dataset.stage='png';this.src='/static/img/sub_logos/${slug}.png${v}';}` +
      `else{this.style.display='none';this.nextElementSibling.style.display='inline-flex';}">${fallback}</span>`;
  }

  function shortBenefitName(name) {
    return (name || "").replace(/\s*\([^)]*\)/g, "").trim();
  }

  function splitBenefitName(name) {
    const idx = (name || "").indexOf(" - ");
    if (idx < 0) return [name, ""];
    return [name.slice(0, idx).trim(), name.slice(idx + 3).trim()];
  }

  function statusClass(percent, overLimit, limitValue) {
    if (overLimit) return "bad";
    // limitValue가 0인데 무제한도 아니면(전월실적 미달로 이번 달 한도가 0원이 된
    // 경우) 아직 안 썼어도(percent 0) 초록으로 보이면 안 되니 빨강으로 표시.
    if (limitValue != null && limitValue <= 0) return "bad";
    if (percent >= 80) return "warn";
    return "good";
  }

  function escapeHtml(str) {
    const div = document.createElement("div");
    div.textContent = str ?? "";
    return div.innerHTML;
  }

  function highlightDouble(escapedText) {
    return escapedText.replace(/\(2배\)/g, '<span class="badge-double">2배 특별적립</span>');
  }

  // 가맹점명 뒤에 자동매칭용으로 "(배달의민족)"/"(Claude 구독)"처럼 붙는 건
  // 실제 서비스명이다(models.py의 annotate_merchant) - 원래 법인명/PG사명이
  // 길고 안 읽혀서 알림 큐에는 이 요약명만 보여준다.
  const MERCHANT_ALIAS_BRANDS = ["배달의민족", "토스", "Claude 구독", "알리익스프레스"];
  function displayMerchant(m) {
    if (!m) return m;
    const match = m.match(/\(([^()]+)\)\s*$/);
    if (match && MERCHANT_ALIAS_BRANDS.includes(match[1])) return match[1];
    return m;
  }

  function renderLastUpdatedAt() {
    const el = document.getElementById("last-updated-at");
    if (!el) return;
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");
    const ss = String(now.getSeconds()).padStart(2, "0");
    // "화면 갱신"은 브라우저가 서버 데이터를 다시 받아온 시각이고,
    // "서버 코드"는 지금 돌고 있는 서버 프로세스가 그 코드로 언제
    // 떴는지(=자동 업데이트로 재시작된 마지막 시각)다. 수정해서 올린 게
    // 실제로 반영됐는지 캡처 없이 바로 확인할 수 있게 같이 보여준다.
    const serverAt = state.server_started_at ? ` · 서버 코드 ${state.server_started_at}` : "";
    el.textContent = `화면 갱신 ${hh}:${mm}:${ss}${serverAt}`;
  }

  function render() {
    const scrollX = window.scrollX;
    const scrollY = window.scrollY;
    renderLastUpdatedAt();
    renderMonthBar();
    renderInbox();
    renderNoBenefit();
    renderTrash();
    renderCards();
    renderMonthlySummary();
    renderLoans();
    renderRecurring();
    renderInsurance();
    renderMedical();
    renderDuplicates();
    renderStocks();
    requestAnimationFrame(() => window.scrollTo(scrollX, scrollY));
  }

  // ---- 탭(카드/대출/고정지출/보험/주식) ----
  const VIEW_NAMES = ["card", "loan", "recurring", "insurance", "stock"];
  let activeView = "card";
  function applyActiveView() {
    document.querySelectorAll(".view-tab").forEach((b) => b.classList.toggle("active", b.dataset.view === activeView));
    VIEW_NAMES.forEach((v) => {
      document.getElementById(`${v}-view`).style.display = activeView === v ? "" : "none";
      document.querySelectorAll(`.view-only-${v}`).forEach((el) => el.style.display = activeView === v ? "" : "none");
    });
  }
  document.querySelectorAll(".view-tab").forEach((btn) =>
    btn.addEventListener("click", () => {
      activeView = btn.dataset.view;
      applyActiveView();
    })
  );

  // 주식탭은 서버가 5분마다 백그라운드로 시세를 갱신해도, 브라우저 화면은
  // "지금 확인"을 누르거나 새로고침해야만 그 값을 보여줬다(수동 갱신만
  // 되고 화면 자동 갱신은 없었음) - 주식탭을 보고 있는 동안만 30초마다
  // 서버 상태를 다시 읽어와서 화면도 같이 갱신한다(이 호출 자체는 DB만
  // 읽는 거라 네이버에 새로 요청을 보내진 않음, 서버 백그라운드 스레드가
  // 이미 갱신해둔 값을 화면에 반영만 함).
  setInterval(async () => {
    if (activeView !== "stock") return;
    state = await api("/api/state");
    render();
  }, 30000);

  // ---- 최상단 적립/캐시백/혜택률 합계 ----
  function renderMonthlySummary() {
    const section = document.getElementById("monthly-summary");
    // 카드탭 전체와 마찬가지로 이 요약 3박스도 상단 월 선택 바를 그대로
    // 따라간다(값은 state.cards에서, 라벨도 selectedMonth 기준으로 같이
    // 바뀜) - 과거 달을 보고 있는데 라벨만 "11월"로 고정돼 있으면 안 되므로.
    let earn = 0;
    let cashback = 0;
    let totalSpend = 0;
    state.cards.forEach((card) => {
      totalSpend += card.this_month_spend || 0;
      card.benefits.forEach((b) => {
        if (b.calc_mode === "change_under_1000") earn += b.used || 0;
        else if (b.calc_mode === "percent_discount") cashback += b.used || 0;
      });
    });
    const rate = totalSpend > 0 ? ((earn + cashback) / totalSpend * 100) : 0;
    section.style.display = state.cards.length ? "flex" : "none";
    const activeMonth = selectedMonth || currentMonthStr();
    const monthLabel = `${Number(activeMonth.split("-")[1])}월`;
    document.getElementById("summary-earn-label").textContent = `${monthLabel} 적립`;
    document.getElementById("summary-cashback-label").textContent = `${monthLabel} 할인·캐시백`;
    document.getElementById("summary-earn-value").textContent = fmt(earn);
    document.getElementById("summary-cashback-value").textContent = fmt(cashback);
    document.getElementById("summary-rate-value").textContent = `${rate.toFixed(1)}%`;

    const jumpRow = document.getElementById("summary-jump-row");
    jumpRow.innerHTML = state.cards.map((card, idx) => `
      <button class="jump-btn" data-card-id="${card.id}" style="border-color:${CARD_COLORS[idx % CARD_COLORS.length]};color:${CARD_COLORS[idx % CARD_COLORS.length]};">
        ${escapeHtml(cardNickname(card))}
      </button>
    `).join("");
    jumpRow.querySelectorAll(".jump-btn").forEach((btn) =>
      btn.addEventListener("click", () => {
        document.getElementById(`card-${btn.dataset.cardId}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
      })
    );
  }

  function memoToggleTemplate(key, memo) {
    if (!memo) return "";
    const open = openMemoPanels.has(key);
    return `
      <button class="memo-toggle" data-memo-key="${key}">${open ? "설명 접기 ▲" : "설명 보기 ▾"}</button>
      <div class="memo-text ${open ? "open" : ""}" data-memo-for="${key}">${escapeHtml(memo)}</div>
    `;
  }

  // 고정지출/보험 공용: 이번 달 것만 아니라 과거 달(엑셀로 몇 달치 한 번에
  // 올린 것 포함) 매칭 내역까지 "내역" 버튼으로 펼쳐서 보여준다.
  function matchHistoryTemplate(logKey, history, { showToggle = true } = {}) {
    const logsOpen = openLogPanels.has(logKey);
    const logsHtml = history.length
      ? history.map((h) => `
          <div class="log-item" ${h.raw_text ? `title="${escapeHtml(h.raw_text)}"` : ""}>
            <span>${shortDate(h.occurred_at)} · ${h.merchant ? escapeHtml(h.merchant) + " " : ""}${fmt(h.amount)}원${h.card_label ? " · " + escapeHtml(h.card_label) : ""}</span>
            <span class="log-item-right">
              ${h.is_perf_excluded ? '<span class="perf-excluded-tag">실적 제외</span>' : ""}
              <button class="unlink-match" data-inbox-id="${h.id}">해제</button>
            </span>
          </div>
        `).join("")
      : `<div class="log-item"><span>매칭된 결제 내역 없음</span></div>`;
    const toggleHtml = showToggle ? `
      <div class="benefit-sub">
        <div class="benefit-buttons">
          <button class="btn small toggle-match-log" data-log-key="${logKey}">내역${history.length ? ` (${history.length})` : ""}</button>
        </div>
      </div>
    ` : "";
    return `
      ${toggleHtml}
      <div class="log-list ${logsOpen ? "open" : ""}" data-log-for="${logKey}">${logsHtml}</div>
    `;
  }

  function matchHistoryToggleBtn(logKey, history) {
    return `<button class="match-history-toggle toggle-match-log" data-log-key="${logKey}">내역${history.length ? ` (${history.length})` : ""}</button>`;
  }

  function wireMatchHistory(el, logKey) {
    const toggleBtn = el.querySelector(`.toggle-match-log[data-log-key="${logKey}"]`);
    if (toggleBtn) {
      toggleBtn.addEventListener("click", () => {
        if (openLogPanels.has(logKey)) openLogPanels.delete(logKey);
        else openLogPanels.add(logKey);
        render();
      });
    }
    el.querySelectorAll(".unlink-match").forEach((btn) =>
      btn.addEventListener("click", async () => {
        if (!confirm("이 매칭을 해제할까요?")) return;
        state = await api(`/api/match/${btn.dataset.inboxId}/unlink`, { method: "POST" });
        render();
      })
    );
  }

  // ---- 받은 알림 ----
  // ---- 여러 건 한 번에 선택/삭제(제외) 공용 - 몇 년치 카드내역을 한 번에
  // 업로드했을 때 필요없는 알림을 리스트별로 한 번에 치울 수 있게 한다 ----
  const bulkSelections = { inbox: new Set(), noBenefit: new Set(), trash: new Set(), medical: new Set() };

  // actions: [{label, onAction: async (selectedIds) => bool}, ...] - 보통 1개지만
  // "받은 알림"처럼 "선택 삭제"/"선택 혜택없음 처리"를 둘 다 둬야 하는 경우도 있다.
  function bulkBarHtml(key, actions, itemIds) {
    if (!itemIds.length) return "";
    const selected = bulkSelections[key];
    for (const id of [...selected]) if (!itemIds.includes(id)) selected.delete(id);
    const allSelected = itemIds.every((id) => selected.has(id));
    const buttonsHtml = actions.map((a, i) =>
      `<button class="btn secondary small bulk-action-btn" data-action-index="${i}" ${selected.size ? "" : "disabled"}>${a.label}</button>`
    ).join("");
    return `
      <div class="bulk-bar">
        <label><input type="checkbox" class="bulk-select-all" ${allSelected ? "checked" : ""}> 전체선택</label>
        <span class="bulk-count">${selected.size}개 선택</span>
        ${buttonsHtml}
      </div>
    `;
  }

  function wireBulkBar(container, key, itemIds, actions) {
    const selected = bulkSelections[key];
    const allCb = container.querySelector(".bulk-select-all");
    if (allCb) {
      allCb.addEventListener("change", () => {
        if (allCb.checked) itemIds.forEach((id) => selected.add(id));
        else itemIds.forEach((id) => selected.delete(id));
        render();
      });
    }
    container.querySelectorAll(".bulk-item-check").forEach((cb) => {
      const id = Number(cb.dataset.id);
      cb.addEventListener("change", () => {
        if (cb.checked) selected.add(id);
        else selected.delete(id);
        render();
      });
    });
    container.querySelectorAll(".bulk-action-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!selected.size) return;
        const action = actions[Number(btn.dataset.actionIndex)];
        const proceeded = await action.onAction([...selected]);
        if (proceeded) {
          selected.clear();
          render();
        }
      });
    });
  }

  function renderInbox() {
    const items = state.inbox;
    const ids = items.map((it) => it.id);
    inboxToggleBtn.style.display = items.length ? "" : "none";
    inboxCount.textContent = items.length ? `${items.length}` : "";
    inboxList.style.display = inboxOpen ? "flex" : "none";
    inboxToggleBtn.classList.toggle("active", inboxOpen);
    updateAlertsButton();
    const inboxActions = [
      {
        label: "혜택X",
        onAction: async (selectedIds) => {
          if (!confirm(`${selectedIds.length}건을 "혜택없음 처리 내역"으로 옮길까요?`)) return false;
          state = await api("/api/inbox/bulk-no-benefit", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ids: selectedIds }),
          });
          return true;
        },
      },
      {
        label: "삭제",
        onAction: async (selectedIds) => {
          if (!confirm(`${selectedIds.length}건을 휴지통으로 보낼까요? 휴지통에서 다시 복원할 수 있습니다.`)) return false;
          state = await api("/api/inbox/bulk-delete", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ids: selectedIds }),
          });
          return true;
        },
      },
    ];
    inboxList.innerHTML = bulkBarHtml("inbox", inboxActions, ids) + items.map((it) => `
      <div class="inbox-item" data-id="${it.id}">
        <input type="checkbox" class="bulk-item-check" data-id="${it.id}" ${bulkSelections.inbox.has(it.id) ? "checked" : ""}>
        <div class="inbox-item-info">
          <div class="inbox-item-amount">${it.amount != null ? fmt(it.amount) + "원" : "(금액 미확인)"}</div>
          <div class="inbox-item-sub">${shortDate(it.occurred_at)}${it.matched_card_name ? " · " + escapeHtml(shortCardName(it.matched_card_name)) : ""}${it.merchant ? " · " + escapeHtml(displayMerchant(it.merchant)) : ""}</div>
          ${it.matched_benefit_name ? `<div class="inbox-item-sub">🎯 ${escapeHtml(shortBenefitName(it.matched_benefit_name))}</div>` : ""}
        </div>
        ${/취소|실패|거절/.test(it.raw_text || "") ? `<button class="btn secondary small cancel-notice" data-id="${it.id}">취소 처리</button>` : ""}
        <button class="btn small assign-inbox" data-id="${it.id}">혜택 선택</button>
      </div>
    `).join("");

    inboxList.querySelectorAll(".assign-inbox").forEach((btn) =>
      btn.addEventListener("click", () => {
        const item = state.inbox.find((x) => x.id == btn.dataset.id);
        openAssignModal(item);
      })
    );
    inboxList.querySelectorAll(".cancel-notice").forEach((btn) =>
      btn.addEventListener("click", async () => {
        if (!confirm("취소 문자로 처리할까요? 같은 카드·금액의 원래 결제(이미 혜택이 적립된 것 포함)를 찾아서 같이 취소 처리합니다.")) return;
        state = await api(`/api/inbox/${btn.dataset.id}/resolve-cancellation`, { method: "POST" });
        alert(state.cancellation_matched ? "원래 결제를 찾아서 같이 취소 처리했습니다." : "이 알림은 취소 처리했지만, 원래 결제는 못 찾았습니다(직접 확인 필요).");
        render();
      })
    );
    wireBulkBar(inboxList, "inbox", ids, inboxActions);
  }
  document.getElementById("inbox-toggle").addEventListener("click", () => toggleAlertTab("inbox"));

  // ---- 혜택 없음 처리 내역 ----
  function renderNoBenefit() {
    const items = state.no_benefit || [];
    const ids = items.map((it) => it.id);
    noBenefitToggleBtn.style.display = items.length ? "" : "none";
    noBenefitCount.textContent = items.length ? `${items.length}` : "";
    noBenefitList.style.display = noBenefitOpen ? "flex" : "none";
    noBenefitToggleBtn.classList.toggle("active", noBenefitOpen);
    updateAlertsButton();
    const noBenefitActions = [
      {
        label: "삭제",
        onAction: async (selectedIds) => {
          if (!confirm(`${selectedIds.length}건을 휴지통으로 보낼까요? 휴지통에서 다시 복원할 수 있습니다.`)) return false;
          state = await api("/api/inbox/bulk-delete", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ids: selectedIds }),
          });
          return true;
        },
      },
    ];
    noBenefitList.innerHTML = bulkBarHtml("noBenefit", noBenefitActions, ids) + items.map((it) => `
      <div class="inbox-item" data-id="${it.id}">
        <input type="checkbox" class="bulk-item-check" data-id="${it.id}" ${bulkSelections.noBenefit.has(it.id) ? "checked" : ""}>
        <div class="inbox-item-info">
          <div class="inbox-item-amount">${it.amount != null ? fmt(it.amount) + "원" : "(금액 미확인)"}</div>
          <div class="inbox-item-sub">${shortDate(it.occurred_at)}${it.card_name ? " · " + escapeHtml(shortCardName(it.card_name)) : ""}${it.merchant ? " · " + escapeHtml(displayMerchant(it.merchant)) : ""}</div>
        </div>
        <div class="benefit-buttons">
          <button class="btn secondary small reopen-no-benefit" data-id="${it.id}">재확인</button>
          <button class="btn secondary small delete-no-benefit" data-id="${it.id}">삭제</button>
        </div>
      </div>
    `).join("");

    noBenefitList.querySelectorAll(".reopen-no-benefit").forEach((btn) =>
      btn.addEventListener("click", async () => {
        state = await api(`/api/inbox/${btn.dataset.id}/reopen`, { method: "POST" });
        render();
      })
    );
    noBenefitList.querySelectorAll(".delete-no-benefit").forEach((btn) =>
      btn.addEventListener("click", async () => {
        if (!confirm("휴지통으로 보낼까요? 휴지통에서 다시 복원할 수 있습니다.")) return;
        state = await api(`/api/inbox/${btn.dataset.id}`, { method: "DELETE" });
        render();
      })
    );
    wireBulkBar(noBenefitList, "noBenefit", ids, noBenefitActions);
  }
  document.getElementById("no-benefit-toggle").addEventListener("click", () => toggleAlertTab("noBenefit"));

  // ---- 휴지통 ----
  function renderTrash() {
    const items = state.trash || [];
    const ids = items.map((it) => it.id);
    trashToggleBtn.style.display = items.length ? "" : "none";
    trashCount.textContent = items.length ? `${items.length}` : "";
    trashList.style.display = trashOpen ? "flex" : "none";
    trashToggleBtn.classList.toggle("active", trashOpen);
    updateAlertsButton();
    const trashActions = [
      {
        label: "복원",
        onAction: async (selectedIds) => {
          state = await api("/api/inbox/bulk-restore", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ids: selectedIds }),
          });
          return true;
        },
      },
    ];
    trashList.innerHTML = bulkBarHtml("trash", trashActions, ids) + items.map((it) => `
      <div class="inbox-item" data-id="${it.id}">
        <input type="checkbox" class="bulk-item-check" data-id="${it.id}" ${bulkSelections.trash.has(it.id) ? "checked" : ""}>
        <div class="inbox-item-info">
          <div class="inbox-item-amount">${it.amount != null ? fmt(it.amount) + "원" : "(금액 미확인)"}</div>
          <div class="inbox-item-sub">${shortDate(it.occurred_at)}${it.card_name ? " · " + escapeHtml(shortCardName(it.card_name)) : ""}${it.merchant ? " · " + escapeHtml(displayMerchant(it.merchant)) : ""}</div>
        </div>
        <div class="benefit-buttons">
          <button class="btn secondary small restore-trash" data-id="${it.id}">복원</button>
        </div>
      </div>
    `).join("");

    trashList.querySelectorAll(".restore-trash").forEach((btn) =>
      btn.addEventListener("click", async () => {
        state = await api(`/api/inbox/${btn.dataset.id}/restore`, { method: "POST" });
        render();
      })
    );
    wireBulkBar(trashList, "trash", ids, trashActions);
  }
  document.getElementById("trash-toggle").addEventListener("click", () => toggleAlertTab("trash"));

  // ---- 카드 목록 ----
  function renderCards() {
    cardList.querySelectorAll(".card").forEach((el) => el.remove());
    emptyHint.style.display = state.cards.length ? "none" : "block";

    state.cards.forEach((card, idx) => {
      const el = document.createElement("div");
      el.className = card.closed ? "card card-closed" : "card";
      el.id = `card-${card.id}`;
      el.innerHTML = cardTemplate(card, idx === 0, idx === state.cards.length - 1);
      applyCardColorTint(el, colorForIndex(idx));
      cardList.appendChild(el);
      wireCard(el, card, state.cards, idx);
    });
  }

  function cardTemplate(card, isFirst, isLast) {
    const mainBenefits = card.benefits.filter((b) => b.limit_type !== "count");
    const compactBenefits = card.benefits.filter((b) => b.limit_type === "count");

    const benefitsHtml = mainBenefits.map((b) => benefitTemplate(card, b)).join("") ||
      (compactBenefits.length ? "" : `<p class="hint">등록된 혜택이 없습니다.</p>`);

    const compactOpen = openCompactPanels.has(card.id);
    const compactSectionHtml = compactBenefits.length ? `
      <div class="benefit-compact-section">
        <button class="benefit-compact-toggle" data-card-id="${card.id}">
          🎫 월/연 횟수 혜택 (${compactBenefits.length}개) ${compactOpen ? "▲" : "▾"}
        </button>
        <div class="benefit-compact-list ${compactOpen ? "open" : ""}">
          ${compactBenefits.map((b) => compactBenefitTemplate(card, b)).join("")}
        </div>
      </div>
    ` : "";

    const activeMonth = selectedMonth || currentMonthStr();
    const cardNoBenefitItems = (state.no_benefit || []).filter(
      (it) => it.card_id === card.id && (it.occurred_at || "").slice(0, 7) === activeMonth
    );
    const cardNoBenefitSum = cardNoBenefitItems.reduce((s, it) => s + (it.amount || 0), 0);
    const cardNoBenefitOpen = openCardNoBenefitPanels.has(card.id);
    const cardNoBenefitHtml = cardNoBenefitItems.length ? `
      <div class="benefit-compact-section">
        <div class="card-no-benefit-head">
          <button class="card-no-benefit-toggle" data-card-id="${card.id}">
            🚫 혜택없음 ${cardNoBenefitItems.length}건 ${cardNoBenefitOpen ? "▲" : "▾"}
          </button>
          <span class="card-no-benefit-sum">${fmt(cardNoBenefitSum)}원</span>
        </div>
        <div class="log-list ${cardNoBenefitOpen ? "open" : ""}">
          ${cardNoBenefitItems.map((it) => `
            <div class="log-item">
              <span>${shortDate(it.occurred_at)}${it.merchant ? " · " + escapeHtml(displayMerchant(it.merchant)) : ""} · ${it.amount != null ? fmt(it.amount) + "원" : "(금액 미확인)"}</span>
              <button class="reopen-no-benefit-card" data-id="${it.id}">재확인</button>
            </div>
          `).join("")}
        </div>
      </div>
    ` : "";

    return `
      <div class="card-head">
        <div class="card-title-row">
          <div class="reorder-buttons">
            <button class="move-card-up" data-id="${card.id}" ${isFirst ? "disabled" : ""} title="위로">▲</button>
            <button class="move-card-down" data-id="${card.id}" ${isLast ? "disabled" : ""} title="아래로">▼</button>
          </div>
          <span class="card-title-scroll"><span class="card-title">${escapeHtml(shortCardName(card.name))}</span></span>
          ${card.closed ? `<span class="loan-type-badge card-closed-badge">해지</span>` : ""}
          ${card.last4 ? `<span class="loan-type-badge">${escapeHtml(card.last4)}</span>` : ""}
          ${!card.closed && card.perf_threshold ? `<span class="perf-badge ${card.perf_met ? "met" : "unmet"}">실적<br>${card.perf_met ? "충족" : "부족"}</span>` : ""}
        </div>
        <div class="card-actions">
          <button class="icon-btn edit-card" data-id="${card.id}" title="카드 수정">✏️</button>
          <button class="icon-btn delete-card" data-id="${card.id}" title="카드 삭제">🗑️</button>
        </div>
      </div>
      ${perfRowTemplate(card)}
      ${memoToggleTemplate(`card-${card.id}`, card.memo)}
      <div class="benefit-list">${benefitsHtml}</div>
      ${compactSectionHtml}
      ${cardNoBenefitHtml}
      <div class="add-benefit-row">
        <button class="btn secondary small add-benefit" data-card-id="${card.id}">+ 혜택 추가</button>
      </div>
    `;
  }

  function perfRowTemplate(card) {
    if (!card.perf_threshold) return "";
    const autoTag = card.perf_auto ? " (자동)" : "";
    return `
      <div class="perf-row">
        <span class="perf-current">당월 ${fmt(card.this_month_spend)}원 (다음달 반영)</span>
      </div>
      <div class="perf-row perf-row-sub">
        <span>전월 ${fmt(card.perf_spend)}원 / ${fmt(card.perf_threshold)}원${autoTag}</span>
        <button class="perf-edit" data-id="${card.id}" data-spend="${card.perf_spend}">수정</button>
        <a class="btn secondary small" href="/api/export/card-diag/${card.id}.txt" download>실적 진단 파일</a>
      </div>
    `;
  }

  function logsListHtml(b, unit) {
    return b.logs.length
      ? b.logs.map((l) => {
          const timePart = l.notif_occurred_at ? l.notif_occurred_at.split(" ")[1]?.slice(0, 5) : "";
          const dateLabel = timePart ? `${shortDate(l.used_at)} ${timePart}` : shortDate(l.used_at);
          const merchantLabel = l.merchant ? `<strong>${escapeHtml(displayMerchant(l.merchant))}</strong> · ` : "";
          // memo가 이미 "결제 X원 → 잔돈/할인 Y원" 형태로 금액을 포함하면
          // 앞에 금액을 또 안 보여준다 (같은 금액이 두 번 찍히는 것 방지)
          const hasBreakdown = l.memo && l.memo.includes("→");
          const valuePart = hasBreakdown
            ? highlightDouble(escapeHtml(l.memo))
            : `${fmt(l.used_value)}${unit}${l.memo ? " · " + highlightDouble(escapeHtml(l.memo)) : ""}`;
          return `
          <div class="log-item">
            <span>${dateLabel} · ${merchantLabel}${valuePart}</span>
            <span class="log-item-right">
              ${l.is_perf_excluded ? '<span class="perf-excluded-tag">실적 제외</span>' : ""}
              <button class="delete-log" data-id="${l.id}">배정 취소</button>
            </span>
          </div>`;
        }).join("")
      : `<div class="log-item"><span>이번 기간 사용 기록 없음</span></div>`;
  }

  function compactBenefitTemplate(card, b) {
    const unit = "회";
    const logsOpen = openLogPanels.has(b.id);
    const cls = statusClass(b.percent, b.over_limit, b.limit_value);
    const remainingText = b.unlimited
      ? `누적 ${fmt(b.used)}${unit}`
      : (b.over_limit ? `초과 ${fmt(Math.abs(b.remaining))}${unit}` : `잔여 ${fmt(b.remaining)}${unit}`);
    return `
      <div class="benefit-compact" data-benefit-id="${b.id}">
        <div class="benefit-compact-top">
          <span class="benefit-compact-name">${escapeHtml(shortBenefitName(b.name))}</span>
          <span class="benefit-remaining ${b.unlimited ? "" : "remaining-" + cls}">${remainingText}</span>
        </div>
        <div class="benefit-sub">
          <div class="benefit-buttons">
            <button class="icon-btn use-benefit" data-id="${b.id}" data-card-id="${card.id}" data-type="${b.limit_type}" title="사용 기록">➕</button>
            <button class="btn small toggle-log" data-id="${b.id}">내역</button>
            <button class="icon-btn edit-benefit" data-id="${b.id}" data-card-id="${card.id}">✏️</button>
            <button class="icon-btn delete-benefit" data-id="${b.id}">🗑️</button>
          </div>
        </div>
        <div class="log-list ${logsOpen ? "open" : ""}" data-log-for="${b.id}">${logsListHtml(b, unit)}</div>
      </div>
    `;
  }

  function benefitTemplate(card, b) {
    const unit = b.limit_type === "count" ? "회" : "원";
    const logsOpen = openLogPanels.has(b.id);
    const logsHtml = logsListHtml(b, unit);

    const rightSideHtml = b.unlimited
      ? `<div class="benefit-remaining remaining-good">당월 ${fmt(b.used)}${unit} 적립</div>`
      : (() => {
          const cls = statusClass(b.percent, b.over_limit, b.limit_value);
          const remainingText = b.over_limit
            ? `초과 ${fmt(Math.abs(b.remaining))}${unit}`
            : `잔여 ${fmt(b.remaining)}${unit}`;
          return `<div class="benefit-remaining-wrap">
            <span class="benefit-used">결제금액 ${fmt(b.payment_sum)}${unit}</span>
            <span class="benefit-sep">/</span>
            <span class="benefit-remaining remaining-${cls}">${remainingText}</span>
          </div>`;
        })();

    const progressHtml = b.unlimited
      ? ""
      : (() => {
          const cls = statusClass(b.percent, b.over_limit, b.limit_value);
          return `<div class="progress-track"><div class="progress-fill ${cls}" style="width:${b.percent}%"></div></div>`;
        })();

    const subText = b.unlimited
      ? ``
      : `한도 ${fmt(b.limit_value)}${unit}`;

    const categoryUsageHtml = (b.category_usage && b.category_usage.length)
      ? `<div class="category-usage">${b.category_usage.map((c) => {
          let text;
          if (c.monthly_point_cap) text = `${escapeHtml(c.label)} ₩${fmt(c.month_earned)}/${fmt(c.monthly_point_cap)}`;
          else if (c.monthly_limit) text = `${escapeHtml(c.label)} 월${fmt(c.count)}/${fmt(c.monthly_limit)}`;
          else if (c.daily_limit) text = `${escapeHtml(c.label)} 일${fmt(c.today_count)}/${fmt(c.daily_limit)}`;
          else text = `${escapeHtml(c.label)} ${fmt(c.count)}`;
          return `<span class="category-usage-item">${text}</span>`;
        }).join("")}</div>`
      : "";

    const [benefitTitle, benefitSubtitle] = splitBenefitName(shortBenefitName(b.name));

    return `
      <div class="benefit" data-benefit-id="${b.id}">
        <div class="benefit-top">
          <div class="benefit-name">${escapeHtml(benefitTitle)}</div>
          ${rightSideHtml}
        </div>
        ${benefitSubtitle ? `<div class="benefit-subtitle">${escapeHtml(benefitSubtitle)}</div>` : ""}
        ${memoToggleTemplate(`benefit-${b.id}`, b.memo)}
        ${progressHtml}
        ${categoryUsageHtml}
        <div class="benefit-sub">
          <span>${subText}</span>
          <div class="benefit-buttons">
            <button class="icon-btn use-benefit" data-id="${b.id}" data-card-id="${card.id}" data-type="${b.limit_type}" title="사용 기록">➕</button>
            <button class="btn small toggle-log" data-id="${b.id}">내역</button>
            ${b.calc_mode === "percent_discount" ? `<button class="icon-btn recalc-benefit" data-id="${b.id}" title="전월실적/구간표가 나중에 바뀐 기록을 최신 기준으로 다시 계산">🔄</button>` : ""}
            <button class="icon-btn edit-benefit" data-id="${b.id}" data-card-id="${card.id}">✏️</button>
            <button class="icon-btn delete-benefit" data-id="${b.id}">🗑️</button>
          </div>
        </div>
        <div class="log-list ${logsOpen ? "open" : ""}" data-log-for="${b.id}">${logsHtml}</div>
      </div>
    `;
  }

  function wireCard(el, card, allCards, idx) {
    el.querySelector(".edit-card").addEventListener("click", () => openCardModal(card));
    const swapCardWith = async (otherIdx) => {
      const other = allCards[otherIdx];
      const a = card.sort_order, b = other.sort_order;
      state = await api(`/api/cards/${card.id}`, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sort_order: b }),
      });
      state = await api(`/api/cards/${other.id}`, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sort_order: a }),
      });
      render();
    };
    const moveUpBtn = el.querySelector(".move-card-up");
    if (moveUpBtn && !moveUpBtn.disabled) moveUpBtn.addEventListener("click", () => swapCardWith(idx - 1));
    const moveDownBtn = el.querySelector(".move-card-down");
    if (moveDownBtn && !moveDownBtn.disabled) moveDownBtn.addEventListener("click", () => swapCardWith(idx + 1));
    const perfEditBtn = el.querySelector(".perf-edit");
    if (perfEditBtn) {
      perfEditBtn.addEventListener("click", () => openPerfModal(card));
    }
    el.querySelector(".delete-card").addEventListener("click", async () => {
      if (!confirm(`"${card.name}" 카드를 삭제할까요? 혜택/사용기록도 모두 삭제됩니다.`)) return;
      state = await api(`/api/cards/${card.id}`, { method: "DELETE" });
      render();
    });
    el.querySelector(".add-benefit").addEventListener("click", () => openBenefitModal(card.id));
    const compactToggleBtn = el.querySelector(".benefit-compact-toggle");
    if (compactToggleBtn) {
      compactToggleBtn.addEventListener("click", () => {
        const id = Number(compactToggleBtn.dataset.cardId);
        if (openCompactPanels.has(id)) openCompactPanels.delete(id);
        else openCompactPanels.add(id);
        render();
      });
    }
    const cardNoBenefitToggleBtn = el.querySelector(".card-no-benefit-toggle");
    if (cardNoBenefitToggleBtn) {
      cardNoBenefitToggleBtn.addEventListener("click", () => {
        const id = Number(cardNoBenefitToggleBtn.dataset.cardId);
        if (openCardNoBenefitPanels.has(id)) openCardNoBenefitPanels.delete(id);
        else openCardNoBenefitPanels.add(id);
        render();
      });
    }
    el.querySelectorAll(".reopen-no-benefit-card").forEach((btn) =>
      btn.addEventListener("click", async () => {
        state = await api(`/api/inbox/${btn.dataset.id}/reopen`, { method: "POST" });
        render();
      })
    );

    el.querySelectorAll(".use-benefit").forEach((btn) =>
      btn.addEventListener("click", () => {
        const c = state.cards.find((x) => x.id == btn.dataset.cardId);
        const b = c.benefits.find((x) => x.id == btn.dataset.id);
        openUseModal(b);
      })
    );
    el.querySelectorAll(".recalc-benefit").forEach((btn) =>
      btn.addEventListener("click", async () => {
        state = await api(`/api/benefits/${btn.dataset.id}/recalculate`, { method: "POST" });
        alert(state.recalculate_changed
          ? `${state.recalculate_changed}건 금액이 최신 기준으로 바뀌었습니다.`
          : "최신 기준으로 다시 계산했지만 바뀐 건 없습니다.");
        render();
      })
    );
    el.querySelectorAll(".edit-benefit").forEach((btn) =>
      btn.addEventListener("click", () => {
        const c = state.cards.find((x) => x.id == btn.dataset.cardId);
        const b = c.benefits.find((x) => x.id == btn.dataset.id);
        openBenefitModal(c.id, b);
      })
    );
    el.querySelectorAll(".delete-benefit").forEach((btn) =>
      btn.addEventListener("click", async () => {
        if (!confirm("이 혜택을 삭제할까요?")) return;
        state = await api(`/api/benefits/${btn.dataset.id}`, { method: "DELETE" });
        render();
      })
    );
    el.querySelectorAll(".toggle-log").forEach((btn) =>
      btn.addEventListener("click", () => {
        const id = Number(btn.dataset.id);
        if (openLogPanels.has(id)) openLogPanels.delete(id);
        else openLogPanels.add(id);
        render();
      })
    );
    el.querySelectorAll(".memo-toggle").forEach((btn) =>
      btn.addEventListener("click", () => {
        const key = btn.dataset.memoKey;
        if (openMemoPanels.has(key)) openMemoPanels.delete(key);
        else openMemoPanels.add(key);
        render();
      })
    );
    el.querySelectorAll(".delete-log").forEach((btn) =>
      btn.addEventListener("click", async () => {
        if (!confirm("배정을 취소할까요?")) return;
        state = await api(`/api/logs/${btn.dataset.id}`, { method: "DELETE" });
        render();
      })
    );
  }

  // ---- 대출 목록 ----
  let loanSort = "day";
  const loanSortSelect = document.getElementById("loan-sort-select");
  loanSortSelect.addEventListener("change", () => {
    loanSort = loanSortSelect.value;
    render();
  });

  function sortedLoans() {
    const loans = state.loans.slice();
    if (loanSort === "balance") {
      loans.sort((a, b) => (b.current_balance || 0) - (a.current_balance || 0));
    } else if (loanSort === "rate") {
      loans.sort((a, b) => (b.interest_rate || 0) - (a.interest_rate || 0));
    } else if (loanSort === "manual") {
      loans.sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
    } else if (loanSort === "day") {
      loans.sort((a, b) => {
        if (!a.payment_day && !b.payment_day) return 0;
        if (!a.payment_day) return 1;
        if (!b.payment_day) return -1;
        return a.payment_day - b.payment_day;
      });
    } else {
      // 만기임박순(기본): 만기일 없는 건 맨 뒤로
      loans.sort((a, b) => {
        if (!a.end_date && !b.end_date) return 0;
        if (!a.end_date) return 1;
        if (!b.end_date) return -1;
        return a.end_date.localeCompare(b.end_date);
      });
    }
    // 정렬 기준이 뭐든 상관없이, 중도상환 완료된 대출은 맨 아래로 내린다
    // - 다 갚은 대출인데 만기임박순/상환일순 등에 섞여서 위쪽에 계속
    // 남아있으면 헷갈린다는 요청. Array.sort는 안정 정렬이라 같은
    // 그룹(완료/미완료) 안에서는 위에서 고른 정렬 순서가 그대로 유지된다.
    loans.sort((a, b) => (a.early_payoff_date ? 1 : 0) - (b.early_payoff_date ? 1 : 0));
    return loans;
  }

  function renderUnassignedAttachments() {
    const area = document.getElementById("loan-unassigned-attachments");
    const items = state.unassigned_attachments || [];
    if (!items.length) {
      area.innerHTML = "";
      return;
    }
    const options = state.loans.map((l) => `<option value="${l.id}">${escapeHtml(l.name)}</option>`).join("");
    area.innerHTML = `
      <div class="card" style="border-color:var(--accent-purple);">
        <div class="card-title" style="margin-bottom:8px;">📎 어느 대출인지 못 가린 첨부파일 (${items.length})</div>
        ${items.map((a) => `
          <div class="log-item">
            <a href="/api/loan-attachments/${a.id}/download" target="_blank">${escapeHtml(a.original_name || a.file_name)}</a>
            <span style="display:flex; gap:4px; align-items:center;">
              <select class="assign-attachment-select" data-id="${a.id}"><option value="">대출 선택</option>${options}</select>
              <button class="btn small assign-attachment-btn" data-id="${a.id}">배정</button>
              <button class="delete-loan-attachment" data-id="${a.id}">삭제</button>
            </span>
          </div>
        `).join("")}
      </div>
    `;
    area.querySelectorAll(".assign-attachment-btn").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const sel = area.querySelector(`.assign-attachment-select[data-id="${btn.dataset.id}"]`);
        if (!sel.value) { alert("대출을 선택하세요."); return; }
        state = await api(`/api/loan-attachments/${btn.dataset.id}/assign`, {
          method: "PUT", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ loan_id: Number(sel.value) }),
        });
        render();
      })
    );
    area.querySelectorAll(".delete-loan-attachment").forEach((btn) =>
      btn.addEventListener("click", async () => {
        if (!confirm("이 첨부파일을 삭제할까요?")) return;
        state = await api(`/api/loan-attachments/${btn.dataset.id}`, { method: "DELETE" });
        render();
      })
    );
  }

  function renderLoans() {
    renderUnassignedAttachments();
    const loanList = document.getElementById("loan-list");
    const emptyLoanHint = document.getElementById("empty-loan-hint");
    loanList.querySelectorAll(".card").forEach((el) => el.remove());
    emptyLoanHint.style.display = state.loans.length ? "none" : "block";

    document.getElementById("loan-total-balance-value").textContent =
      fmt(sumBy(state.loans, (l) => !l.early_payoff_date, "current_balance"));
    document.getElementById("loan-total-monthly-value").textContent =
      fmt(sumBy(state.loans, (l) => l.due_this_month && !l.early_payoff_date, "due_amount"));
    document.getElementById("loan-unpaid-total").textContent =
      fmt(sumBy(state.loans, (l) => l.due_this_month && !l.paid_this_month && !l.early_payoff_date, "due_amount"));

    const loans = sortedLoans();
    loans.forEach((loan, idx) => {
      const el = document.createElement("div");
      el.className = loan.early_payoff_date ? "card card-closed" : "card";
      el.id = `loan-${loan.id}`;
      const isManual = loanSort === "manual";
      el.innerHTML = loanTemplate(loan, isManual, idx === 0, idx === loans.length - 1);
      applyCardColorTint(el, colorForIndex(idx));
      loanList.appendChild(el);
      wireLoan(el, loan, isManual ? loans : null, idx);
    });
  }

  function shortRepayType(t) {
    return t ? t.replace(/상환$/, "") : t;
  }

  function loanTemplate(loan, showReorder, isFirst, isLast) {
    const logKey = `loan-${loan.id}`;
    const logsOpen = openLogPanels.has(logKey);
    const percent = loan.percent_paid != null ? loan.percent_paid : 0;
    const isBullet = (loan.repayment_type || "").includes("만기일시");
    const balancePercentLabel = (!isBullet && loan.principal > 0) ? `${percent}% 상환` : "";
    const balanceValue = `${fmt(loan.current_balance)}/${fmt(loan.principal)}원`;
    const rateText = loan.interest_rate ? `${loan.interest_rate}%` : "";
    const infoLine = [
      loan.repayment_type ? escapeHtml(shortRepayType(loan.repayment_type)) : "",
      loan.end_date ? `만기 ${shortDate(loan.end_date)}` : "",
      loan.withdrawal_account ? escapeHtml(loan.withdrawal_account) : "",
    ].filter(Boolean).join(" / ");
    const dueText = loan.due_this_month
      ? (loan.due_amount ? fmt(loan.due_amount) + "원" : "미입력")
      : "당월 해당 없음";
    const quarterMonths = (loan.payment_months || "").split(",").map((m) => m.trim()).filter(Boolean);
    const isMaturingSoon = loan.days_left != null && loan.days_left <= 30;

    const logsHtml = loan.payments.length
      ? loan.payments.map((p) => `
          <div class="log-item">
            <span>${shortDate(p.paid_at)} · ${p.amount >= 0 ? "상환" : "증가"} ${fmt(Math.abs(p.amount))}원 → 잔액 ${fmt(p.balance_after)}원${p.memo ? " · " + escapeHtml(p.memo) : ""}</span>
            <button class="delete-loan-payment" data-id="${p.id}">삭제</button>
          </div>
        `).join("")
      : `<div class="log-item"><span>상환 기록 없음</span></div>`;

    const amortKey = `amort-${loan.id}`;
    const amortOpen = openLogPanels.has(amortKey);
    const amortRows = loan.amortization || [];
    const amortHtml = amortRows.length
      ? amortRows.map((r) => `
          <div class="log-item">
            <span>${r.seq}회 · ${shortDate(r.date)} · 이자 ${fmt(r.interest)} · 원금 ${fmt(r.principal)} → 잔액 ${fmt(r.balance)}</span>
          </div>
        `).join("")
      : "";
    const amortDoneLabel = amortRows.length
      ? `${shortDate(amortRows[amortRows.length - 1].date)} 완납 예정(총 ${amortRows.length}회, 현재 조건 유지 가정)`
      : "";

    const attachKey = `loan-attach-${loan.id}`;
    const attachments = loan.attachments || [];
    // 파일이 1개뿐이어도 무조건 펼쳐서 보여주면 카드마다 파일명이 항상
    // 떠서 지저분하다는 지적을 받아, 개수와 무관하게 📎 버튼을 눌러야만
    // 보이게 통일한다.
    const attachOpen = openLogPanels.has(attachKey);
    const attachmentsHtml = attachments.length
      ? attachments.map((a) => `
          <div class="log-item">
            <a href="/api/loan-attachments/${a.id}/download" target="_blank">${escapeHtml(a.original_name || a.file_name)}</a>
            <button class="delete-loan-attachment" data-id="${a.id}">삭제</button>
          </div>
        `).join("")
      : `<div class="log-item"><span>첨부된 파일 없음</span></div>`;

    const reorderHtml = showReorder ? `
      <div class="reorder-buttons">
        <button class="move-loan-up" data-id="${loan.id}" ${isFirst ? "disabled" : ""} title="위로">▲</button>
        <button class="move-loan-down" data-id="${loan.id}" ${isLast ? "disabled" : ""} title="아래로">▼</button>
      </div>
    ` : "";

    return `
      <div class="card-head">
        <div class="card-head-left">
          ${loan.payment_day ? `<div class="loan-day-badge" title="매월 상환일">${loan.payment_day}</div>` : ""}
          ${reorderHtml}
          <div class="card-title-row">
            <span class="card-title-scroll"><span class="card-title" style="${isMaturingSoon ? "color:var(--critical);" : ""}">${escapeHtml(loan.name)}</span></span>
            ${loan.early_payoff_date ? `<span class="loan-type-badge card-closed-badge">중도상환완료(${shortDate(loan.early_payoff_date)})</span>` : ""}
            ${loan.loan_type ? `<span class="loan-type-badge">${escapeHtml(loan.loan_type)}</span>` : ""}
            ${quarterMonths.length ? `<span class="loan-type-badge" style="color:var(--accent-purple);background:rgba(179,71,255,0.14);">분기납(${quarterMonths.join(",")}월)</span>` : ""}
          </div>
        </div>
      </div>
      <div class="benefit-top">
        <span class="loan-rate-big">${rateText}</span>
        <span class="benefit-remaining-wrap">
          <span class="benefit-name">
            ${loan.due_this_month ? `<input type="checkbox" class="loan-paid-check" data-id="${loan.id}" ${loan.paid_this_month ? "checked" : ""}>` : ""}
            당월 상환 금액
          </span>
          <span class="benefit-remaining amount-accent">${dueText}</span>
        </span>
      </div>
      <div class="benefit-top">
        <span class="benefit-name" style="${balancePercentLabel ? "color:var(--neon-green);" : ""}">${balancePercentLabel}</span>
        <span class="benefit-remaining">${balanceValue}</span>
      </div>
      ${(!isBullet && loan.principal > 0) ? `<div class="progress-track"><div class="progress-fill" style="width:${percent}%;background:var(--neon-green);"></div></div>` : ""}
      <div class="perf-row-sub">${infoLine}</div>
      ${memoToggleTemplate(logKey, loan.memo)}
      <div class="benefit-sub">
        <div class="benefit-buttons">
          <button class="icon-btn add-loan-payment" data-id="${loan.id}" title="상환 기록">➕</button>
          <button class="btn small toggle-loan-log" data-id="${loan.id}">내역</button>
          ${amortRows.length ? `<button class="btn small toggle-loan-amort" data-id="${loan.id}">예상 상환표</button>` : ""}
        </div>
        <div class="benefit-buttons">
          <button class="icon-btn toggle-loan-attachments" data-id="${loan.id}" title="첨부파일${attachments.length ? ` (${attachments.length})` : ""}">📎</button>
          <button class="icon-btn edit-loan" data-id="${loan.id}" title="대출 수정">✏️</button>
          <button class="icon-btn delete-loan" data-id="${loan.id}" title="대출 삭제">🗑️</button>
        </div>
      </div>
      <div class="log-list ${logsOpen ? "open" : ""}" data-log-for="${logKey}">${logsHtml}</div>
      ${amortRows.length ? `
        <div class="log-list ${amortOpen ? "open" : ""}" data-log-for="${amortKey}" style="max-height:220px;overflow-y:auto;">
          <div class="log-item" style="color:var(--text-muted);">${amortDoneLabel}</div>
          ${amortHtml}
        </div>
      ` : ""}
      <div class="log-list ${attachOpen ? "open" : ""}" data-log-for="${attachKey}">
        ${attachmentsHtml}
      </div>
    `;
  }

  function wireLoan(el, loan, manualOrderList, idx) {
    el.querySelector(".edit-loan").addEventListener("click", () => openLoanModal(loan));
    el.querySelector(".delete-loan").addEventListener("click", async () => {
      if (!confirm(`"${loan.name}" 대출을 삭제할까요? 상환 기록도 모두 삭제됩니다.`)) return;
      state = await api(`/api/loans/${loan.id}`, { method: "DELETE" });
      render();
    });
    el.querySelector(".add-loan-payment").addEventListener("click", () => openLoanPaymentModal(loan));
    const paidCheck = el.querySelector(".loan-paid-check");
    if (paidCheck) {
      paidCheck.addEventListener("change", async () => {
        state = await api(`/api/loans/${loan.id}/paid-check`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ checked: paidCheck.checked }),
        });
        render();
      });
    }
    el.querySelector(".toggle-loan-log").addEventListener("click", () => {
      const key = `loan-${loan.id}`;
      if (openLogPanels.has(key)) openLogPanels.delete(key);
      else openLogPanels.add(key);
      render();
    });
    const amortBtn = el.querySelector(".toggle-loan-amort");
    if (amortBtn) {
      amortBtn.addEventListener("click", () => {
        const key = `amort-${loan.id}`;
        if (openLogPanels.has(key)) openLogPanels.delete(key);
        else openLogPanels.add(key);
        render();
      });
    }
    const toggleAttachBtn = el.querySelector(".toggle-loan-attachments");
    if (toggleAttachBtn) {
      toggleAttachBtn.addEventListener("click", () => {
        const key = `loan-attach-${loan.id}`;
        if (openLogPanels.has(key)) openLogPanels.delete(key);
        else openLogPanels.add(key);
        render();
      });
    }
    el.querySelectorAll(".delete-loan-attachment").forEach((btn) =>
      btn.addEventListener("click", async () => {
        if (!confirm("이 첨부파일을 삭제할까요?")) return;
        state = await api(`/api/loan-attachments/${btn.dataset.id}`, { method: "DELETE" });
        render();
      })
    );
    el.querySelectorAll(".memo-toggle").forEach((btn) =>
      btn.addEventListener("click", () => {
        const key = btn.dataset.memoKey;
        if (openMemoPanels.has(key)) openMemoPanels.delete(key);
        else openMemoPanels.add(key);
        render();
      })
    );
    el.querySelectorAll(".delete-loan-payment").forEach((btn) =>
      btn.addEventListener("click", async () => {
        if (!confirm("이 상환 기록을 삭제할까요?")) return;
        state = await api(`/api/loan-payments/${btn.dataset.id}`, { method: "DELETE" });
        render();
      })
    );
    if (manualOrderList) {
      const swapWith = async (otherIdx) => {
        const other = manualOrderList[otherIdx];
        const a = loan.sort_order, b = other.sort_order;
        state = await api(`/api/loans/${loan.id}`, {
          method: "PUT", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sort_order: b }),
        });
        state = await api(`/api/loans/${other.id}`, {
          method: "PUT", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sort_order: a }),
        });
        render();
      };
      const upBtn = el.querySelector(".move-loan-up");
      if (upBtn && !upBtn.disabled) upBtn.addEventListener("click", () => swapWith(idx - 1));
      const downBtn = el.querySelector(".move-loan-down");
      if (downBtn && !downBtn.disabled) downBtn.addEventListener("click", () => swapWith(idx + 1));
    }
  }

  // ---- 대출 추가/수정 모달 ----
  const loanModal = document.getElementById("loan-modal");
  let editingLoanId = null;

  const withdrawalSelect = document.getElementById("loan-withdrawal-account-select");
  const withdrawalInput = document.getElementById("loan-withdrawal-account");
  const CUSTOM_WITHDRAWAL = "__custom__";

  withdrawalSelect.addEventListener("change", () => {
    if (withdrawalSelect.value === CUSTOM_WITHDRAWAL) {
      withdrawalInput.style.display = "";
      withdrawalInput.value = "";
      withdrawalInput.focus();
    } else {
      withdrawalInput.style.display = "none";
      withdrawalInput.value = "";
    }
  });

  function buildWithdrawalOptions() {
    const seen = new Set();
    const result = [];
    for (const l of state.loans) {
      const v = (l.withdrawal_account || "").trim();
      if (!v || seen.has(v)) continue;
      seen.add(v);
      result.push(v);
    }
    // 대출 등록 순서 그대로 나오던 걸 가나다순으로 정렬 - 계좌가 많아지니
    // 순서가 뒤죽박죽이라 원하는 값을 찾기 어렵다는 지적을 반영.
    result.sort((a, b) => a.localeCompare(b, "ko"));
    return result;
  }

  function openLoanModal(loan) {
    editingLoanId = loan ? loan.id : null;
    document.getElementById("loan-modal-title").textContent = loan ? "대출 수정" : "대출 추가";
    document.getElementById("loan-name").value = loan ? loan.name : "";
    document.getElementById("loan-account").value = loan ? (loan.loan_account || "") : "";
    document.getElementById("loan-type").value = loan ? loan.loan_type : "";
    document.getElementById("loan-principal").value = loan ? loan.principal : "";
    document.getElementById("loan-balance").value = loan ? loan.current_balance : "";
    document.getElementById("loan-rate").value = loan && loan.interest_rate ? loan.interest_rate : "";
    document.getElementById("loan-repay-type").value = loan ? loan.repayment_type : "";
    document.getElementById("loan-start-date").value = loan ? loan.start_date : "";
    document.getElementById("loan-end-date").value = loan ? loan.end_date : "";
    document.getElementById("loan-payment-day").value = loan && loan.payment_day ? loan.payment_day : "";
    document.getElementById("loan-monthly-payment").value = loan && loan.monthly_payment ? loan.monthly_payment : "";
    document.getElementById("loan-payment-months").value = loan ? loan.payment_months : "";

    const withdrawalOptions = buildWithdrawalOptions();
    const currentWithdrawal = loan ? (loan.withdrawal_account || "") : "";
    withdrawalSelect.innerHTML = [
      `<option value="">선택 안 함</option>`,
      ...withdrawalOptions.map((o) => `<option value="${escapeHtml(o)}">${escapeHtml(o)}</option>`),
      `<option value="${CUSTOM_WITHDRAWAL}">직접 입력</option>`,
    ].join("");
    if (currentWithdrawal && !withdrawalOptions.includes(currentWithdrawal)) {
      withdrawalSelect.value = CUSTOM_WITHDRAWAL;
      withdrawalInput.style.display = "";
      withdrawalInput.value = currentWithdrawal;
    } else {
      withdrawalSelect.value = currentWithdrawal;
      withdrawalInput.style.display = "none";
      withdrawalInput.value = "";
    }

    document.getElementById("loan-memo").value = loan ? loan.memo : "";
    document.getElementById("loan-early-payoff-date").value = loan ? (loan.early_payoff_date || "") : "";
    loanModal.classList.add("open");
  }
  document.getElementById("btn-add-loan").addEventListener("click", () => openLoanModal(null));
  document.getElementById("loan-cancel").addEventListener("click", () => loanModal.classList.remove("open"));
  document.getElementById("loan-save").addEventListener("click", async () => {
    const payload = {
      name: document.getElementById("loan-name").value.trim(),
      loan_account: document.getElementById("loan-account").value.trim(),
      loan_type: document.getElementById("loan-type").value.trim(),
      principal: document.getElementById("loan-principal").value || 0,
      current_balance: document.getElementById("loan-balance").value,
      interest_rate: document.getElementById("loan-rate").value || 0,
      repayment_type: document.getElementById("loan-repay-type").value.trim(),
      start_date: document.getElementById("loan-start-date").value,
      end_date: document.getElementById("loan-end-date").value,
      payment_day: document.getElementById("loan-payment-day").value || 0,
      monthly_payment: document.getElementById("loan-monthly-payment").value || 0,
      payment_months: document.getElementById("loan-payment-months").value.trim(),
      withdrawal_account: withdrawalSelect.value === CUSTOM_WITHDRAWAL ? withdrawalInput.value.trim() : withdrawalSelect.value,
      memo: document.getElementById("loan-memo").value.trim(),
      early_payoff_date: document.getElementById("loan-early-payoff-date").value,
    };
    if (!payload.name) { alert("대출 이름을 입력하세요."); return; }
    const url = editingLoanId ? `/api/loans/${editingLoanId}` : "/api/loans";
    const method = editingLoanId ? "PUT" : "POST";
    state = await api(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    loanModal.classList.remove("open");
    render();
  });

  // ---- 대출 상환 기록 모달 ----
  const loanPaymentModal = document.getElementById("loan-payment-modal");
  let payingLoan = null;

  function openLoanPaymentModal(loan) {
    payingLoan = loan;
    document.getElementById("loan-payment-current-balance-label").textContent = `현재 잔액: ${fmt(loan.current_balance)}원`;
    document.getElementById("loan-payment-balance").value = "";
    document.getElementById("loan-payment-date").value = new Date().toISOString().slice(0, 10);
    document.getElementById("loan-payment-memo").value = "";
    loanPaymentModal.classList.add("open");
  }
  document.getElementById("loan-payment-cancel").addEventListener("click", () => loanPaymentModal.classList.remove("open"));
  document.getElementById("loan-payment-save").addEventListener("click", async () => {
    const balance = document.getElementById("loan-payment-balance").value;
    if (balance === "" || Number(balance) < 0) { alert("상환 후 남은 잔액을 입력하세요."); return; }
    const payload = {
      balance_after: balance,
      paid_at: document.getElementById("loan-payment-date").value,
      memo: document.getElementById("loan-payment-memo").value.trim(),
    };
    state = await api(`/api/loans/${payingLoan.id}/payments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    loanPaymentModal.classList.remove("open");
    render();
  });

  // ---- 고정지출(구독/자동이체) 목록 ----
  let recurringSort = "day";
  const recurringSortSelect = document.getElementById("recurring-sort-select");
  recurringSortSelect.addEventListener("change", () => {
    recurringSort = recurringSortSelect.value;
    render();
  });

  function sortedRecurring() {
    const items = state.recurring_payments.slice();
    items.sort((a, b) => {
      const stoppedDiff = (a.active ? 0 : 1) - (b.active ? 0 : 1);
      if (stoppedDiff !== 0) return stoppedDiff;
      if (recurringSort === "amount") {
        return (b.amount || 0) - (a.amount || 0);
      }
      if (!a.payment_day && !b.payment_day) return 0;
      if (!a.payment_day) return 1;
      if (!b.payment_day) return -1;
      return a.payment_day - b.payment_day;
    });
    return items;
  }

  function fmt100(n) {
    return fmt(Math.floor(Number(n) / 100) * 100);
  }

  function renderRecurring() {
    const list = document.getElementById("recurring-list");
    const emptyHint = document.getElementById("empty-recurring-hint");
    list.querySelectorAll(".card").forEach((el) => el.remove());
    emptyHint.style.display = state.recurring_payments.length ? "none" : "block";

    const total = sumBy(state.recurring_payments, (r) => r.active, "amount");
    const loanTotal = sumBy(state.loans, (l) => l.due_this_month, "due_amount");
    document.getElementById("recurring-total-value").textContent = fmt(total);
    document.getElementById("recurring-grand-total-value").textContent = fmt(total + loanTotal);

    document.getElementById("recurring-unmatched-total").textContent =
      fmt(sumBy(state.recurring_payments, (r) => r.active && !r.matched_this_month, "amount"));

    renderRecurringCardSummary();

    sortedRecurring().forEach((item, idx) => {
      const el = document.createElement("div");
      el.className = "card";
      el.id = `recurring-${item.id}`;
      el.innerHTML = recurringTemplate(item);
      applyCardColorTint(el, colorForCardId(item.card_id));
      list.appendChild(el);
      wireRecurring(el, item);
    });
  }

  // 고정지출을 어느 카드로 몰아야 전월실적을 효율적으로 채울지 가늠할 수
  // 있게, 카드별로 고정지출 합계를 카드 점프 버튼이랑 똑같은 작은 알약
  // 모양으로 보여준다 - 지금 등록된 결제수단 기준으로 보여주기만 할 뿐
  // (데이터는 안 건드림), 실제로 어디로 옮길지는 사용자가 직접 각
  // 고정지출의 "결제수단"을 수정해서 정한다.
  function renderRecurringCardSummary() {
    const listEl = document.getElementById("recurring-card-summary-list");
    const active = state.recurring_payments.filter((r) => r.active);

    const groups = new Map(); // label -> { total, color }
    active.forEach((r) => {
      let label, color;
      if (r.card_id) {
        const idx = state.cards.findIndex((c) => c.id === r.card_id);
        const card = idx >= 0 ? state.cards[idx] : null;
        label = card ? cardNickname(card) : "알 수 없는 카드";
        color = idx >= 0 ? CARD_COLORS[idx % CARD_COLORS.length] : "var(--text-muted)";
      } else {
        label = r.payment_method || "현금/계좌 등";
        color = "var(--text-muted)";
      }
      const prev = groups.get(label);
      groups.set(label, { total: (prev ? prev.total : 0) + (r.amount || 0), color });
    });
    const sorted = [...groups.entries()].sort((a, b) => b[1].total - a[1].total);

    listEl.style.display = sorted.length ? "flex" : "none";
    listEl.innerHTML = sorted.map(([label, { total, color }]) => `
      <div class="jump-btn card-sum-pill" style="border-color:${color};color:${color};">
        ${escapeHtml(label)}<br><span class="card-sum-pill-value">₩${fmt(total)}</span>
      </div>
    `).join("");
  }

  function recurringTemplate(item) {
    const isVariable = item.category === "주거/관리비";
    const amountText = isVariable ? fmt100(item.amount) : fmt(item.amount);
    return `
      <div class="card-head">
        <div class="card-head-left">
          ${item.payment_day ? `<div class="loan-day-badge" title="매월 결제일">${item.payment_day}</div>` : ""}
          <div class="card-text-stack">
            <div class="card-text-row">
              <span class="card-title-scroll" style="display:flex;align-items:center;gap:4px;">${subscriptionBadge(item.name)}<span class="card-title" style="${item.active ? "" : "opacity:.5;text-decoration:line-through;"}">${escapeHtml(item.name)}</span></span>
              <span class="card-head-right">
                ${item.category ? `<span class="loan-type-badge">${escapeHtml(item.category)}${item.category === "구독" && item.billing_cycle === "연간" ? " · 연간" : ""}</span>` : ""}
                ${item.active ? "" : `<span class="loan-type-badge" style="color:var(--text-muted);background:var(--surface-3);">중단</span>`}
                ${item.active ? `<span class="match-badge" data-id="${item.id}" title="${item.matched_this_month ? `확인됨: ${item.matched_merchant ? escapeHtml(item.matched_merchant) + " " : ""}${fmt(item.matched_amount)}원` : "이번 달 결제 확인 안 됨 - 눌러서 매칭"}">${item.matched_this_month ? "✅" : "❓"}</span>` : ""}
                <span class="benefit-remaining amount-accent">${amountText}원</span>
              </span>
            </div>
            <div class="card-text-row">
              <span class="card-method-dim card-title-scroll">${item.payment_method ? escapeHtml(item.payment_method) : "결제수단 미입력"}</span>
              <span class="card-head-right">
                ${matchHistoryToggleBtn(`recurring-${item.id}`, item.match_history)}
                <button class="icon-btn edit-recurring" data-id="${item.id}" title="수정">✏️</button>
                <button class="icon-btn delete-recurring" data-id="${item.id}" title="삭제">🗑️</button>
              </span>
            </div>
          </div>
        </div>
      </div>
      ${item.usage_period ? `<div class="perf-row-sub">사용기간 ${escapeHtml(shortDateRange(item.usage_period))}</div>` : ""}
      ${item.current_balance ? `<div class="perf-row-sub" style="color:var(--neon-green);">현재 적립액 ${fmt(item.current_balance)}원</div>` : ""}
      ${memoToggleTemplate(`recurring-${item.id}`, item.memo)}
      ${matchHistoryTemplate(`recurring-${item.id}`, item.match_history, { showToggle: false })}
    `;
  }

  function wireRecurring(el, item) {
    el.querySelector(".edit-recurring").addEventListener("click", () => openRecurringModal(item));
    el.querySelector(".delete-recurring").addEventListener("click", async () => {
      if (!confirm(`"${item.name}"을(를) 삭제할까요?`)) return;
      state = await api(`/api/recurring/${item.id}`, { method: "DELETE" });
      render();
    });
    const matchBadge = el.querySelector(".match-badge");
    if (matchBadge) matchBadge.addEventListener("click", () => openMatchModal("recurring", item, item.name));
    wireMatchHistory(el, `recurring-${item.id}`);
    el.querySelectorAll(".memo-toggle").forEach((btn) =>
      btn.addEventListener("click", () => {
        const key = btn.dataset.memoKey;
        if (openMemoPanels.has(key)) openMemoPanels.delete(key);
        else openMemoPanels.add(key);
        render();
      })
    );
  }

  // ---- 고정지출/보험 - 받은 알림 매칭 확인(공용) ----
  const matchModal = document.getElementById("match-modal");
  document.getElementById("match-modal-cancel").addEventListener("click", () => {
    matchModal.classList.remove("open");
  });
  document.getElementById("btn-recurring-automatch").addEventListener("click", async () => {
    const result = await api("/api/recurring/auto-match", { method: "POST" });
    state = result;
    render();
    alert(`${result.auto_match_count || 0}건 자동 매칭됐습니다.`);
  });
  document.getElementById("btn-loan-automatch").addEventListener("click", async () => {
    const result = await api("/api/loans/auto-match", { method: "POST" });
    state = result;
    render();
    alert(`${result.auto_match_count || 0}건 자동 매칭됐습니다(해당 대출 "당월 상환" 체크, 알림은 큐에서 제외).`);
  });

  document.getElementById("loan-attach-auto-input").addEventListener("change", async (e) => {
    const input = e.target;
    if (!input.files.length) return;
    const n = input.files.length;
    const formData = new FormData();
    for (const f of input.files) formData.append("file", f);
    const before = new Set((state.unassigned_attachments || []).map((a) => a.id));
    state = await api("/api/loans/attachments/auto", { method: "POST", body: formData });
    input.value = "";
    const newUnassigned = (state.unassigned_attachments || []).filter((a) => !before.has(a.id)).length;
    const failures = state.upload_failures || [];
    const matchedCount = n - newUnassigned - failures.length;
    const logEl = document.getElementById("loan-attach-auto-log");
    const parts = [`${n}장 중 ${matchedCount}장 자동으로 대출에 들어갔습니다.`];
    if (newUnassigned) parts.push(`${newUnassigned}장은 어느 대출인지 못 가렸습니다. 아래에서 직접 배정해주세요.`);
    if (failures.length) {
      parts.push(`${failures.length}장은 처리 중 오류로 아예 저장되지 않았습니다: ${failures
        .map((f) => `${escapeHtml(f.filename)}(${escapeHtml(f.reason)})`)
        .join(", ")}`);
    }
    logEl.innerHTML = `<div class="upload-log-item">${parts.join(" ")}</div>`;
    render();
  });

  // 기존엔 <a href=... download> 링크였는데, 일부 임베디드 브라우저(예:
  // 원격접속 앱 안의 간이 브라우저)가 download 속성을 무시해서 눌러도
  // 아무 반응이 없었다 - 파일 다운로드에 기대지 않고 fetch로 직접
  // 받아서 화면 안 텍스트 영역에 그대로 보여주는 방식으로 바꿈(어떤
  // 브라우저에서도 동작).
  const loanDiagModal = document.getElementById("loan-diag-modal");
  const loanDiagStatus = document.getElementById("loan-diag-status");
  const loanDiagText = document.getElementById("loan-diag-text");
  document.getElementById("btn-loan-diag").addEventListener("click", async () => {
    loanDiagText.value = "";
    loanDiagStatus.textContent = "불러오는 중...";
    loanDiagModal.classList.add("open");
    try {
      // .txt로 끝나는 경로는 일부 브라우저(특히 Tailscale의 암호화 안 된
      // http://100.x.x.x 주소)가 파일 다운로드로 보고 fetch 단계에서부터
      // 막아버리는 게 실제로 재현됨(Content-Disposition을 떼어내도 그대로
      // 실패) - 확장자 없는 JSON API로 바꿔서 이 문제를 피한다.
      const resp = await fetch("/api/loans/diag");
      const data = await resp.json();
      loanDiagText.value = data.text || "";
      loanDiagStatus.textContent = resp.ok ? "" : `불러오기 실패 (status ${resp.status})`;
    } catch (e) {
      loanDiagStatus.textContent = `불러오기 실패: ${e}`;
    }
  });
  document.getElementById("loan-diag-close").addEventListener("click", () => {
    loanDiagModal.classList.remove("open");
  });
  document.getElementById("loan-diag-copy").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(loanDiagText.value);
      loanDiagStatus.textContent = "복사했습니다.";
    } catch (e) {
      loanDiagText.select();
      loanDiagStatus.textContent = "자동 복사가 안 돼서 텍스트를 선택해뒀습니다 - 직접 복사해주세요.";
    }
  });

  const dsrDiagModal = document.getElementById("dsr-diag-modal");
  const dsrDiagStatus = document.getElementById("dsr-diag-status");
  const dsrDiagText = document.getElementById("dsr-diag-text");
  document.getElementById("btn-dsr-diag").addEventListener("click", async () => {
    dsrDiagText.value = "";
    dsrDiagStatus.textContent = "불러오는 중...";
    dsrDiagModal.classList.add("open");
    try {
      const resp = await fetch("/api/loans/dsr-diag");
      const data = await resp.json();
      dsrDiagText.value = data.text || "";
      dsrDiagStatus.textContent = resp.ok ? "" : `불러오기 실패 (status ${resp.status})`;
    } catch (e) {
      dsrDiagStatus.textContent = `불러오기 실패: ${e}`;
    }
  });
  document.getElementById("dsr-diag-close").addEventListener("click", () => {
    dsrDiagModal.classList.remove("open");
  });
  document.getElementById("dsr-diag-copy").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(dsrDiagText.value);
      dsrDiagStatus.textContent = "복사했습니다.";
    } catch (e) {
      dsrDiagText.select();
      dsrDiagStatus.textContent = "자동 복사가 안 돼서 텍스트를 선택해뒀습니다 - 직접 복사해주세요.";
    }
  });

  const matchConfirmBtn = document.getElementById("match-modal-confirm-selected");
  async function openMatchModal(entityType, item, label) {
    document.getElementById("match-modal-title").textContent = `"${label}" 결제 확인`;
    const currentEl = document.getElementById("match-modal-current");
    const listEl = document.getElementById("match-modal-list");
    listEl.innerHTML = "";
    matchConfirmBtn.style.display = "none";
    matchModal.classList.add("open");

    if (item.matched_this_month) {
      currentEl.textContent = `${item.matched_merchant ? item.matched_merchant + " · " : ""}${fmt(item.matched_amount)}원 · ${item.matched_occurred_at || ""} 으로 확인됨`;
      listEl.innerHTML = `<button class="btn secondary" id="match-modal-undo">매칭 취소</button>`;
      document.getElementById("match-modal-undo").addEventListener("click", async () => {
        state = await api(`/api/${entityType}/${item.id}/unmatch`, { method: "POST" });
        matchModal.classList.remove("open");
        render();
      });
      return;
    }

    currentEl.textContent = "아직 이번 달 결제 확인 안 됨. 여러 달 걸쳐 밀려있으면 아래서 전부 체크하고 한 번에 매칭할 수 있습니다(지난 달 것도 포함).";
    listEl.innerHTML = `<p class="hint">불러오는 중...</p>`;
    const candidates = await api(`/api/${entityType}/${item.id}/match-candidates`);
    if (!candidates.length) {
      listEl.innerHTML = `<p class="hint">아직 매칭 안 된 받은 알림이 없습니다.</p>`;
      return;
    }
    const statusLabel = { pending: "", assigned: " (혜택배정됨)", no_benefit: " (혜택없음 처리)" };
    listEl.innerHTML = candidates.map((c) => `
      <label class="match-candidate-row">
        <input type="checkbox" class="match-candidate-check" data-id="${c.id}">
        <span>
          ${c.name_matched ? '<span style="color:var(--good);font-weight:700;">이름일치 </span>' : ""}${fmt(c.amount)}원${c.merchant ? " · " + escapeHtml(c.merchant) : ""}${c.card_label ? " · " + escapeHtml(c.card_label) : ""}${statusLabel[c.status] || ""}<br>
          <span style="font-size:11px;color:var(--text-muted);">${shortDate(c.occurred_at)}</span>
        </span>
      </label>
    `).join("");

    // 체크박스 다 훑어보려면 길어서 스크롤해야 하는데, 매번 끝까지 내려가야
    // 매칭 버튼이 나오는 게 불편하다는 지적 받아서 버튼을 목록 바깥(스크롤
    // 안 되는 상단 modal-actions)으로 옮김 - 여기선 보이기/바인딩만 한다.
    matchConfirmBtn.style.display = "";
    matchConfirmBtn.disabled = true;
    matchConfirmBtn.textContent = "선택한 항목 매칭 (0건)";
    const checks = Array.from(listEl.querySelectorAll(".match-candidate-check"));
    const updateConfirmBtn = () => {
      const n = checks.filter((c) => c.checked).length;
      matchConfirmBtn.textContent = `선택한 항목 매칭 (${n}건)`;
      matchConfirmBtn.disabled = n === 0;
    };
    checks.forEach((c) => c.addEventListener("change", updateConfirmBtn));
    matchConfirmBtn.onclick = async () => {
      const ids = checks.filter((c) => c.checked).map((c) => Number(c.dataset.id));
      if (!ids.length) return;
      state = await api(`/api/${entityType}/${item.id}/confirm-match`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ inbox_item_ids: ids }),
      });
      matchModal.classList.remove("open");
      render();
    };
  }

  // ---- 고정지출 추가/수정 모달 ----
  const recurringModal = document.getElementById("recurring-modal");
  let editingRecurringId = null;

  const methodSelect = document.getElementById("recurring-method-select");
  const methodInput = document.getElementById("recurring-method");

  function normMethod(s) {
    return (s || "").replace(/\s+/g, " ").trim().toLowerCase();
  }
  function methodBaseName(s) {
    return normMethod((s || "").replace(/\([^)]*\)\s*$/, ""));
  }
  // 결제수단 선택지: 등록된 카드는 {value:"card:<id>", label:"이름(뒷자리)"}로 만들어서
  // 카드탭의 카드를 그대로 가리키게 한다(카드탭에서 이름 바꾸면 자동으로 같이 바뀜).
  // "현금"처럼 카드가 아닌 기존 입력값은 텍스트 그대로 옵션이 된다.
  function buildMethodOptions(sourceList) {
    const cardOptions = state.cards.map((c) => ({
      value: `card:${c.id}`,
      label: `${c.name}${c.last4 ? `(${c.last4})` : ""}`,
    }));
    const cardBases = cardOptions.map((o) => methodBaseName(o.label));
    const usedOptions = (sourceList || state.recurring_payments)
      .map((r) => (r.payment_method || "").trim())
      .filter((o) => {
        if (!o) return false;
        const ob = methodBaseName(o);
        if (ob.length < 2) return true;
        // 카드탭 항목과 "신한" 접두어 유무, 뒷자리 유무만 다르고 실질적으로 같은 카드를
        // 가리키는 값은(부분 문자열로 포함되면) 중복으로 보고 제외
        return !cardBases.some((cb) => cb.includes(ob) || ob.includes(cb));
      })
      .map((label) => ({ value: label, label }));
    const seen = new Set();
    const result = [];
    for (const o of [...cardOptions, ...usedOptions]) {
      const key = normMethod(o.label);
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(o);
    }
    return result;
  }

  function openRecurringModal(item) {
    editingRecurringId = item ? item.id : null;
    document.getElementById("recurring-modal-title").textContent = item ? "지출 수정" : "지출 추가";
    document.getElementById("recurring-name").value = item ? item.name : "";
    document.getElementById("recurring-category").value = item ? item.category : "";
    document.getElementById("recurring-amount").value = item ? item.amount : "";

    const options = buildMethodOptions();
    const current = item ? (item.payment_method || "") : "";
    const cardOption = item && item.card_id ? options.find((o) => o.value === `card:${item.card_id}`) : null;
    const textMatched = !cardOption && options.find((o) => o.value !== undefined && normMethod(o.label) === normMethod(current));
    const matched = cardOption || textMatched;
    // "직접 입력"은 없앴다 - 카드는 무조건 드롭다운에서 고르게 강제한다
    // (텍스트로 "씨티(0104)"처럼 직접 입력해두면 카드탭과 연결이 안 돼서
    // 실적 집계 등에서 누락되는 사고가 실제로 있었음). 예전에 직접 입력
    // 해둔 값이 지금 목록에 없으면(현재 등록된 카드/기존 값과 안 맞으면)
    // 고를 수 없는 값이니 읽기 전용으로 보여주기만 하고, 저장하려면
    // 드롭다운에서 다시 골라야 한다.
    methodSelect.innerHTML = [
      `<option value="">선택 안 함</option>`,
      ...options.map((o) => `<option value="${escapeHtml(o.value)}">${escapeHtml(o.label)}</option>`),
    ].join("");
    if (current && !matched) {
      methodSelect.value = "";
      methodInput.style.display = "";
      methodInput.value = current + " (목록에 없는 예전 값 - 드롭다운에서 다시 골라주세요)";
      methodInput.disabled = true;
    } else {
      methodSelect.value = matched ? matched.value : "";
      methodInput.style.display = "none";
      methodInput.value = "";
    }

    const daySelect = document.getElementById("recurring-day");
    daySelect.innerHTML = [
      `<option value="0">선택 안 함</option>`,
      ...Array.from({ length: 31 }, (_, i) => i + 1).map((d) => `<option value="${d}">${d}일</option>`),
    ].join("");
    daySelect.value = item && item.payment_day ? item.payment_day : "0";
    document.getElementById("recurring-billing-cycle").value = item ? (item.billing_cycle || "월간") : "월간";
    document.getElementById("recurring-billing-cycle-row").style.display =
      document.getElementById("recurring-category").value === "구독" ? "" : "none";
    const usageStartInput = document.getElementById("recurring-usage-period-start");
    const usageMatch = item && item.usage_period ? item.usage_period.match(/^(\d{4}-\d{2}-\d{2})/) : null;
    usageStartInput.value = usageMatch ? usageMatch[1] : "";
    updateUsagePeriodPreview();
    document.getElementById("recurring-billing-alias").value = item ? (item.billing_alias || "") : "";
    document.getElementById("recurring-current-balance").value = item && item.current_balance ? item.current_balance : "";
    document.getElementById("recurring-active").checked = item ? !!item.active : true;
    document.getElementById("recurring-memo").value = item ? item.memo : "";
    recurringModal.classList.add("open");
  }
  document.getElementById("btn-add-recurring").addEventListener("click", () => openRecurringModal(null));
  document.getElementById("recurring-category").addEventListener("change", (e) => {
    document.getElementById("recurring-billing-cycle-row").style.display = e.target.value === "구독" ? "" : "none";
  });
  document.getElementById("recurring-usage-period-start").addEventListener("change", updateUsagePeriodPreview);
  document.getElementById("recurring-cancel").addEventListener("click", () => recurringModal.classList.remove("open"));
  document.getElementById("recurring-save").addEventListener("click", async () => {
    const isCardChoice = methodSelect.value.startsWith("card:");
    const payload = {
      name: document.getElementById("recurring-name").value.trim(),
      category: document.getElementById("recurring-category").value.trim(),
      amount: document.getElementById("recurring-amount").value || 0,
      card_id: isCardChoice ? Number(methodSelect.value.slice(5)) : null,
      payment_method: isCardChoice ? "" : methodSelect.value,
      payment_day: document.getElementById("recurring-day").value || 0,
      billing_cycle: document.getElementById("recurring-billing-cycle").value,
      usage_period: (() => {
        const start = document.getElementById("recurring-usage-period-start").value;
        return start ? `${start} ~ ${usagePeriodEndDate(start)}` : "";
      })(),
      billing_alias: document.getElementById("recurring-billing-alias").value.trim(),
      current_balance: document.getElementById("recurring-current-balance").value || 0,
      active: document.getElementById("recurring-active").checked,
      memo: document.getElementById("recurring-memo").value.trim(),
    };
    if (!payload.name) { alert("이름을 입력하세요."); return; }
    const url = editingRecurringId ? `/api/recurring/${editingRecurringId}` : "/api/recurring";
    const method = editingRecurringId ? "PUT" : "POST";
    state = await api(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    recurringModal.classList.remove("open");
    render();
  });

  // ---- 보험 목록 ----
  let insuranceSort = "day";
  const insuranceSortSelect = document.getElementById("insurance-sort-select");
  insuranceSortSelect.addEventListener("change", () => {
    insuranceSort = insuranceSortSelect.value;
    render();
  });

  function sortedInsurances() {
    const items = state.insurances.slice();
    if (insuranceSort === "amount") {
      items.sort((a, b) => (b.monthly_premium || 0) - (a.monthly_premium || 0));
    } else {
      items.sort((a, b) => {
        if (!a.payment_day && !b.payment_day) return 0;
        if (!a.payment_day) return 1;
        if (!b.payment_day) return -1;
        return a.payment_day - b.payment_day;
      });
    }
    return items;
  }

  function renderInsurance() {
    const list = document.getElementById("insurance-list");
    const emptyHint = document.getElementById("empty-insurance-hint");
    list.querySelectorAll(".card").forEach((el) => el.remove());
    emptyHint.style.display = state.insurances.length ? "none" : "block";

    const total = sumBy(state.insurances, (r) => r.active, "monthly_premium");
    document.getElementById("insurance-total-value").textContent = fmt(total);

    document.getElementById("insurance-unmatched-total").textContent =
      `미확인 ₩${fmt(sumBy(state.insurances, (r) => r.active && !r.matched_this_month, "monthly_premium"))}`;

    sortedInsurances().forEach((item) => {
      const el = document.createElement("div");
      el.className = "card";
      el.id = `insurance-${item.id}`;
      el.innerHTML = insuranceTemplate(item);
      applyCardColorTint(el, colorForCardId(item.card_id));
      list.appendChild(el);
      wireInsurance(el, item);
    });
  }

  function insuranceTemplate(item) {
    const infoLine = [
      item.insured_name && item.insured_name !== "본인" ? `피보험자 ${item.insured_name}` : "",
      item.start_date ? `가입 ${shortDate(item.start_date)}` : "",
      item.payment_end_date ? `납입완료 ${shortDate(item.payment_end_date)}` : "",
      item.maturity_date ? `만기 ${shortDate(item.maturity_date)}` : "",
    ].filter(Boolean).join(" / ");
    return `
      <div class="card-head">
        <div class="card-head-left">
          ${item.payment_day ? `<div class="loan-day-badge" title="매월 결제일">${item.payment_day}</div>` : ""}
          <div class="card-text-stack">
            <div class="card-text-row">
              <span class="card-title-scroll"><span class="card-title" style="${item.active ? "" : "opacity:.5;text-decoration:line-through;"}">${escapeHtml(item.product_name)}</span></span>
              <span class="card-head-right">
                ${item.active ? "" : `<span class="loan-type-badge" style="color:var(--text-muted);background:var(--surface-3);">해지</span>`}
                ${item.active ? `<span class="match-badge" data-id="${item.id}" title="${item.matched_this_month ? `확인됨: ${item.matched_merchant ? escapeHtml(item.matched_merchant) + " " : ""}${fmt(item.matched_amount)}원` : "이번 달 결제 확인 안 됨 - 눌러서 매칭"}">${item.matched_this_month ? "✅" : "❓"}</span>` : ""}
                <span class="benefit-remaining amount-accent">${fmt(item.monthly_premium)}원</span>
              </span>
            </div>
            <div class="card-text-row">
              <span class="card-method-dim card-title-scroll">${item.company ? escapeHtml(item.company) : "보험사 미입력"}${item.payment_method ? " · " + escapeHtml(shortCardName(item.payment_method)) : ""}</span>
              <span class="card-head-right">
                ${matchHistoryToggleBtn(`insurance-${item.id}`, item.match_history)}
                <button class="icon-btn edit-insurance" data-id="${item.id}" title="수정">✏️</button>
                <button class="icon-btn delete-insurance" data-id="${item.id}" title="삭제">🗑️</button>
              </span>
            </div>
          </div>
        </div>
      </div>
      ${infoLine ? `<div class="perf-row-sub">${escapeHtml(infoLine)}</div>` : ""}
      ${item.current_balance ? `<div class="perf-row-sub" style="color:var(--neon-green);">현재 적립액 ${fmt(item.current_balance)}원</div>` : ""}
      ${item.maturity_projection ? `<div class="perf-row-sub" style="color:var(--neon-green);">만기 예상액 ${fmt(item.maturity_projection.maturity_amount)}원 (납입 ${fmt(item.maturity_projection.total_deposits)} + 이자 ${fmt(item.maturity_projection.estimated_interest)}, 현재 페이스 기준 추정)</div>` : ""}
      ${memoToggleTemplate(`insurance-${item.id}`, item.memo)}
      ${matchHistoryTemplate(`insurance-${item.id}`, item.match_history, { showToggle: false })}
    `;
  }

  function wireInsurance(el, item) {
    el.querySelector(".edit-insurance").addEventListener("click", () => openInsuranceModal(item));
    el.querySelector(".delete-insurance").addEventListener("click", async () => {
      if (!confirm(`"${item.product_name}"을(를) 삭제할까요?`)) return;
      state = await api(`/api/insurances/${item.id}`, { method: "DELETE" });
      render();
    });
    const matchBadge = el.querySelector(".match-badge");
    if (matchBadge) matchBadge.addEventListener("click", () => openMatchModal("insurances", item, item.product_name));
    wireMatchHistory(el, `insurance-${item.id}`);
    el.querySelectorAll(".memo-toggle").forEach((btn) =>
      btn.addEventListener("click", () => {
        const key = btn.dataset.memoKey;
        if (openMemoPanels.has(key)) openMemoPanels.delete(key);
        else openMemoPanels.add(key);
        render();
      })
    );
  }

  document.getElementById("btn-insurance-automatch").addEventListener("click", async () => {
    const result = await api("/api/insurances/auto-match", { method: "POST" });
    state = result;
    render();
    alert(`${result.auto_match_count || 0}건 자동 매칭됐습니다.`);
  });

  // ---- 보험 추가/수정 모달 ----
  const insuranceModal = document.getElementById("insurance-modal");
  let editingInsuranceId = null;

  const insuranceMethodSelect = document.getElementById("insurance-method-select");
  const insuranceMethodInput = document.getElementById("insurance-method");

  function openInsuranceModal(item) {
    editingInsuranceId = item ? item.id : null;
    document.getElementById("insurance-modal-title").textContent = item ? "보험 수정" : "보험 추가";
    document.getElementById("insurance-company").value = item ? item.company : "";
    document.getElementById("insurance-product-name").value = item ? item.product_name : "";
    document.getElementById("insurance-insured-name").value = item ? item.insured_name : "본인";
    document.getElementById("insurance-premium").value = item ? item.monthly_premium : "";

    const options = buildMethodOptions(state.insurances);
    const current = item ? (item.payment_method || "") : "";
    const cardOption = item && item.card_id ? options.find((o) => o.value === `card:${item.card_id}`) : null;
    const textMatched = !cardOption && options.find((o) => normMethod(o.label) === normMethod(current));
    const matched = cardOption || textMatched;
    // "직접 입력" 없앰 - 결제수단은 무조건 드롭다운에서 고르게 강제한다
    // (recurring-method-select와 같은 이유).
    insuranceMethodSelect.innerHTML = [
      `<option value="">선택 안 함</option>`,
      ...options.map((o) => `<option value="${escapeHtml(o.value)}">${escapeHtml(o.label)}</option>`),
    ].join("");
    if (current && !matched) {
      insuranceMethodSelect.value = "";
      insuranceMethodInput.style.display = "";
      insuranceMethodInput.value = current + " (목록에 없는 예전 값 - 드롭다운에서 다시 골라주세요)";
      insuranceMethodInput.disabled = true;
    } else {
      insuranceMethodSelect.value = matched ? matched.value : "";
      insuranceMethodInput.style.display = "none";
      insuranceMethodInput.value = "";
    }

    document.getElementById("insurance-day").value = item && item.payment_day ? item.payment_day : "";
    document.getElementById("insurance-start-date").value = item ? item.start_date : "";
    document.getElementById("insurance-payment-end-date").value = item ? item.payment_end_date : "";
    document.getElementById("insurance-maturity-date").value = item ? item.maturity_date : "";
    document.getElementById("insurance-current-balance").value = item && item.current_balance ? item.current_balance : "";
    document.getElementById("insurance-interest-rate").value = item && item.interest_rate ? item.interest_rate : "";
    document.getElementById("insurance-billing-alias").value = item ? (item.billing_alias || "") : "";
    document.getElementById("insurance-active").checked = item ? !!item.active : true;
    document.getElementById("insurance-memo").value = item ? item.memo : "";
    insuranceModal.classList.add("open");
  }
  document.getElementById("btn-add-insurance").addEventListener("click", () => openInsuranceModal(null));
  document.getElementById("insurance-cancel").addEventListener("click", () => insuranceModal.classList.remove("open"));
  document.getElementById("insurance-save").addEventListener("click", async () => {
    const isCardChoice = insuranceMethodSelect.value.startsWith("card:");
    const payload = {
      company: document.getElementById("insurance-company").value.trim(),
      product_name: document.getElementById("insurance-product-name").value.trim(),
      insured_name: document.getElementById("insurance-insured-name").value.trim() || "본인",
      monthly_premium: document.getElementById("insurance-premium").value || 0,
      card_id: isCardChoice ? Number(insuranceMethodSelect.value.slice(5)) : null,
      payment_method: isCardChoice ? "" : insuranceMethodSelect.value,
      payment_day: document.getElementById("insurance-day").value || 0,
      start_date: document.getElementById("insurance-start-date").value.trim(),
      payment_end_date: document.getElementById("insurance-payment-end-date").value.trim(),
      maturity_date: document.getElementById("insurance-maturity-date").value.trim(),
      current_balance: document.getElementById("insurance-current-balance").value || 0,
      interest_rate: document.getElementById("insurance-interest-rate").value || 0,
      billing_alias: document.getElementById("insurance-billing-alias").value.trim(),
      active: document.getElementById("insurance-active").checked,
      memo: document.getElementById("insurance-memo").value.trim(),
    };
    if (!payload.product_name) { alert("상품명을 입력하세요."); return; }
    const url = editingInsuranceId ? `/api/insurances/${editingInsuranceId}` : "/api/insurances";
    const method = editingInsuranceId ? "PUT" : "POST";
    state = await api(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    insuranceModal.classList.remove("open");
    render();
  });

  // ---- 주식 ----
  // 국내 주식 표기 관행: 상승(플러스)=빨강, 하락(마이너스)=파랑(미국식 빨강/초록과 반대).
  const STOCK_UP_COLOR = "var(--critical)";
  const STOCK_DOWN_COLOR = "var(--series-1)";

  let stockSort = "rate_desc";
  const stockSortSelect = document.getElementById("stock-sort-select");
  stockSortSelect.addEventListener("change", () => {
    stockSort = stockSortSelect.value;
    render();
  });

  function sortedStocks() {
    const items = state.stocks.slice();
    if (stockSort === "rate_asc") {
      items.sort((a, b) => (a.profit_percent ?? -Infinity) - (b.profit_percent ?? -Infinity));
    } else if (stockSort === "amount") {
      items.sort((a, b) => (b.profit ?? -Infinity) - (a.profit ?? -Infinity));
    } else if (stockSort === "name") {
      items.sort((a, b) => a.name.localeCompare(b.name, "ko"));
    } else {
      items.sort((a, b) => (b.profit_percent ?? -Infinity) - (a.profit_percent ?? -Infinity));
    }
    return items;
  }

  function renderStocks() {
    const list = document.getElementById("stock-list");
    const emptyHint = document.getElementById("empty-stock-hint");
    list.querySelectorAll(".card").forEach((el) => el.remove());
    emptyHint.style.display = state.stocks.length ? "none" : "block";

    const total = sumBy(state.stocks, (s) => s.active && s.profit != null, "profit");
    document.getElementById("stock-total-value").textContent = `${total >= 0 ? "+" : ""}${fmt(total)}`;

    sortedStocks().forEach((s) => {
      const el = document.createElement("div");
      el.className = "card";
      el.id = `stock-${s.id}`;
      el.innerHTML = stockTemplate(s);
      list.appendChild(el);
      wireStock(el, s);
    });
  }

  function stockTemplate(s) {
    const profitColor = s.profit == null ? "var(--text-muted)" : s.profit > 0 ? STOCK_UP_COLOR : s.profit < 0 ? STOCK_DOWN_COLOR : "var(--text-muted)";
    const profitText = s.profit == null
      ? "시세 확인 전"
      : `${s.profit >= 0 ? "+" : ""}${fmt(s.profit)}원 (${s.profit_percent >= 0 ? "+" : ""}${s.profit_percent}%)`;
    return `
      <div class="card-head">
        <div class="card-head-left">
          <div class="card-text-stack">
            <div class="card-text-row">
              <span style="display:flex;align-items:center;gap:4px;min-width:0;flex:1;">
                <span class="card-title-scroll"><span class="card-title" style="${s.active ? "" : "opacity:.5;text-decoration:line-through;"}${s.risk_label ? "color:var(--danger,#e5484d);" : ""}">${escapeHtml(s.name)}</span>${s.code ? ` <span class="card-method-dim" style="font-size:.78em;">${escapeHtml(s.code)}</span>` : ""}${s.risk_label ? ` <span class="loan-type-badge" style="color:#fff;background:var(--danger,#e5484d);">${escapeHtml(s.risk_label)}</span>` : ""}</span>
                <button class="icon-btn edit-stock" data-id="${s.id}" title="수정">✏️</button>
                <button class="icon-btn delete-stock" data-id="${s.id}" title="삭제">🗑️</button>
              </span>
              <span class="card-head-right">
                ${s.active ? "" : `<span class="loan-type-badge" style="color:var(--text-muted);background:var(--surface-3);">매도</span>`}
                <span class="benefit-remaining amount-accent">${s.last_price ? fmt(s.last_price) + "원" : "시세 확인 전"}</span>
              </span>
            </div>
            <div class="card-text-row">
              <span class="card-method-dim card-title-scroll">${s.broker ? escapeHtml(s.broker) + " · " : ""}매수 ${fmt(s.buy_price)}원 x ${fmt(s.quantity)}주</span>
              <span class="card-head-right">
                <span style="color:${profitColor};font-weight:700;">${profitText}</span>
              </span>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function wireStock(el, s) {
    el.querySelector(".edit-stock").addEventListener("click", () => openStockModal(s));
    el.querySelector(".delete-stock").addEventListener("click", async () => {
      if (!confirm(`"${s.name}"을(를) 삭제할까요?`)) return;
      state = await api(`/api/stocks/${s.id}`, { method: "DELETE" });
      render();
    });
  }

  document.getElementById("btn-stock-refresh").addEventListener("click", async (e) => {
    e.target.disabled = true;
    e.target.textContent = "확인 중...";
    try {
      state = await api("/api/stocks/refresh", { method: "POST" });
      render();
    } finally {
      e.target.disabled = false;
      e.target.textContent = "지금 확인";
    }
  });

  const stockModal = document.getElementById("stock-modal");
  let editingStockId = null;
  function openStockModal(s) {
    editingStockId = s ? s.id : null;
    document.getElementById("stock-modal-title").textContent = s ? "종목 수정" : "종목 추가";
    document.getElementById("stock-name").value = s ? s.name : "";
    document.getElementById("stock-code").value = s ? s.code : "";
    document.getElementById("stock-broker").value = s ? (s.broker || "") : "";
    document.getElementById("stock-buy-price").value = s ? s.buy_price : "";
    document.getElementById("stock-quantity").value = s ? s.quantity : "";
    document.getElementById("stock-active").checked = s ? !!s.active : true;
    document.getElementById("stock-sell-price").value = s && s.sell_price ? s.sell_price : "";
    document.getElementById("stock-sell-price-row").style.display = (s && !s.active) ? "" : "none";
    document.getElementById("stock-memo").value = s ? s.memo : "";
    stockModal.classList.add("open");
  }
  document.getElementById("btn-add-stock").addEventListener("click", () => openStockModal(null));
  document.getElementById("stock-cancel").addEventListener("click", () => stockModal.classList.remove("open"));
  document.getElementById("stock-active").addEventListener("change", (e) => {
    document.getElementById("stock-sell-price-row").style.display = e.target.checked ? "none" : "";
  });
  document.getElementById("stock-save").addEventListener("click", async () => {
    const payload = {
      name: document.getElementById("stock-name").value.trim(),
      code: document.getElementById("stock-code").value.trim(),
      broker: document.getElementById("stock-broker").value.trim(),
      buy_price: document.getElementById("stock-buy-price").value || 0,
      quantity: document.getElementById("stock-quantity").value || 0,
      sell_price: document.getElementById("stock-sell-price").value || 0,
      active: document.getElementById("stock-active").checked,
      memo: document.getElementById("stock-memo").value.trim(),
    };
    if (!payload.name) { alert("종목명을 입력하세요."); return; }
    const url = editingStockId ? `/api/stocks/${editingStockId}` : "/api/stocks";
    const method = editingStockId ? "PUT" : "POST";
    state = await api(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    stockModal.classList.remove("open");
    render();
  });

  // ---- 병원비·약국 청구 체크 ----
  const medicalSection = document.getElementById("medical-section");
  const medicalList = document.getElementById("medical-list");
  let medicalOpen = false;
  document.getElementById("medical-toggle").addEventListener("click", () => {
    medicalOpen = !medicalOpen;
    render();
  });

  function renderMedical() {
    const items = state.medical_expenses || [];
    const ids = items.map((m) => m.id);
    medicalSection.style.display = items.length ? "block" : "none";
    document.getElementById("medical-count").textContent = items.length ? `${items.length}건` : "";
    medicalList.style.display = medicalOpen ? "flex" : "none";

    const unclaimedTotal = sumBy(items, (m) => !m.claimed, "amount");
    document.getElementById("medical-unclaimed-total").textContent = `청구 안 한 병원비 합계 ₩${fmt(unclaimedTotal)}`;

    const medicalActions = [
      {
        label: "제외(병원비아님)",
        onAction: async (selectedIds) => {
          state = await api("/api/medical-expenses/bulk-exclude", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ids: selectedIds }),
          });
          return true;
        },
      },
    ];
    medicalList.innerHTML = bulkBarHtml("medical", medicalActions, ids) + items.map((m) => `
      <div class="inbox-item">
        <input type="checkbox" class="bulk-item-check" data-id="${m.id}" ${bulkSelections.medical.has(m.id) ? "checked" : ""}>
        <div class="inbox-item-info">
          <label style="display:flex; align-items:center; gap:6px; cursor:pointer;">
            <input type="checkbox" class="medical-claim-check" data-id="${m.id}" ${m.claimed ? "checked" : ""}>
            <span class="inbox-item-amount">${fmt(m.amount)}원</span>
            ${m.merchant ? " · " + escapeHtml(m.merchant) : ""}
          </label>
          <div class="inbox-item-sub">${shortDate(m.occurred_at)}${m.claimed ? " · 청구함" : ""}</div>
        </div>
      </div>
    `).join("");
    medicalList.querySelectorAll(".medical-claim-check").forEach((cb) => {
      cb.addEventListener("change", async () => {
        state = await api(`/api/medical-expenses/${cb.dataset.id}/claim`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ claimed: cb.checked }),
        });
        render();
      });
    });
    wireBulkBar(medicalList, "medical", ids, medicalActions);
  }

  // ---- 중복 의심 알림 ----
  const dupToggleBtn = document.getElementById("dup-toggle");
  const dupList = document.getElementById("dup-list");
  let dupOpen = false;
  document.getElementById("dup-toggle").addEventListener("click", () => toggleAlertTab("dup"));

  function renderDuplicates() {
    const groups = state.suspected_duplicates || [];
    dupToggleBtn.style.display = groups.length ? "" : "none";
    document.getElementById("dup-count").textContent = groups.length ? `${groups.length}` : "";
    dupList.style.display = dupOpen ? "flex" : "none";
    dupToggleBtn.classList.toggle("active", dupOpen);
    updateAlertsButton();

    dupList.innerHTML = groups.map((g) => `
      <div class="dup-group">
        <div class="dup-group-title">${escapeHtml(displayMerchant(g.merchant))}</div>
        ${g.items.map((it) => `
          <div class="inbox-item">
            <div class="inbox-item-info">
              <div class="inbox-item-amount">${fmt(it.amount)}원</div>
              <div class="inbox-item-sub">${shortDate(it.occurred_at)}${it.card_label ? " · " + escapeHtml(shortCardName(it.card_label)) : ""} · ${it.source === "notification" ? "알림" : it.source === "excel" ? "엑셀" : "미상"}</div>
              <div class="inbox-item-sub">${escapeHtml(it.linked_label)}</div>
            </div>
            <button class="btn secondary small dup-ignore" data-id="${it.id}">중복 아님</button>
            <button class="btn danger small dup-delete" data-id="${it.id}">이 건 삭제</button>
          </div>
        `).join("")}
      </div>
    `).join("");

    dupList.querySelectorAll(".dup-ignore").forEach((btn) => {
      btn.addEventListener("click", async () => {
        state = await api(`/api/inbox/${btn.dataset.id}/dup-ignore`, { method: "POST" });
        render();
      });
    });
    dupList.querySelectorAll(".dup-delete").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!confirm("이 알림 기록을 삭제할까요? (이미 혜택/지출/보험에 배정된 실제 기록은 남고, 알림 큐의 이 항목만 지워집니다)")) return;
        state = await api(`/api/inbox/${btn.dataset.id}`, { method: "DELETE" });
        render();
      });
    });
  }

  // ---- 카드 모달 ----
  const cardModal = document.getElementById("card-modal");
  let editingCardId = null;

  function openCardModal(card) {
    editingCardId = card ? card.id : null;
    document.getElementById("card-modal-title").textContent = card ? "카드 수정" : "카드 추가";
    document.getElementById("card-name").value = card ? card.name : "";
    document.getElementById("card-short-name").value = card ? card.short_name : "";
    document.getElementById("card-issuer").value = card ? card.issuer : "";
    document.getElementById("card-last4").value = card ? card.last4 : "";
    document.getElementById("card-reset-day").value = card ? card.reset_day : 1;
    document.getElementById("card-perf-threshold").value = card && card.perf_threshold ? card.perf_threshold : "";
    document.getElementById("card-perf-excluded").value = card ? card.perf_excluded_keywords : "";
    document.getElementById("card-memo").value = card ? card.memo : "";
    document.getElementById("card-closed").checked = card ? !!card.closed : false;
    cardModal.classList.add("open");
  }
  document.getElementById("btn-add-card").addEventListener("click", () => openCardModal(null));
  document.getElementById("card-cancel").addEventListener("click", () => cardModal.classList.remove("open"));
  document.getElementById("card-save").addEventListener("click", async () => {
    const payload = {
      name: document.getElementById("card-name").value.trim(),
      short_name: document.getElementById("card-short-name").value.trim(),
      issuer: document.getElementById("card-issuer").value.trim(),
      last4: document.getElementById("card-last4").value.trim(),
      reset_day: document.getElementById("card-reset-day").value,
      perf_threshold: document.getElementById("card-perf-threshold").value || 0,
      perf_excluded_keywords: document.getElementById("card-perf-excluded").value.trim(),
      memo: document.getElementById("card-memo").value.trim(),
      closed: document.getElementById("card-closed").checked,
    };
    if (!payload.name) { alert("카드 이름을 입력하세요."); return; }
    const url = editingCardId ? `/api/cards/${editingCardId}` : "/api/cards";
    const method = editingCardId ? "PUT" : "POST";
    state = await api(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    cardModal.classList.remove("open");
    render();
  });

  // ---- 전월실적(지난달 사용액) 입력 모달 ----
  const perfModal = document.getElementById("perf-modal");
  let editingPerfCardId = null;
  let editingPerfYearMonth = null;

  // 전월실적은 상단 월 선택 바가 가리키는 달의 "전월" 기준 - 바를 안 건드렸으면
  // (selectedMonth == null) 진짜 지난달. 새 월 선택 버튼을 따로 안 만들고
  // 이미 있는 월 선택 바를 그대로 따라간다.
  function perfTargetYearMonth() {
    return shiftMonthStr(selectedMonth || currentMonthStr(), -1);
  }

  function openPerfModal(card) {
    editingPerfCardId = card.id;
    editingPerfYearMonth = perfTargetYearMonth();
    const [y, m] = editingPerfYearMonth.split("-").map(Number);
    document.getElementById("perf-modal-title").textContent = `${y}년 ${m}월 실적 직접 수정`;
    document.getElementById("perf-value").value = card.perf_spend || "";
    document.getElementById("perf-reset").style.display = card.perf_auto ? "none" : "";
    perfModal.classList.add("open");
  }
  document.getElementById("perf-cancel").addEventListener("click", () => perfModal.classList.remove("open"));
  document.getElementById("perf-reset").addEventListener("click", async () => {
    if (!confirm("직접 입력한 실적을 지우고 자동 계산(받은 알림 합산)으로 되돌릴까요?")) return;
    state = await api(`/api/cards/${editingPerfCardId}/performance/${editingPerfYearMonth}`, { method: "DELETE" });
    perfModal.classList.remove("open");
    render();
  });
  document.getElementById("perf-save").addEventListener("click", async () => {
    const total_spend = document.getElementById("perf-value").value;
    if (total_spend === "" || Number(total_spend) < 0) {
      alert("사용액을 입력하세요.");
      return;
    }
    state = await api(`/api/cards/${editingPerfCardId}/performance`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ total_spend, year_month: editingPerfYearMonth }),
    });
    perfModal.classList.remove("open");
    render();
  });

  // ---- 혜택 모달 ----
  const benefitModal = document.getElementById("benefit-modal");
  let editingBenefit = null; // { cardId, benefitId }

  function updateBenefitCalcFieldsUI() {
    const mode = document.getElementById("benefit-calc-mode").value;
    const show = mode === "percent_discount" ? "block" : "none";
    document.getElementById("benefit-percent-row").style.display = show;
    document.getElementById("benefit-cap-row").style.display = show;
    document.getElementById("benefit-rate-table-row").style.display = show;
    document.getElementById("benefit-percent-tiers-row").style.display = show;
    document.getElementById("benefit-always-doubled-row").style.display = mode === "change_under_1000" ? "flex" : "none";
  }
  document.getElementById("benefit-calc-mode").addEventListener("change", updateBenefitCalcFieldsUI);

  function openBenefitModal(cardId, benefit) {
    editingBenefit = { cardId, benefitId: benefit ? benefit.id : null };
    document.getElementById("benefit-modal-title").textContent = benefit ? "혜택 수정" : "혜택 추가";
    document.getElementById("benefit-name").value = benefit ? benefit.name : "";
    document.getElementById("benefit-type").value = benefit ? benefit.limit_type : "amount";
    document.getElementById("benefit-limit").value = benefit ? benefit.limit_value : "";
    document.getElementById("benefit-calc-mode").value = benefit ? benefit.calc_mode : "raw";
    document.getElementById("benefit-always-doubled").checked = !!(benefit && benefit.always_doubled);
    document.getElementById("benefit-percent").value = benefit && benefit.discount_percent_raw ? benefit.discount_percent_raw : "";
    document.getElementById("benefit-cap").value = benefit && benefit.per_txn_cap ? benefit.per_txn_cap : "";
    document.getElementById("benefit-rate-table").value = benefit ? benefit.rate_table : "";
    document.getElementById("benefit-keywords").value = benefit ? benefit.merchant_keywords : "";
    document.getElementById("benefit-tiers").value = benefit ? benefit.tier_table : "";
    document.getElementById("benefit-percent-tiers").value = benefit ? benefit.percent_tier_table : "";
    document.getElementById("benefit-start-hour").value = benefit && benefit.start_hour !== null && benefit.start_hour !== undefined ? benefit.start_hour : "";
    document.getElementById("benefit-end-hour").value = benefit && benefit.end_hour !== null && benefit.end_hour !== undefined ? benefit.end_hour : "";
    document.getElementById("benefit-memo").value = benefit ? benefit.memo : "";
    updateBenefitCalcFieldsUI();
    benefitModal.classList.add("open");
  }
  document.getElementById("benefit-cancel").addEventListener("click", () => benefitModal.classList.remove("open"));
  document.getElementById("benefit-save").addEventListener("click", async () => {
    const payload = {
      name: document.getElementById("benefit-name").value.trim(),
      limit_type: document.getElementById("benefit-type").value,
      limit_value: document.getElementById("benefit-limit").value,
      calc_mode: document.getElementById("benefit-calc-mode").value,
      always_doubled: document.getElementById("benefit-always-doubled").checked,
      discount_percent: document.getElementById("benefit-percent").value || 0,
      per_txn_cap: document.getElementById("benefit-cap").value || 0,
      rate_table: document.getElementById("benefit-rate-table").value.trim(),
      merchant_keywords: document.getElementById("benefit-keywords").value.trim(),
      tier_table: document.getElementById("benefit-tiers").value.trim(),
      percent_tier_table: document.getElementById("benefit-percent-tiers").value.trim(),
      start_hour: document.getElementById("benefit-start-hour").value.trim(),
      end_hour: document.getElementById("benefit-end-hour").value.trim(),
      memo: document.getElementById("benefit-memo").value.trim(),
    };
    if (!payload.name) { alert("혜택 이름을 입력하세요."); return; }
    if (payload.calc_mode === "percent_discount" && !payload.percent_tier_table
        && (!payload.discount_percent || Number(payload.discount_percent) <= 0)) {
      alert("기본 할인율(%)을 입력하거나, 전월실적 구간별 적립률을 입력하세요.");
      return;
    }
    const url = editingBenefit.benefitId
      ? `/api/benefits/${editingBenefit.benefitId}`
      : `/api/cards/${editingBenefit.cardId}/benefits`;
    const method = editingBenefit.benefitId ? "PUT" : "POST";
    state = await api(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    benefitModal.classList.remove("open");
    render();
  });

  // ---- 사용 기록 모달 (수동 입력) ----
  const useModal = document.getElementById("use-modal");
  let usingBenefit = null;

  function computeChangeEarned(amount, doubled) {
    amount = Number(amount) || 0;
    if (amount < 5000) return 0;
    const remainder = amount % 1000;
    return remainder * (doubled ? 2 : 1);
  }

  function computePercentDiscount(amount, percent, cap) {
    amount = Number(amount) || 0;
    percent = Number(percent) || 0;
    let base = amount;
    if (cap && cap > 0) base = Math.min(base, cap);
    // 서버 쪽(compute_percent_discount)과 똑같이 반올림이 아니라 버림 -
    // 실제 카드사 적립내역과 대조해서 확인된 방식(예: 8,300원×0.5%=41.5 →
    // 실제 41P, 반올림이면 42P로 미리보기가 실제보다 1원 더 크게 나옴).
    return Math.floor((base * percent) / 100);
  }

  // models.py의 is_medical_merchant/match_rate_table과 반드시 같이 맞춰야
  // 한다 - 이 혜택-사용-기록 모달의 "할인 예상" 미리보기는 서버를 안 거치고
  // 이 JS 복사본으로 직접 계산해서 보여주는데, 서버 쪽만 "병원"/"의료"/
  // "약국" 키워드를 폭넓게 잡도록 고치고 여기를 안 고치면 미리보기와
  // 실제 저장 결과(서버가 계산)가 서로 달라져 보인다(실제로 이 문제로
  // "아직도 3%로 뜬다"는 혼선이 있었음 - 서버는 이미 5%로 고쳐졌는데
  // 화면 미리보기만 옛날 로직 그대로였음).
  const MEDICAL_KEYWORDS_JS = [
    "병원", "의원", "클리닉", "한의원", "한방", "치과", "약국", "정형외과",
    "피부과", "이비인후과", "소아과", "산부인과", "안과", "내과", "외과",
    "비뇨기과", "정신건강의학과", "신경과", "재활의학과", "성형외과",
    "의료법인", "의료재단",
  ];
  const MEDICAL_TRIGGER_KEYWORDS_JS = new Set(["병원", "의료", "약국"]);
  function isMedicalMerchantJs(merchant) {
    if (!merchant) return false;
    const lower = merchant.toLowerCase();
    return MEDICAL_KEYWORDS_JS.some((k) => merchant.includes(k)) || lower.includes("pharmacy");
  }

  function matchRateTable(merchant, rateTableJson, defaultPercent, defaultCap, hour) {
    if (!rateTableJson || !merchant) return [defaultPercent, defaultCap, "", false];
    let rows;
    try {
      rows = JSON.parse(rateTableJson);
    } catch (e) {
      return [defaultPercent, defaultCap, "", false];
    }
    if (!Array.isArray(rows)) return [defaultPercent, defaultCap, "", false];
    const merchantLower = merchant.toLowerCase();
    for (const entry of rows) {
      if (!Array.isArray(entry) || entry.length < 2 || entry.length > 8) continue;
      const rawKeywords = String(entry[0]);
      const colonIdx = rawKeywords.indexOf(":");
      const label = colonIdx >= 0 ? rawKeywords.slice(0, colonIdx) : rawKeywords;
      const kwPart = colonIdx >= 0 ? rawKeywords.slice(colonIdx + 1) : rawKeywords;
      const percent = entry[1];
      const cap = entry.length >= 3 ? entry[2] : defaultCap;
      const startHour = entry.length >= 7 ? entry[6] : null;
      const endHour = entry.length >= 8 ? entry[7] : null;
      const posKws = [];
      const negKws = [];
      for (const kw of kwPart.split(",")) {
        const k = kw.trim().toLowerCase();
        if (!k) continue;
        (k.startsWith("-") ? negKws : posKws).push(k.startsWith("-") ? k.slice(1) : k);
      }
      if (negKws.some((k) => merchantLower.includes(k))) continue;
      const medicalFallback = posKws.some((k) => MEDICAL_TRIGGER_KEYWORDS_JS.has(k)) && isMedicalMerchantJs(merchant);
      if (posKws.some((k) => merchantLower.includes(k)) || medicalFallback) {
        if (startHour != null && endHour != null && hour != null && !(hour >= startHour && hour < endHour)) {
          return [0, 0, label, true];
        }
        return [percent, cap, label, false];
      }
    }
    return [defaultPercent, defaultCap, "", false];
  }

  function hasRateTableLabel(rateTableJson, label) {
    if (!rateTableJson || !label) return false;
    let rows;
    try {
      rows = JSON.parse(rateTableJson);
    } catch (e) {
      return false;
    }
    if (!Array.isArray(rows)) return false;
    return rows.some((entry) => {
      if (!Array.isArray(entry) || !entry.length) return false;
      const rawKeywords = String(entry[0]);
      const colonIdx = rawKeywords.indexOf(":");
      const entryLabel = colonIdx >= 0 ? rawKeywords.slice(0, colonIdx) : rawKeywords;
      return entryLabel === label;
    });
  }

  function rateTableEntryByLabel(rateTableJson, label, defaultPercent, defaultCap, hour) {
    if (!rateTableJson || !label) return [defaultPercent, defaultCap, false];
    let rows;
    try {
      rows = JSON.parse(rateTableJson);
    } catch (e) {
      return [defaultPercent, defaultCap, false];
    }
    if (!Array.isArray(rows)) return [defaultPercent, defaultCap, false];
    for (const entry of rows) {
      if (!Array.isArray(entry) || entry.length < 2 || entry.length > 8) continue;
      const rawKeywords = String(entry[0]);
      const colonIdx = rawKeywords.indexOf(":");
      const entryLabel = colonIdx >= 0 ? rawKeywords.slice(0, colonIdx) : rawKeywords;
      if (entryLabel === label) {
        const cap = entry.length >= 3 ? entry[2] : defaultCap;
        const startHour = entry.length >= 7 ? entry[6] : null;
        const endHour = entry.length >= 8 ? entry[7] : null;
        if (startHour != null && endHour != null && hour != null && !(hour >= startHour && hour < endHour)) {
          return [0, 0, true];
        }
        return [entry[1], cap, false];
      }
    }
    return [defaultPercent, defaultCap, false];
  }

  function updateUseChangePreview() {
    if (!usingBenefit) return;
    const amount = document.getElementById("use-value").value;
    const preview = document.getElementById("use-change-preview");
    if (usingBenefit.calc_mode === "change_under_1000") {
      const doubled = document.getElementById("use-doubled").checked;
      if (!amount) { preview.style.display = "none"; return; }
      preview.style.display = "block";
      preview.textContent = Number(amount) < 5000
        ? "건당 5,000원 미만은 적립되지 않습니다."
        : `잔돈 적립 예상: ${fmt(computeChangeEarned(amount, doubled))}원${doubled ? " (2배 적용)" : ""}`;
      return;
    }
    if (usingBenefit.calc_mode === "percent_discount") {
      if (!amount) { preview.style.display = "none"; return; }
      const manualCategory = document.getElementById("use-category").value;
      let percent, cap, label;
      if (manualCategory) {
        [percent, cap] = rateTableEntryByLabel(usingBenefit.rate_table, manualCategory, usingBenefit.discount_percent, usingBenefit.per_txn_cap);
        label = manualCategory;
      } else {
        const merchant = document.getElementById("use-merchant").value.trim();
        [percent, cap, label] = matchRateTable(merchant, usingBenefit.rate_table, usingBenefit.discount_percent, usingBenefit.per_txn_cap);
      }
      const earned = computePercentDiscount(amount, percent, cap);
      preview.style.display = "block";
      preview.textContent = `할인 예상: ${fmt(earned)}원 (${label ? label + " " : ""}${percent}%${cap ? `, ${fmt(cap)}원까지만 적용` : ""})`;
      return;
    }
    preview.style.display = "none";
  }

  function openUseModal(benefit) {
    usingBenefit = benefit;
    const isChange = benefit.calc_mode === "change_under_1000";
    const isPercent = benefit.calc_mode === "percent_discount";
    document.getElementById("use-modal-title").textContent = isChange
      ? "잔돈 적립 기록"
      : (isPercent ? "할인 받은 결제 기록" : "혜택 사용 기록");
    document.getElementById("use-value-label").firstChild.textContent =
      (isChange || isPercent) ? "결제 금액 (원) " : (benefit.limit_type === "count" ? "사용 횟수 (회) " : "사용 금액 (원) ");
    document.getElementById("use-value").value = !isChange && !isPercent && benefit.limit_type === "count" ? 1 : "";
    document.getElementById("use-merchant-row").style.display = (isChange || isPercent) ? "flex" : "none";
    document.getElementById("use-doubled-row").style.display = (isChange && !benefit.always_doubled) ? "flex" : "none";
    document.getElementById("use-merchant").value = "";
    document.getElementById("use-doubled").checked = !!benefit.always_doubled;
    document.getElementById("use-change-preview").style.display = "none";
    document.getElementById("use-date").value = new Date().toISOString().slice(0, 10);
    document.getElementById("use-memo").value = "";
    const useCategoryRow = document.getElementById("use-category-row");
    const useCategorySelect = document.getElementById("use-category");
    if (isPercent && benefit.category_usage && benefit.category_usage.length) {
      useCategoryRow.style.display = "flex";
      useCategorySelect.innerHTML = `<option value="">자동인식(가맹점명 기준)</option>` +
        benefit.category_usage.map((c) => `<option value="${escapeHtml(c.label)}">${escapeHtml(c.label)}</option>`).join("");
    } else {
      useCategoryRow.style.display = "none";
      useCategorySelect.innerHTML = `<option value="">자동인식(가맹점명 기준)</option>`;
    }
    useModal.classList.add("open");
  }
  document.getElementById("use-value").addEventListener("input", updateUseChangePreview);
  document.getElementById("use-doubled").addEventListener("change", updateUseChangePreview);
  document.getElementById("use-merchant").addEventListener("input", updateUseChangePreview);
  document.getElementById("use-category").addEventListener("change", updateUseChangePreview);
  document.getElementById("use-cancel").addEventListener("click", () => useModal.classList.remove("open"));
  document.getElementById("use-save").addEventListener("click", async () => {
    const payload = {
      used_value: document.getElementById("use-value").value,
      used_at: document.getElementById("use-date").value,
      memo: document.getElementById("use-memo").value.trim(),
    };
    if (usingBenefit.calc_mode === "change_under_1000" || usingBenefit.calc_mode === "percent_discount") {
      payload.merchant = document.getElementById("use-merchant").value.trim();
    }
    if (usingBenefit.calc_mode === "percent_discount") {
      payload.category = document.getElementById("use-category").value;
    }
    if (usingBenefit.calc_mode === "change_under_1000") {
      payload.doubled = document.getElementById("use-doubled").checked;
    }
    if (!payload.used_value || Number(payload.used_value) <= 0) {
      alert("사용 금액(또는 횟수)을 입력하세요.");
      return;
    }
    state = await api(`/api/benefits/${usingBenefit.id}/use`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    useModal.classList.remove("open");
    render();
  });

  // ---- 받은 알림 -> 혜택 배정 모달 ----
  const assignModal = document.getElementById("assign-modal");
  const assignCardSelect = document.getElementById("assign-card");
  const assignBenefitSelect = document.getElementById("assign-benefit");
  let assigningItem = null;
  // 배정 모달은 "이 알림이 실제 결제된 달"(occurred_at) 기준 한도/잔여를 보여줘야
  // 정확하다 - 상단 월 선택 바나 "진짜 오늘"이 아니라, 알림마다 결제 달이 다
  // 다를 수 있으니 모달을 열 때마다 그 알림의 달로 따로 불러온 카드 목록.
  let assignModalCards = [];

  async function fetchStateForMonth(yearMonth) {
    const url = yearMonth ? `/api/state?month=${encodeURIComponent(yearMonth)}` : "/api/state";
    const res = await fetch(url);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "request failed");
    return data;
  }

  function itemYearMonth(item) {
    const oa = item && item.occurred_at;
    return oa && oa.length >= 7 ? oa.slice(0, 7) : null;
  }

  function fillAssignBenefitOptions(cardId, preselectBenefitId) {
    const card = assignModalCards.find((c) => c.id == cardId);
    const benefits = card ? card.benefits : [];
    const placeholder = benefits.length
      ? `<option value="">해당 없음</option>`
      : `<option value="">등록된 혜택이 없습니다</option>`;
    assignBenefitSelect.innerHTML = placeholder + benefits.map((b) => {
      const unit = b.limit_type === "count" ? "회" : "원";
      const tag = b.unlimited ? "" : ` (잔여 ${fmt(b.remaining)}${unit})`;
      return `<option value="${b.id}">${escapeHtml(shortBenefitName(b.name))}${tag}</option>`;
    }).join("");
    assignBenefitSelect.value = preselectBenefitId || "";
  }

  function currentAssignBenefit() {
    const card = assignModalCards.find((c) => c.id == assignCardSelect.value);
    if (!card) return null;
    return card.benefits.find((b) => b.id == assignBenefitSelect.value) || null;
  }

  function updateAssignChangeUI() {
    const benefit = currentAssignBenefit();
    const isChange = !!benefit && benefit.calc_mode === "change_under_1000";
    const isPercent = !!benefit && benefit.calc_mode === "percent_discount";
    document.getElementById("assign-amount-label").firstChild.textContent = (isChange || isPercent) ? "결제 금액 " : "금액 ";
    document.getElementById("assign-doubled-row").style.display = (isChange && !benefit.always_doubled) ? "flex" : "none";
    if (isChange && benefit.always_doubled) document.getElementById("assign-doubled").checked = true;

    const categoryRow = document.getElementById("assign-category-row");
    const categorySelect = document.getElementById("assign-category");
    if (isPercent && benefit.category_usage && benefit.category_usage.length) {
      categoryRow.style.display = "flex";
      const existingValue = categorySelect.value;
      categorySelect.innerHTML = `<option value="">자동인식(가맹점명 기준)</option>` +
        benefit.category_usage.map((c) => `<option value="${escapeHtml(c.label)}">${escapeHtml(c.label)}</option>`).join("");
      categorySelect.value = existingValue;
    } else {
      categoryRow.style.display = "none";
      categorySelect.innerHTML = `<option value="">자동인식(가맹점명 기준)</option>`;
    }

    const preview = document.getElementById("assign-change-preview");
    const amount = document.getElementById("assign-amount").value;
    // 혜택의 "이번달 잔여한도"(overall)는 limit_type이 "count"(횟수 한도)일 땐
    // 금액이 아니라 횟수라서 원 단위 적립액과 비교할 수 없다 - 그럴 땐 clamp 생략.
    const overallRemaining = benefit && benefit.limit_type !== "count" && benefit.remaining != null
      ? Math.max(0, benefit.remaining)
      : null;
    if (isChange && amount) {
      const doubled = document.getElementById("assign-doubled").checked;
      preview.style.display = "block";
      if (Number(amount) < 5000) {
        preview.textContent = "건당 5,000원 미만은 적립되지 않습니다.";
      } else {
        let earned = computeChangeEarned(amount, doubled);
        let note = doubled ? " (2배 적용)" : "";
        if (overallRemaining != null && earned > overallRemaining) {
          earned = overallRemaining;
          note += ` (이번달 잔여한도 ${fmt(overallRemaining)}원이라 거기까지만 적립됩니다)`;
        }
        preview.textContent = `잔돈 적립 예상: ${fmt(earned)}원${note}`;
      }
      return;
    }
    if (isPercent && amount) {
      const manualCategory = categorySelect.value;
      const occurredAt = (assigningItem && assigningItem.occurred_at) || "";
      const hour = occurredAt.length >= 13 ? Number(occurredAt.slice(11, 13)) : null;
      if (benefit.start_hour !== null && benefit.start_hour !== undefined
          && benefit.end_hour !== null && benefit.end_hour !== undefined
          && hour !== null && !(benefit.start_hour <= hour && hour < benefit.end_hour)) {
        preview.style.display = "block";
        preview.textContent = `할인 예상: 0원 (이 혜택은 ${benefit.start_hour}시~${benefit.end_hour}시 결제만 대상)`;
        return;
      }
      let percent, cap, label, timeBlocked;
      if (manualCategory) {
        [percent, cap, timeBlocked] = rateTableEntryByLabel(benefit.rate_table, manualCategory, benefit.discount_percent, benefit.per_txn_cap, hour);
        label = manualCategory;
      } else {
        const merchant = (assigningItem && assigningItem.merchant) || "";
        [percent, cap, label, timeBlocked] = matchRateTable(merchant, benefit.rate_table, benefit.discount_percent, benefit.per_txn_cap, hour);
        // ANTHROPIC/PayPal처럼 가맹점명만 봐서는 "해외" 키워드가 전혀 안
        // 걸리는 해외 결제는, 서버가 이미 is_foreign으로 확실히 판단해준
        // 걸 받아서(서버와 같은 로직 - serialize_inbox의 is_foreign_merchant)
        // "해외" 업종으로 한 번 더 찾아본다 - 안 그러면 미리보기에 업종
        // 이름이 안 붙고 금액만 맞게 나와서(우연히 기본 할인율과 같을 때)
        // 뭘로 적립된 건지 전혀 안 보였다.
        if (!label && assigningItem && assigningItem.is_foreign && hasRateTableLabel(benefit.rate_table, "해외")) {
          const [fp, fc, ft] = rateTableEntryByLabel(benefit.rate_table, "해외", benefit.discount_percent, benefit.per_txn_cap, hour);
          percent = fp;
          cap = fc;
          label = "해외";
          timeBlocked = ft;
        }
        // "잡화:다이소"처럼 매장 할인 키워드가 온라인몰 결제에도 그대로
        // 걸리는데, 신한 Discount Plan+의 "잡화" 10%는 오프라인 전용이라
        // 온라인은 완전히 0%(해당없음) - 혜택의 기본 할인율로 보내면
        // "잡화 10%" 대신 엉뚱하게 그 기본 할인율(예: 5%)로 떨어져서 실제
        // 화면에서 틀리게 보였음. 서버와 똑같이 완전히 0으로 보낸다.
        if (label === "잡화" && assigningItem && assigningItem.is_online) {
          percent = 0;
          cap = 0;
          label = "";
          timeBlocked = false;
        }
      }
      if (timeBlocked) {
        preview.style.display = "block";
        preview.textContent = `할인 예상: 0원 (${label ? label + " " : ""}할인 적용 시간대가 아님)`;
        return;
      }
      // Plan Day(매월 1일, Time Plan·Daily Plan 각각 그날 첫 거래 1건 2배 -
      // 해외 영역 제외). 그날 이미 적용됐는지까지는 미리보기에서 확인 안
      // 하고(실제 적용 여부는 기록 시 서버가 최종 확정), 조건만 맞으면
      // "가능"으로 보여준다 - 다른 한도 조건들도 이 미리보기에선 다 그렇게
      // 안내만 하고 최종 확정은 기록할 때 서버에서 함.
      let planDayNote = "";
      if (benefit.plan_day_double && label && label !== "해외" && occurredAt.slice(8, 10) === "01") {
        percent *= 2;
        planDayNote = " · Plan Day 2배 가능(그날 해당 혜택 첫 결제가 아니면 기록 시 정상 적용)";
      }
      let earned = computePercentDiscount(amount, percent, cap);
      let note = "";
      // 업종별 월 적립한도(이미 이번달 그 업종에서 얼마 적립했는지)가 있으면
      // 건당 cap보다 이게 먼저 걸릴 수 있다 - 둘 다 확인해서 더 낮은 쪽을 적용.
      const catUsage = label && benefit.category_usage
        ? benefit.category_usage.find((c) => c.label === label)
        : null;
      const catRemaining = (catUsage && catUsage.monthly_point_cap)
        ? Math.max(0, catUsage.monthly_point_cap - (catUsage.month_earned || 0))
        : null;
      const caps = [catRemaining, overallRemaining].filter((v) => v != null);
      if (caps.length) {
        const binding = Math.min(...caps);
        if (earned > binding) {
          earned = binding;
          note = (catRemaining != null && catRemaining === binding)
            ? `, 이번달 ${label} 적립한도 ${fmt(catUsage.monthly_point_cap)}원 중 ${fmt(catUsage.month_earned || 0)}원 이미 적립돼서 ${fmt(binding)}원까지만`
            : `, 이번달 잔여한도 ${fmt(binding)}원이라 거기까지만`;
        }
      }
      preview.style.display = "block";
      preview.textContent = `할인 예상: ${fmt(earned)}원 (${label ? label + " " : ""}${percent}%${cap ? `, ${fmt(cap)}원까지만 적용` : ""}${note})${planDayNote}`;
      return;
    }
    preview.style.display = "none";
  }

  async function openAssignModal(item) {
    if (!state.cards.length) {
      alert("먼저 카드와 혜택을 등록해주세요.");
      return;
    }
    // "혜택 선택"은 이제 알림 모달 안에서 눌리는데, 그 알림 모달이 열린
    // 채로 이 모달을 또 열면 같은 z-index라 먼저 열려있던 알림 모달에
    // 가려져서 뒤에서 조용히 열리기만 하고 화면엔 아무 반응이 없었다
    // (혜택 선택 버튼이 안 먹히는 것처럼 보였던 원인). 먼저 닫아준다.
    alertsModal.classList.remove("open");
    assigningItem = item;
    document.getElementById("assign-raw-text").textContent = item.raw_text;
    // "어떤 혜택에 쓴 결제인가요?"는 진짜 카드 결제 알림에나 맞는 질문이다.
    // 대출 상환처럼 계좌에서 바로 빠져나가는 알림(자동매칭이 실패해서
    // 여기까지 온 것들)에도 매번 똑같이 떠서, 카드 결제가 아닌 게 뻔히
    // 보이는 알림에도 앵무새처럼 같은 질문을 반복한다는 지적을 받았다.
    // 계좌 알림 특유의 단어가 있으면 그 알림에 맞는 질문으로 바꾼다.
    const looksLikeAccountAlert = /통장|계좌|출금|잔액/.test(`${item.merchant || ""} ${item.raw_text || ""}`);
    document.getElementById("assign-modal-title").textContent = looksLikeAccountAlert
      ? "카드 결제가 아닐 수도 있는 알림입니다 - 어떻게 처리할까요?"
      : "어떤 혜택에 쓴 결제인가요?";
    // "업종 직접 선택"은 모달을 열 때마다 "자동인식"으로 초기화한다 - 안
    // 그러면 이전에 다른 알림에서 수동으로 고른 업종이 그대로 남아있어서,
    // 이번 알림은 가맹점명으로 충분히 자동인식 가능한데도 엉뚱한 업종으로
    // 조용히 덮어써버리는 문제가 있었다(예: 아성다이소가 자동으로 "잡화"로
    // 잡혀야 하는데, 직전에 다른 건에서 "쇼핑"을 골라놨던 게 그대로 남음).
    document.getElementById("assign-category").value = "";

    try {
      const monthState = await fetchStateForMonth(itemYearMonth(item));
      assignModalCards = monthState.cards;
    } catch (e) {
      assignModalCards = state.cards;
    }
    if (assigningItem !== item) return; // 로딩 중에 다른 알림을 열었으면 무시

    assignCardSelect.innerHTML = assignModalCards
      .map((c) => `<option value="${c.id}">${escapeHtml(shortCardName(c.name))}</option>`)
      .join("");
    const preselectCardId = item.matched_card_id || assignModalCards[0].id;
    assignCardSelect.value = preselectCardId;
    fillAssignBenefitOptions(preselectCardId, item.matched_benefit_id);

    document.getElementById("assign-amount").value = item.amount != null ? item.amount : "";
    document.getElementById("assign-doubled").checked = !!item.matched_benefit_doubled;
    document.getElementById("assign-date").value = (item.occurred_at || "").slice(0, 10) || new Date().toISOString().slice(0, 10);
    updateAssignChangeUI();
    assignModal.classList.add("open");
  }

  assignCardSelect.addEventListener("change", () => {
    fillAssignBenefitOptions(assignCardSelect.value);
    updateAssignChangeUI();
  });
  assignBenefitSelect.addEventListener("change", updateAssignChangeUI);
  document.getElementById("assign-amount").addEventListener("input", updateAssignChangeUI);
  document.getElementById("assign-doubled").addEventListener("change", updateAssignChangeUI);
  document.getElementById("assign-category").addEventListener("change", updateAssignChangeUI);

  // 알림 목록(alertsModal)에서 항목 하나를 열면 openAssignModal이 그
  // 목록 모달을 뒤로 숨겨놨었다(z-index 때문에 안 그러면 이 모달이 안
  // 보였음) - 그런데 여기 네 버튼 전부 닫을 때 그 목록 모달을 다시 안
  // 열어줘서, 큐를 하나씩 처리하려고 들어왔다가 아무 것도 안 바뀐
  // "닫기"만 눌러도 큐 전체가 사라지고 메인 화면으로 튕겨나갔다. 넷 다
  // 이 모달만 닫고 목록 모달로 돌아간다.
  function closeAssignModalBackToList() {
    assignModal.classList.remove("open");
    alertsModal.classList.add("open");
  }

  document.getElementById("assign-cancel").addEventListener("click", closeAssignModalBackToList);

  document.getElementById("assign-discard").addEventListener("click", async () => {
    if (!confirm("이 알림을 휴지통으로 보낼까요? 휴지통에서 다시 복원할 수 있습니다. (광고 등 결제와 무관한 알림일 때)")) return;
    state = await api(`/api/inbox/${assigningItem.id}`, { method: "DELETE" });
    closeAssignModalBackToList();
    render();
  });

  document.getElementById("assign-no-benefit").addEventListener("click", async () => {
    state = await api(`/api/inbox/${assigningItem.id}/mark-no-benefit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ card_id: assignCardSelect.value || null }),
    });
    closeAssignModalBackToList();
    render();
  });

  document.getElementById("assign-save").addEventListener("click", async () => {
    const benefitId = assignBenefitSelect.value;
    if (!benefitId) { alert("\"혜택\" 항목이 아직 \"해당 없음\"으로 되어있습니다. 이 결제가 어떤 혜택에 해당하는지 위에서 골라야 기록됩니다."); return; }
    const benefit = currentAssignBenefit();
    const payload = {
      benefit_id: benefitId,
      amount: document.getElementById("assign-amount").value,
      used_at: document.getElementById("assign-date").value,
    };
    if (benefit && benefit.calc_mode === "change_under_1000") {
      payload.merchant = assigningItem.merchant || "";
      payload.doubled = document.getElementById("assign-doubled").checked;
    }
    if (benefit && benefit.calc_mode === "percent_discount") {
      payload.category = document.getElementById("assign-category").value;
    }
    state = await api(`/api/inbox/${assigningItem.id}/assign`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    closeAssignModalBackToList();
    render();
  });

  // ---- 자동수집(웹훅) 안내 모달 ----
  const webhookModal = document.getElementById("webhook-modal");

  async function loadWebhookInfo() {
    const info = await api("/api/settings/inbox");
    const url = `${location.origin}${info.webhook_path}?token=${info.token}`;
    document.getElementById("webhook-url").value = url;
    document.getElementById("webhook-token").value = info.token;
  }

  document.getElementById("btn-webhook-info").addEventListener("click", async () => {
    await loadWebhookInfo();
    webhookModal.classList.add("open");
  });
  document.getElementById("webhook-close").addEventListener("click", () => webhookModal.classList.remove("open"));
  document.getElementById("webhook-regenerate").addEventListener("click", async () => {
    if (!confirm("토큰을 재발급하면 기존 MacroDroid 설정을 새 주소로 다시 바꿔줘야 합니다. 계속할까요?")) return;
    const info = await api("/api/settings/inbox/regenerate", { method: "POST" });
    const url = `${location.origin}${info.webhook_path}?token=${info.token}`;
    document.getElementById("webhook-url").value = url;
    document.getElementById("webhook-token").value = info.token;
  });

  // ---- 지난/누락 내역 엑셀 업로드 ----
  const importFile = document.getElementById("import-file");
  const importLog = document.getElementById("import-log");

  importFile.addEventListener("change", async () => {
    const file = importFile.files[0];
    if (!file) return;

    const formData = new FormData();
    formData.append("file", file);

    importLog.innerHTML = `<div class="upload-log-item">업로드 중...</div>`;
    let data;
    try {
      const res = await fetch("/api/import/usage", { method: "POST", body: formData });
      data = await res.json();
      if (!res.ok) throw new Error(data.error || "업로드 실패");
    } catch (e) {
      importLog.innerHTML = `<div class="upload-log-item err">${escapeHtml(e.message)}</div>`;
      importFile.value = "";
      return;
    }

    state = data;
    render();

    const r = data.import_result || { mode: "template", added: 0, skipped: [] };
    const summary = r.mode === "statement"
      ? `${r.queued}건이 "받은 결제 알림" 목록에 추가됨 - 아래에서 혜택을 골라주세요`
      : `${r.added}건 추가됨`;
    const lines = [`<div class="upload-log-item">${summary}</div>`];
    r.skipped.forEach((msg) => lines.push(`<div class="upload-log-item err">${escapeHtml(msg)}</div>`));
    importLog.innerHTML = lines.join("");
    importFile.value = "";
  });

  const importImageFile = document.getElementById("import-image-file");
  const importImageLog = document.getElementById("import-image-log");

  importImageFile.addEventListener("change", async () => {
    const files = Array.from(importImageFile.files || []);
    if (!files.length) return;

    // 한 번에 여러 장 고르면 한 장씩 순서대로 처리한다(서버의 OCR 리더가
    // 한 번에 하나씩만 처리하도록 짜여 있어서 동시에 여러 요청을 던지면
    // 꼬일 수 있음) - 한 장 끝날 때마다 로그 줄을 쌓아서 전체 진행상황을
    // 계속 보여준다. 중간에 하나가 실패해도 나머지는 계속 진행한다.
    const lines = [];
    const renderLog = () => { importImageLog.innerHTML = lines.join(""); };

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const prefix = files.length > 1 ? `[${i + 1}/${files.length}] ` : "";
      lines.push(`<div class="upload-log-item">${prefix}글자 읽는 중... (처음 한 번은 오래 걸릴 수 있음)</div>`);
      renderLog();

      const formData = new FormData();
      formData.append("file", file);

      let data;
      try {
        const res = await fetch("/api/inbox/from-image", { method: "POST", body: formData });
        data = await res.json();
        if (!res.ok) throw new Error(data.error || "등록 실패");
      } catch (e) {
        lines[lines.length - 1] = `<div class="upload-log-item err">${prefix}${escapeHtml(e.message)}</div>`;
        renderLog();
        continue;
      }

      state = data;
      render();

      // 레이아웃이 카드사/은행 앱마다 완벽하게는 못 읽을 수 있어서,
      // 뭘로 읽었는지 바로 보여줘서 틀렸으면 바로 알아챌 수 있게 한다.
      // 한 캡쳐에 "알림톡 도착" 말풍선이 여러 개 있으면(스크롤해서 여러
      // 건을 한 번에 캡쳐한 경우) 서버가 각각 따로 큐에 등록하므로, 그만큼
      // 로그 줄도 각각 따로 보여준다(하나만 보여주면 나머지 건이 실제로는
      // 등록됐는데도 안 올라간 것처럼 보일 수 있음).
      const previewList = data.ocr_previews && data.ocr_previews.length ? data.ocr_previews : [data.ocr_preview || {}];
      const previewLine = (p, idx) => {
        const bubblePrefix = previewList.length > 1 ? `(말풍선 ${idx + 1}/${previewList.length}) ` : "";
        return `<div class="upload-log-item">${prefix}${bubblePrefix}` +
          `읽은 내용: ${p.amount != null ? fmt(p.amount) + "원" : "(금액 못 읽음)"}` +
          `${p.merchant ? " · " + escapeHtml(p.merchant) : ""}${p.occurred_at ? " · " + escapeHtml(shortDate(p.occurred_at)) : ""}` +
          `${p.last4 ? " · 카드뒷자리 " + escapeHtml(p.last4) : " · (카드뒷자리 못 읽음)"} ` +
          `- 큐에 등록됨</div>`;
      };
      lines[lines.length - 1] = previewList.map(previewLine).join("");
      renderLog();
    }

    if (files.length > 1) {
      lines.push(`<div class="upload-log-item">총 ${files.length}장 처리 완료 - 아래 "받은 결제 알림"에서 확인하세요.</div>`);
      renderLog();
    }
    importImageFile.value = "";
  });

  [cardModal, benefitModal, useModal, assignModal, webhookModal, perfModal, loanModal, loanPaymentModal, recurringModal].forEach((modal) => {
    modal.addEventListener("click", (e) => {
      if (e.target === modal) modal.classList.remove("open");
    });
  });

  async function init() {
    state = await api("/api/state");
    render();
  }
  init();
})();
