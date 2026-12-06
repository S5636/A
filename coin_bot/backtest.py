# -*- coding: utf-8 -*-
"""패턴 검증 엔진.

검증 방식
1) 데이터를 시간 순서로 앞 70% / 뒤 30%로 나눈다 (코인 전체 공통 기준 시각).
2) 미리 정해둔 패턴 유형 x 파라미터 조합을 하나씩 시험한다.
   - 신호는 봉이 "끝난 뒤" 알 수 있는 정보로만 판단 -> 다음 봉 시가에 매수
   - K봉 보유 후 그 봉 시가에 매도, 보유 중에는 같은 코인에서 새로 사지 않음
   - 매수/매도 각각 수수료 + 슬리피지를 뺀 "순수익"으로 계산
3) "무작위 매매" 1,000번과 비교한다. 무작위 매매 = 패턴이 한 매매 전체를
   (같은 코인, 같은 횟수, 같은 보유기간, 매매 간격 그대로) 통째로 아무 시점으로
   옮긴 것. 모든 코인을 같은 만큼 옮기므로 "여러 코인이 같은 날 몰려서 사는"
   경향도 그대로 남는다 - 이걸 무시하고 매매를 하나하나 흩뿌리면 패턴이 실제보다
   훨씬 좋아 보이는 문제가 생긴다(테스트에서 확인함).
   패턴의 평균 순수익이 그 1,000번 중 몇 번째인지 본다.
   p값 = 무작위가 패턴 이상으로 번 비율. 작을수록 우연이 아닐 가능성이 큼.
4) 앞 구간에서 통과(거래 30회 이상, 평균 순수익 > 0, p <= 0.05)한 패턴만
   뒤 구간에서 다시 같은 기준으로 확인. 둘 다 통과해야 최종 통과.
"""
import json
import os
import sqlite3
import threading
import time
import zlib

import numpy as np
import pandas as pd

import collector

RESULTS_DIR = collector.DATA_DIR
SPLIT = 0.7
N_RANDOM = 1000
P_LIMIT = 0.05
MIN_TRADES_IS = 30
MIN_TRADES_OOS = 20
WARMUP = 100
HOLDS = [1, 3, 6, 12, 24]

STATE = {"running": False, "tf": "", "phase": "", "done": 0, "total": 0, "error": ""}
_lock = threading.Lock()
_cache = {}  # tf -> (데이터, 결과 계산에 쓴 설정)


# ---------------------------------------------------------------- 패턴 정의
def pattern_list():
    pats = []
    for n in [1, 3, 6, 12]:
        for k in [1.5, 2.0, 2.5, 3.0]:
            pats.append({"family": "dip", "n": n, "k": k,
                         "desc": f"최근 {n}봉 동안 평소 변동폭의 {k}배 이상 급락하면 매수 (반등 노림)"})
            pats.append({"family": "surge", "n": n, "k": k,
                         "desc": f"최근 {n}봉 동안 평소 변동폭의 {k}배 이상 급등하면 매수 (추세 따라감)"})
    for n in [20, 50, 100]:
        pats.append({"family": "breakout", "n": n, "desc": f"종가가 직전 {n}봉 최고가를 넘으면 매수 (돌파)"})
    for m in [3, 5]:
        pats.append({"family": "volup", "m": m, "desc": f"거래량이 직전 20봉 평균의 {m}배 이상 + 양봉이면 매수"})
        pats.append({"family": "voldown", "m": m, "desc": f"거래량이 직전 20봉 평균의 {m}배 이상 + 음봉이면 매수"})
    for n in [3, 4, 5]:
        pats.append({"family": "streakdown", "n": n, "desc": f"{n}봉 연속 하락하면 매수 (반등 노림)"})
        pats.append({"family": "streakup", "n": n, "desc": f"{n}봉 연속 상승하면 매수 (추세 따라감)"})
    out = []
    for p in pats:
        for hold in HOLDS:
            q = dict(p, hold=hold)
            q["id"] = "_".join(f"{k}{v}" for k, v in q.items() if k not in ("desc",))
            out.append(q)
    return out


