(function () {
  "use strict";
  const COLOR = { pattern: "#338ced", neutral: "#8a8a8a", grid: "#2e2f33", text: "#9c9c9c" };
  const TF_ORDER = ["day", "min60", "min1"];
  const UNIT = { day: "일", min60: "시간", min1: "분" };
  let tf = "day";
  let status = null;
  let results = null;
  let selectedId = null;
  let seg = "oos";
  let charts = [];
  let lastAnalyzeRunning = false;
  let lastCollectRunning = false;

  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const pct = (v, d = 2) => (v === undefined || v === null || isNaN(v) ? "-" : (v > 0 ? "+" : "") + v.toFixed(d) + "%");
  const pv = (v) => (v === undefined || v === null ? "-" : v < 0.001 ? "<0.001" : v.toFixed(3));
  const num = (v) => (v === undefined || v === null ? "-" : Number(v).toLocaleString("ko-KR"));

  Chart.defaults.color = COLOR.text;
  Chart.defaults.borderColor = COLOR.grid;
  Chart.defaults.font.family = '"Malgun Gothic", "Apple SD Gothic Neo", system-ui, sans-serif';

  async function api(url, body) {
    const opt = body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
    const r = await fetch(url, opt);
    return r.json();
  }

  // ------------------------------------------------------------ 탭
  document.querySelectorAll(".tab").forEach((b) =>
    b.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("active", x === b));
      document.querySelectorAll(".panel").forEach((p) => p.classList.toggle("active", p.id === "tab-" + b.dataset.tab));
      if (b.dataset.tab === "settings") loadSettings();
    })
  );

  // ------------------------------------------------------------ 상태
  async function refreshStatus() {
    try {
      status = await api("/api/status");
    } catch (e) {
      $("#collect-status").textContent = "서버와 연결이 끊겼습니다. 검은 창이 켜져 있는지 확인해 주세요.";
      return;
    }
    const c = status.collect;
    if (c.running) {
      const ratio = c.total ? c.done / c.total : 0;
      $("#collect-status").innerHTML = `<span>시세 수집 중 ${c.done}/${c.total}</span>
        <span class="bar"><i style="width:${(ratio * 100).toFixed(1)}%"></i></span>
        <span>${esc(c.current || "")}</span>${c.eta_min !== undefined ? `<span>남은 시간 약 ${c.eta_min}분</span>` : ""}`;
    } else if (c.phase === "완료") {
      $("#collect-status").textContent = "시세 수집 완료 (다음 실행 때 새로 생긴 분량만 추가)";
    } else if (c.phase === "실패") {
      $("#collect-status").textContent = "시세 수집 실패: " + c.last_error;
    } else {
      $("#collect-status").textContent = "";
    }
    const a = status.analyze;
    if (a.running) {
      $("#analyze-status").innerHTML = `<span>분석 중 (${esc(status.timeframes[a.tf] || a.tf)}) ${a.done}/${a.total} 패턴</span>
        <span class="bar"><i style="width:${a.total ? ((a.done / a.total) * 100).toFixed(1) : 0}%"></i></span>`;
    } else if (a.phase === "실패") {
      $("#analyze-status").textContent = "분석 실패: " + a.error;
    } else {
      $("#analyze-status").textContent = "";
    }
    renderTfSelect();
    renderData();
    if ((lastAnalyzeRunning && !a.running) || (lastCollectRunning && !c.running) || results === null) loadResults();
    lastAnalyzeRunning = a.running;
    lastCollectRunning = c.running;
  }

  function renderTfSelect() {
    const box = $("#tf-select");
    box.innerHTML = "";
    TF_ORDER.forEach((k) => {
      const b = document.createElement("button");
      b.textContent = status.timeframes[k];
      b.className = k === tf ? "active" : "";
      b.disabled = !status.data[k];
      b.onclick = () => { tf = k; selectedId = null; renderTfSelect(); loadResults(); };
      box.appendChild(b);
    });
  }

  function renderData() {
    const tb = $("#data-table tbody");
    tb.innerHTML = TF_ORDER.map((k) => {
      const d = status.data[k];
      return `<tr><td class="left">${status.timeframes[k]}</td><td>${d ? num(d.markets) : "-"}</td>
        <td>${d ? num(d.rows) : "-"}</td><td>${d ? d.from + " ~ " + d.to : "아직 없음"}</td></tr>`;
    }).join("");
  }

  // ------------------------------------------------------------ 결과
  async function loadResults() {
    results = await api("/api/results?tf=" + tf);
    renderSummary();
    renderTable();
    if (selectedId) showDetail(selectedId);
  }

  function renderSummary() {
    const box = $("#summary");
    if (!results || !results.meta) {
      const busy = status && (status.collect.running || status.analyze.running);
      box.innerHTML = `<div class="empty">${busy ? "시세를 받거나 분석하는 중입니다. 끝나면 자동으로 결과가 나옵니다." : "아직 분석 결과가 없습니다. \"이 단위 다시 분석\"을 눌러 주세요."}</div>`;
      $("#detail").classList.add("hidden");
      return;
    }
    const m = results.meta;
    let verdict;
    if (m.oos_pass === 0) {
      verdict = "수수료를 빼고도 무작위 매매보다 꾸준히 나은 패턴은 찾지 못했습니다.";
    } else if (m.oos_pass <= m.oos_chance * 2) {
      verdict = `뒤 구간까지 통과한 패턴이 ${m.oos_pass}개 있지만, 우연으로도 약 ${m.oos_chance}개는 통과할 수 있는 수준이라 확실하다고 보기 어렵습니다.`;
    } else {
      verdict = `${m.oos_pass}개 패턴이 앞·뒤 구간 모두에서 무작위 매매보다 나았습니다 (우연 기대치 약 ${m.oos_chance}개). 아래 표에서 초록색 "통과"를 눌러 차트를 확인하세요.`;
    }
    const d = (t) => new Date(t * 1000).toISOString().slice(0, 10);
    box.innerHTML = `<div class="verdict">${esc(verdict)}</div>
      <div class="funnel">
        <div class="stat"><div class="v">${m.tested}</div><div class="l">시험한 패턴 (거래 ${m.min_trades_is}회 이상)</div><div class="c">전체 ${m.patterns}개 중</div></div>
        <div class="stat"><div class="v">${m.is_pass}</div><div class="l">앞 구간 통과</div><div class="c">우연 기대치 약 ${m.is_chance}개</div></div>
        <div class="stat"><div class="v">${m.oos_pass}</div><div class="l">뒤 구간까지 최종 통과</div><div class="c">우연 기대치 약 ${m.oos_chance}개</div></div>
      </div>
      <div class="meta">
        ${esc(m.tf_label)} · 코인 ${m.markets}개 · 앞 구간 ${d(m.from_ts)} ~ ${d(m.cut_ts)} · 뒤 구간 ${d(m.cut_ts)} ~ ${d(m.to_ts)}<br>
        비용: 수수료 ${m.fee_pct}% + 슬리피지 ${m.slippage_pct}% (매수·매도 각각) · 무작위 매매 ${num(m.n_random)}회와 비교 · 통과 기준 p값 ≤ ${m.p_limit} · 분석 시각 ${esc(m.analyzed_at)}
      </div>`;
  }

  function sortedRows() {
    const rows = results.rows.slice();
    const key = (r) => (r.oos_pass ? 0 : r.is_pass ? 1 : 2);
    rows.sort((a, b) => key(a) - key(b) || (a.oos ? a.oos.p : 1) - (b.oos ? b.oos.p : 1) || (a.is.p ?? 1) - (b.is.p ?? 1));
    return rows;
  }

  function renderTable() {
    const tb = $("#result-table tbody");
    if (!results || !results.rows) { tb.innerHTML = ""; return; }
    const only = $("#only-pass").checked;
    const unit = UNIT[tf];
    const cell = (r) => r && r.n
      ? `<td>${num(r.n)}</td><td class="${r.mean > 0 ? "pos" : "neg"}">${pct(r.mean)}</td><td class="dim">${pct(r.rand_mean)}</td><td>${pv(r.p)}</td>`
      : `<td class="dim">-</td><td class="dim">-</td><td class="dim">-</td><td class="dim">-</td>`;
    tb.innerHTML = sortedRows().filter((r) => !only || r.is_pass).map((r) => {
      const badge = r.oos_pass ? '<span class="badge pass">통과</span>'
        : r.is_pass ? '<span class="badge half">앞만 통과</span>' : '<span class="badge fail">탈락</span>';
      return `<tr data-id="${esc(r.id)}" class="${r.id === selectedId ? "sel" : ""}"><td>${badge}</td>
        <td class="desc">${esc(r.desc)}</td><td>${r.hold}${unit}</td>${cell(r.is)}${cell(r.oos)}</tr>`;
    }).join("");
    tb.querySelectorAll("tr").forEach((tr) => tr.addEventListener("click", () => showDetail(tr.dataset.id)));
  }
  $("#only-pass").addEventListener("change", renderTable);

  // ------------------------------------------------------------ 상세 (차트)
  let detailData = null;
  async function showDetail(id) {
    selectedId = id;
    document.querySelectorAll("#result-table tbody tr").forEach((tr) => tr.classList.toggle("sel", tr.dataset.id === id));
    const box = $("#detail");
    box.classList.remove("hidden");
    box.innerHTML = '<div class="empty">차트 계산 중...</div>';
    detailData = await api(`/api/detail?tf=${tf}&id=${encodeURIComponent(id)}`);
    if (detailData.error) { box.innerHTML = `<div class="empty">${esc(detailData.error)}</div>`; return; }
    if (!(detailData.oos && detailData.oos.n)) seg = "is";
    renderDetail();
    box.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function renderDetail() {
    const d = detailData;
    const s = d[seg];
    const unit = UNIT[tf];
    charts.forEach((c) => c.destroy());
    charts = [];
    const box = $("#detail");
    const segBtns = ["is", "oos"].map((k) =>
      `<button class="${k === seg ? "active" : ""}" data-seg="${k}" ${d[k] && d[k].n ? "" : "disabled"}>${k === "is" ? "앞 구간" : "뒤 구간 (검증)"}</button>`).join("");
    if (!s || !s.n) {
      box.innerHTML = `<div class="detail-head"><div class="t">${esc(d.desc)} · ${d.hold}${unit} 보유</div><div class="seg">${segBtns}</div></div>
        <div class="empty">이 구간에는 거래가 없습니다.</div>`;
      bindSeg();
      return;
    }
    box.innerHTML = `
      <div class="detail-head">
        <div><div class="t">${esc(d.desc)} · ${d.hold}${unit} 보유</div>
          <div class="note">거래 ${num(s.n)}회 · 평균 순수익 ${pct(s.mean, 3)} (무작위 ${pct(s.rand_mean, 3)}) · 승률 ${s.win.toFixed(1)}% · p값 ${pv(s.p)}</div></div>
        <div class="seg">${segBtns}</div>
      </div>
      <div class="charts">
        <div class="chart-box">
          <h3>누적 순수익 (거래마다 같은 금액 투자 가정)</h3>
          <p class="note">파란 선이 회색 띠보다 위에 있을수록 무작위 매매보다 낫다는 뜻입니다.</p>
          <div class="legend"><span><i style="background:${COLOR.pattern}"></i>패턴</span>
            <span><i style="background:${COLOR.neutral}"></i>무작위 매매 (중앙값)</span>
            <span><i class="band" style="background:${COLOR.neutral}"></i>무작위 매매 90% 범위</span></div>
          <div class="chart-wrap"><canvas id="c-curve"></canvas></div>
        </div>
        <div class="chart-box">
          <h3>무작위 매매 1,000회의 평균 순수익 분포</h3>
          <p class="note">회색 막대 = 무작위 매매 결과들. 파란 선(패턴)이 오른쪽 끝에 있을수록 우연이 아닐 가능성이 큽니다.</p>
          <div class="legend"><span><i style="background:${COLOR.pattern}"></i>패턴 평균 ${pct(s.mean, 3)}</span>
            <span><i class="band" style="background:${COLOR.neutral}"></i>무작위 매매 횟수</span></div>
          <div class="chart-wrap"><canvas id="c-hist"></canvas></div>
        </div>
      </div>
      <div class="per-wrap">
        <table class="small"><thead><tr><th class="left">코인</th><th>거래</th><th>평균 순수익</th></tr></thead>
        <tbody>${s.per.map((p) => `<tr><td class="left">${esc(p.market)}</td><td>${num(p.n)}</td><td class="${p.mean > 0 ? "pos" : "neg"}">${pct(p.mean)}</td></tr>`).join("")}</tbody></table>
      </div>`;
    bindSeg();
    drawCurve(s);
    drawHist(s);
  }

  function bindSeg() {
    document.querySelectorAll("#detail .seg button").forEach((b) => (b.onclick = () => { seg = b.dataset.seg; renderDetail(); }));
  }

  function drawCurve(s) {
    const pts = (arr) => s.x.map((x, i) => ({ x, y: arr[i] }));
    charts.push(new Chart($("#c-curve"), {
      type: "line",
      data: {
        datasets: [
          { label: "무작위 90% 범위 위", data: pts(s.band_hi), borderWidth: 0, pointRadius: 0, fill: "+1", backgroundColor: "rgba(138,138,138,0.22)" },
          { label: "무작위 90% 범위 아래", data: pts(s.band_lo), borderWidth: 0, pointRadius: 0, fill: false },
          { label: "무작위 매매 (중앙값)", data: pts(s.band_mid), borderColor: COLOR.neutral, borderWidth: 2, borderDash: [5, 4], pointRadius: 0 },
          { label: "패턴", data: pts(s.curve), borderColor: COLOR.pattern, borderWidth: 2, pointRadius: 0, pointHoverRadius: 5 },
        ],
      },
      options: {
        maintainAspectRatio: false, animation: false, parsing: false,
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            filter: (it) => it.datasetIndex !== 1,
            callbacks: {
              title: (it) => `${it[0].parsed.x}번째 거래까지`,
              label: (it) => {
                const names = ["무작위 상위 5%", "", "무작위 중앙값", "패턴"];
                return `${names[it.datasetIndex]}: ${pct(it.parsed.y)}`;
              },
            },
          },
        },
        scales: {
          x: { type: "linear", title: { display: true, text: "거래 순서 (시간순)" }, grid: { display: false } },
          y: { title: { display: true, text: "누적 순수익 (%)" }, ticks: { callback: (v) => v + "%" } },
        },
      },
    }));
  }

  function drawHist(s) {
    const e = s.hist_edges;
    const bars = s.hist_counts.map((c, i) => ({ x: (e[i] + e[i + 1]) / 2, y: c }));
    const width = e[1] - e[0];
    const marker = {
      id: "marker",
      afterDatasetsDraw(chart) {
        const xs = chart.scales.x, ys = chart.scales.y;
        const px = xs.getPixelForValue(s.mean);
        const ctx = chart.ctx;
        ctx.save();
        ctx.strokeStyle = COLOR.pattern;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(px, ys.top);
        ctx.lineTo(px, ys.bottom);
        ctx.stroke();
        ctx.fillStyle = "#efefef";
        ctx.font = "12px sans-serif";
        const label = "패턴";
        const tw = ctx.measureText(label).width;
        ctx.fillText(label, px + 6 + tw > xs.right ? px - tw - 6 : px + 6, ys.top + 12);
        ctx.restore();
      },
    };
    const lo = Math.min(e[0], s.mean), hi = Math.max(e[e.length - 1], s.mean);
    const pad = (hi - lo) * 0.05;
    charts.push(new Chart($("#c-hist"), {
      type: "bar",
      data: { datasets: [{ label: "무작위 매매", data: bars, backgroundColor: "rgba(138,138,138,0.6)", borderRadius: 2,
        barPercentage: 1, categoryPercentage: 1, borderColor: "#222326", borderWidth: 1 }] },
      options: {
        maintainAspectRatio: false, animation: false, parsing: false,
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: {
            title: (it) => { const x = it[0].parsed.x; return `평균 순수익 ${pct(x - width / 2, 3)} ~ ${pct(x + width / 2, 3)}`; },
            label: (it) => `무작위 매매 ${it.parsed.y}회`,
          } },
        },
        scales: {
          x: { type: "linear", min: lo - pad, max: hi + pad, offset: false, title: { display: true, text: "평균 순수익 (%)" },
            grid: { display: false }, ticks: { callback: (v) => Number(v).toFixed(2) + "%" } },
          y: { title: { display: true, text: "횟수" }, beginAtZero: true },
        },
      },
      plugins: [marker],
    }));
  }

  // ------------------------------------------------------------ 버튼
  $("#btn-analyze").addEventListener("click", async () => {
    const r = await api("/api/analyze", { tf });
    if (!r.started) alert("이미 분석이 진행 중입니다. 끝난 뒤 다시 눌러 주세요.");
    refreshStatus();
  });
  $("#btn-collect").addEventListener("click", async () => {
    const r = await api("/api/collect", {});
    if (!r.started) alert("이미 수집이 진행 중입니다.");
    refreshStatus();
  });

  // ------------------------------------------------------------ 설정
  let settings = null;
  async function loadSettings() {
    settings = await api("/api/settings");
    $("#fee").value = settings.fee_pct;
    $("#slip").value = settings.slippage_pct;
    const box = $("#minute-list");
    const list = settings.hour_markets || [];
    if (!list.length) { box.innerHTML = '<span class="note">일봉 수집이 끝나면 상위 20개 코인이 여기 나옵니다.</span>'; return; }
    box.innerHTML = list.map((m) => `<span class="chip ${settings.minute_markets.includes(m) ? "on" : ""}" data-m="${esc(m)}">${esc(m.replace("KRW-", ""))}</span>`).join("");
    box.querySelectorAll(".chip").forEach((c) => c.addEventListener("click", () => c.classList.toggle("on")));
  }
  $("#btn-save").addEventListener("click", async () => {
    const mins = Array.from(document.querySelectorAll("#minute-list .chip.on")).map((c) => c.dataset.m);
    await api("/api/settings", { minute_markets: mins, fee_pct: $("#fee").value, slippage_pct: $("#slip").value });
    const r = await api("/api/collect", {});
    $("#save-msg").textContent = r.started ? " 저장했습니다. 수집을 시작합니다." : " 저장했습니다. (지금 진행 중인 수집이 끝난 뒤 \"지금 새 시세 받기\"를 한 번 더 눌러 주세요)";
    refreshStatus();
  });

  refreshStatus();
  setInterval(refreshStatus, 3000);
})();