def _signal_key(p):
    return tuple((k, v) for k, v in sorted(p.items()) if k not in ("hold", "desc", "id"))


def _signal(df, p, feats):
    f = p["family"]
    if f in ("dip", "surge"):
        z = feats[("z", p["n"])]
        return (z <= -p["k"]) if f == "dip" else (z >= p["k"])
    if f == "breakout":
        prev_high = df["h"].shift(1).rolling(p["n"], min_periods=p["n"]).max()
        return df["c"] > prev_high
    if f in ("volup", "voldown"):
        spike = df["v"] > p["m"] * feats["vavg"]
        return spike & ((df["c"] > df["o"]) if f == "volup" else (df["c"] < df["o"]))
    if f in ("streakdown", "streakup"):
        st = feats["down_streak"] if f == "streakdown" else feats["up_streak"]
        return st == p["n"]
    raise ValueError(f)


def _features(df):
    feats = {}
    lr = np.log(df["c"]).diff()
    sigma = lr.rolling(WARMUP, min_periods=WARMUP).std()
    for n in [1, 3, 6, 12]:
        feats[("z", n)] = (np.log(df["c"]) - np.log(df["c"].shift(n))) / (sigma * np.sqrt(n))
    feats["vavg"] = df["v"].shift(1).rolling(20, min_periods=20).mean()
    down = (df["c"] < df["c"].shift(1)).astype(int)
    up = (df["c"] > df["c"].shift(1)).astype(int)
    feats["down_streak"] = down.groupby((down == 0).cumsum()).cumsum()
    feats["up_streak"] = up.groupby((up == 0).cumsum()).cumsum()
    return feats


# ---------------------------------------------------------------- 데이터
def load(tf):
    con = sqlite3.connect(collector.DB_PATH, timeout=30)
    try:
        df = pd.read_sql_query("SELECT market, ts, o, h, l, c, v FROM candles WHERE tf=? ORDER BY market, ts",
                               con, params=(tf,))
    finally:
        con.close()
    out = {}
    for m, g in df.groupby("market", sort=True):
        g = g.iloc[:-1].reset_index(drop=True)  # 마지막 봉은 아직 진행 중일 수 있어 제외
        if len(g) >= WARMUP + 50:
            out[m] = g
    return out


class Market:
    def __init__(self, name, df, cut_ts, cost):
        self.name = name
        self.df = df
        self.ts = df["ts"].to_numpy()
        self.open = df["o"].to_numpy()
        self.feats = _features(df)
        self.cut = int(np.searchsorted(self.ts, cut_ts))  # 뒤 구간 시작 인덱스
        self.cost = cost
        self._sig = {}
        self._ret = {}

    def segment(self, seg):
        return (WARMUP, self.cut) if seg == "is" else (max(self.cut, WARMUP), len(self.ts))

    def net_ret(self, hold):
        """R[e] = e봉 시가에 사서 e+hold봉 시가에 팔았을 때 순수익 (없으면 nan)."""
        if hold not in self._ret:
            o = self.open
            r = np.full(len(o), np.nan)
            if len(o) > hold:
                r[:-hold] = (o[hold:] * (1 - self.cost)) / (o[:-hold] * (1 + self.cost)) - 1
            self._ret[hold] = r
        return self._ret[hold]

    def signal(self, p):
        key = _signal_key(p)
        if key not in self._sig:
            s = _signal(self.df, p, self.feats).fillna(False).to_numpy(dtype=bool)
            self._sig[key] = np.flatnonzero(s)
        return self._sig[key]

    def trades(self, p, seg):
        """겹치지 않게 매매: 신호 봉 i -> i+1 시가 매수 -> i+1+hold 시가 매도.
        매수~매도가 모두 그 구간 안에 있어야 함."""
        lo, hi = self.segment(seg)
        hold = p["hold"]
        idx = self.signal(p)
        idx = idx[(idx >= lo) & (idx + 1 + hold < hi)]
        entries = []
        free_from = -1
        for i in idx:
            if i >= free_from:
                entries.append(i + 1)
                free_from = i + hold  # 매도 시점(i+1+hold) 직전 봉 신호부터 다시 가능
        return np.array(entries, dtype=int)

    def random_range(self, hold, seg):
        lo, hi = self.segment(seg)
        return lo + 1, hi - hold  # 매수 봉 e 범위 [lo+1, hi-hold)


def _evaluate(markets, p, seg, keep_detail=False):
    # 패턴+구간마다 고정된 난수 -> 표와 차트의 p값이 항상 같게 나옴
    rng = np.random.default_rng(zlib.crc32(f"{p['id']}|{seg}".encode()))
    hold = p["hold"]
    rets, times, per = [], [], []
    rand_sum = np.zeros(N_RANDOM)
    rand_trades = [] if keep_detail else None
    n_total = 0
    # 모든 코인에 "같은" 이동량을 적용 -> 여러 코인이 같은 날 함께 사는 경향까지 보존
    shift = rng.integers(0, 1 << 30, size=N_RANDOM)
    for mk in markets:
        e = mk.trades(p, seg)
        if len(e) == 0:
            continue
        R = mk.net_ret(hold)
        r = R[e]
        a, b = mk.random_range(hold, seg)
        if b - a < len(e) or b <= a:
            continue
        L = b - a
        ri = a + ((e - a)[None, :] + (shift % L)[:, None]) % L
        rr = R[ri]
        rand_sum += rr.sum(axis=1)
        n_total += len(e)
        rets.append(r)
        if keep_detail:
            times.append(mk.ts[e])
            rand_trades.append((mk.ts[ri], rr))
            per.append({"market": mk.name, "n": int(len(e)), "mean": float(r.mean() * 100)})
    if n_total == 0:
        return {"n": 0}
    allr = np.concatenate(rets)
    mean = float(allr.mean())
    rand_mean = rand_sum / n_total
    p_val = float((np.sum(rand_mean >= mean) + 1) / (N_RANDOM + 1))
    res = {"n": int(n_total), "mean": mean * 100, "win": float((allr > 0).mean() * 100),
           "rand_mean": float(rand_mean.mean() * 100), "p": p_val}
    if keep_detail:
        res["_allr"] = allr
        res["_times"] = np.concatenate(times)
        res["_rand_mean"] = rand_mean
        res["_rand_trades"] = rand_trades
        res["per"] = sorted(per, key=lambda x: -x["n"])
    return res


def _passed(r, min_n):
    return r.get("n", 0) >= min_n and r.get("mean", -1) > 0 and r.get("p", 1) <= P_LIMIT


def _prepare(tf):
    s = collector.load_settings()
    cost = (float(s.get("fee_pct", 0.05)) + float(s.get("slippage_pct", 0.05))) / 100
    data = load(tf)
    if not data:
        raise RuntimeError("분석할 데이터가 아직 없습니다. 수집이 끝난 뒤 다시 실행해 주세요.")
    lo = min(int(d["ts"].iloc[0]) for d in data.values())
    hi = max(int(d["ts"].iloc[-1]) for d in data.values())
    cut_ts = int(lo + (hi - lo) * SPLIT)
    markets = [Market(m, d, cut_ts, cost) for m, d in data.items()]
    return markets, {"cut_ts": cut_ts, "from_ts": lo, "to_ts": hi, "cost_pct": cost * 100,
                     "fee_pct": float(s.get("fee_pct", 0.05)), "slippage_pct": float(s.get("slippage_pct", 0.05))}


def results_path(tf):
    return os.path.join(RESULTS_DIR, f"results_{tf}.json")


def analyze(tf):
    pats = pattern_list()
    STATE.update(phase="데이터 불러오는 중", done=0, total=len(pats))
    markets, meta = _prepare(tf)
    rows = []
    STATE["phase"] = "패턴 시험 중"
    for i, p in enumerate(pats):
        r_is = _evaluate(markets, p, "is")
        row = {"id": p["id"], "desc": p["desc"], "hold": p["hold"], "family": p["family"],
               "is": r_is, "oos": None, "is_pass": _passed(r_is, MIN_TRADES_IS), "oos_pass": False}
        if row["is_pass"]:
            r_oos = _evaluate(markets, p, "oos")
            row["oos"] = r_oos
            row["oos_pass"] = _passed(r_oos, MIN_TRADES_OOS)
        rows.append(row)
        STATE["done"] = i + 1
    tested = sum(1 for r in rows if r["is"].get("n", 0) >= MIN_TRADES_IS)
    n_is = sum(r["is_pass"] for r in rows)
    n_oos = sum(r["oos_pass"] for r in rows)
    meta.update({
        "tf": tf, "tf_label": collector.TIMEFRAMES[tf]["label"], "unit": collector.TIMEFRAMES[tf]["unit"],
        "markets": len(markets), "patterns": len(pats), "tested": tested,
        "is_pass": n_is, "is_chance": round(tested * P_LIMIT, 1),
        "oos_pass": n_oos, "oos_chance": round(n_is * P_LIMIT, 1),
        "analyzed_at": time.strftime("%Y-%m-%d %H:%M"), "n_random": N_RANDOM, "p_limit": P_LIMIT,
        "split": SPLIT, "min_trades_is": MIN_TRADES_IS, "min_trades_oos": MIN_TRADES_OOS,
    })
    out = {"meta": meta, "rows": rows}
    tmp = results_path(tf) + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False)
    os.replace(tmp, results_path(tf))
    _cache[tf] = (markets, meta)
    return out


def run_analysis(tf):
    with _lock:
        if STATE["running"]:
            return False
        STATE.update(running=True, tf=tf, error="", phase="시작", done=0, total=0)

    def work():
        try:
            analyze(tf)
            STATE["phase"] = "완료"
        except Exception as e:
            STATE["phase"] = "실패"
            STATE["error"] = f"{type(e).__name__}: {e}"
            print(f"[분석] 실패: {STATE['error']}")
        finally:
            STATE["running"] = False

    threading.Thread(target=work, daemon=True).start()
    return True


def load_results(tf):
    try:
        with open(results_path(tf), "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return None


def detail(tf, pid):
    """한 패턴의 차트용 데이터: 누적 순수익(패턴 vs 무작위 범위), 무작위 분포, 코인별."""
    if tf not in _cache:
        _cache[tf] = _prepare(tf)
    markets, _meta = _cache[tf]
    p = next((q for q in pattern_list() if q["id"] == pid), None)
    if p is None:
        return None
    out = {"id": pid, "desc": p["desc"], "hold": p["hold"]}
    for seg in ("is", "oos"):
        r = _evaluate(markets, p, seg, keep_detail=True)
        if r.get("n", 0) == 0:
            out[seg] = {"n": 0}
            continue
        order = np.argsort(r["_times"], kind="stable")
        curve = np.cumsum(r["_allr"][order]) * 100
        # 무작위 매매도 각 회차마다 시간순으로 정렬해 누적
        rt = np.concatenate([t for t, _ in r["_rand_trades"]], axis=1)
        rr = np.concatenate([x for _, x in r["_rand_trades"]], axis=1)
        o2 = np.argsort(rt, axis=1, kind="stable")
        rcum = np.cumsum(np.take_along_axis(rr, o2, axis=1), axis=1) * 100
        band = np.percentile(rcum, [5, 50, 95], axis=0)
        step = max(1, len(curve) // 400)
        xs = list(range(0, len(curve), step))
        if xs[-1] != len(curve) - 1:
            xs.append(len(curve) - 1)
        hist_counts, edges = np.histogram(r["_rand_mean"] * 100, bins=30)
        out[seg] = {
            "n": r["n"], "mean": r["mean"], "rand_mean": r["rand_mean"], "p": r["p"], "win": r["win"],
            "x": [i + 1 for i in xs],
            "curve": [round(float(curve[i]), 3) for i in xs],
            "band_lo": [round(float(band[0][i]), 3) for i in xs],
            "band_mid": [round(float(band[1][i]), 3) for i in xs],
            "band_hi": [round(float(band[2][i]), 3) for i in xs],
            "hist_counts": hist_counts.tolist(),
            "hist_edges": [round(float(e), 4) for e in edges],
            "per": r["per"],
        }
    return out
