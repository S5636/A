# -*- coding: utf-8 -*-
"""업비트 공개 시세 수집기 (API 키 없음, 조회 전용).

- 첫 실행: 최근 3년치를 과거 방향으로 받아서 data/candles.db에 저장
- 다음 실행부터: 마지막으로 받은 시각 이후(새로 생긴 분량)만 추가로 받음
- 중간에 꺼져도 다음에 켜면 받던 곳부터 이어서 받음 (200개 받을 때마다 저장)

업비트 시세 조회 제한(직접 확인한 응답 헤더 기준): 캔들 조회는 초당 10회,
분당 600회. 응답 헤더 Remaining-Req의 남은 횟수를 보고 속도를 맞춘다.
"""
import datetime as _dt
import json
import os
import sqlite3
import ssl
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, "data")
DB_PATH = os.path.join(DATA_DIR, "candles.db")
SETTINGS_PATH = os.path.join(DATA_DIR, "settings.json")

API = "https://api.upbit.com/v1"
YEARS_BACK = 3
TOP_HOUR_MARKETS = 20

# 시간 단위: 화면 표시 이름, 업비트 주소, 봉 하나의 길이(초)
TIMEFRAMES = {
    "day": {"label": "일봉", "path": "/candles/days", "sec": 86400, "unit": "일"},
    "min60": {"label": "60분봉", "path": "/candles/minutes/60", "sec": 3600, "unit": "시간"},
    "min1": {"label": "1분봉", "path": "/candles/minutes/1", "sec": 60, "unit": "분"},
}

DEFAULT_SETTINGS = {
    "hour_markets": [],      # 첫 실행 때 거래대금 상위 20개로 고정
    "minute_markets": [],    # 사용자가 화면에서 고른 코인만 1분봉 수집
    "slippage_pct": 0.05,    # 매수/매도 각각 체결가 불리 가정(%)
    "fee_pct": 0.05,         # 업비트 원화마켓 수수료(매수/매도 각각, %)
}

STATE = {
    "running": False,
    "phase": "",
    "done": 0,
    "total": 0,
    "current": "",
    "requests": 0,
    "started_at": None,
    "finished_at": None,
    "last_error": "",
}
_lock = threading.Lock()


# ---------------------------------------------------------------- 설정/DB
def load_settings():
    s = dict(DEFAULT_SETTINGS)
    try:
        with open(SETTINGS_PATH, "r", encoding="utf-8") as f:
            s.update(json.load(f))
    except Exception:
        pass
    return s


def save_settings(s):
    os.makedirs(DATA_DIR, exist_ok=True)
    tmp = SETTINGS_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(s, f, ensure_ascii=False, indent=2)
    os.replace(tmp, SETTINGS_PATH)


def connect():
    os.makedirs(DATA_DIR, exist_ok=True)
    con = sqlite3.connect(DB_PATH, timeout=30)
    con.execute("PRAGMA journal_mode=WAL")
    con.execute(
        """CREATE TABLE IF NOT EXISTS candles(
            market TEXT, tf TEXT, ts INTEGER,
            o REAL, h REAL, l REAL, c REAL, v REAL, value REAL,
            PRIMARY KEY(market, tf, ts)) WITHOUT ROWID"""
    )
    con.execute(
        """CREATE TABLE IF NOT EXISTS progress(
            market TEXT, tf TEXT, back_done INTEGER DEFAULT 0,
            PRIMARY KEY(market, tf))"""
    )
    return con


# ---------------------------------------------------------------- HTTP
def _ssl_context():
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except Exception:
        return ssl.create_default_context()


_ctx = _ssl_context()
_last_call = [0.0]


def _get(path, params=None):
    """업비트 공개 API 호출. 너무 빠르면(429) 잠깐 쉬고 다시 시도."""
    url = API + path
    if params:
        url += "?" + urllib.parse.urlencode(params)
    for attempt in range(10):
        wait = 0.11 - (time.time() - _last_call[0])
        if wait > 0:
            time.sleep(wait)
        _last_call[0] = time.time()
        try:
            req = urllib.request.Request(url, headers={"Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=15, context=_ctx) as resp:
                remain = resp.headers.get("Remaining-Req", "")
                data = json.loads(resp.read().decode("utf-8"))
            STATE["requests"] += 1
            _respect_remaining(remain)
            return data
        except urllib.error.HTTPError as e:
            if e.code == 429:
                time.sleep(1.5 + attempt)
                continue
            if e.code in (500, 502, 503, 504):
                time.sleep(2 + attempt * 2)
                continue
            raise
        except (urllib.error.URLError, TimeoutError, ConnectionError, OSError):
            time.sleep(3 + attempt * 3)
            continue
    raise RuntimeError(f"업비트 응답을 받지 못했습니다: {path}")


def _respect_remaining(header):
    # 예: "group=candles; min=600; sec=9"
    try:
        parts = dict(p.strip().split("=") for p in header.split(";") if "=" in p)
        sec = int(parts.get("sec", 10))
        mn = int(parts.get("min", 600))
        if mn <= 3:
            time.sleep(10)
        elif sec <= 1:
            time.sleep(1.0)
    except Exception:
        pass


def _utc_ts(s):
    return int(_dt.datetime.strptime(s, "%Y-%m-%dT%H:%M:%S").replace(tzinfo=_dt.timezone.utc).timestamp())


def _utc_str(ts):
    return _dt.datetime.fromtimestamp(ts, _dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


# ---------------------------------------------------------------- 수집
def krw_markets():
    data = _get("/market/all", {"isDetails": "false"})
    return sorted(m["market"] for m in data if m["market"].startswith("KRW-"))


STABLECOINS = {"KRW-USDT", "KRW-USDC", "KRW-USDS", "KRW-DAI", "KRW-TUSD", "KRW-FDUSD", "KRW-USD1", "KRW-PYUSD"}


def top_markets_by_value(con, markets, n):
    """이미 받은 일봉으로 최근 30일 평균 거래대금 상위 n개 (스테이블코인 제외).
    하루치(24시간) 거래대금으로 고르면 그날 잠깐 튄 코인이 섞여 들어와서
    30일 평균으로 고른다."""
    since = int(time.time()) - 30 * 86400
    rows = con.execute(
        "SELECT market, AVG(value) FROM candles WHERE tf='day' AND ts>=? GROUP BY market", (since,)
    ).fetchall()
    ok = set(markets) - STABLECOINS
    rows = sorted((v or 0, m) for m, v in rows if m in ok)
    rows.reverse()
    return [m for _, m in rows[:n]]


def _fetch_before(market, tf, before_ts):
    params = {"market": market, "count": 200}
    if before_ts is not None:
        params["to"] = _utc_str(before_ts)
    rows = _get(TIMEFRAMES[tf]["path"], params)
    out = []
    for r in rows:
        out.append((
            market, tf, _utc_ts(r["candle_date_time_utc"]),
            float(r["opening_price"]), float(r["high_price"]), float(r["low_price"]),
            float(r["trade_price"]), float(r["candle_acc_trade_volume"]),
            float(r["candle_acc_trade_price"]),
        ))
    return out


def _insert(con, rows):
    con.executemany("INSERT OR REPLACE INTO candles VALUES (?,?,?,?,?,?,?,?,?)", rows)
    con.commit()


def collect_one(con, market, tf, stop_event=None):
    start_ts = int(time.time()) - YEARS_BACK * 365 * 86400
    cur = con.execute("SELECT MIN(ts), MAX(ts) FROM candles WHERE market=? AND tf=?", (market, tf))
    min_ts, max_ts = cur.fetchone()

    # 1) 새로 생긴 분량: 지금부터 과거로, 이미 가진 마지막 시각까지
    if max_ts is not None:
        before = None
        while not (stop_event and stop_event.is_set()):
            rows = _fetch_before(market, tf, before)
            if not rows:
                break
            _insert(con, rows)
            oldest = min(r[2] for r in rows)
            if oldest <= max_ts or len(rows) < 200:
                break
            before = oldest

    # 2) 아직 3년치를 다 못 받았으면 과거 쪽으로 이어서 받기
    row = con.execute("SELECT back_done FROM progress WHERE market=? AND tf=?", (market, tf)).fetchone()
    if row and row[0]:
        return
    before = min_ts
    while not (stop_event and stop_event.is_set()):
        rows = _fetch_before(market, tf, before)
        if rows:
            _insert(con, rows)
        oldest = min((r[2] for r in rows), default=None)
        if not rows or len(rows) < 200 or oldest <= start_ts:
            con.execute("INSERT OR REPLACE INTO progress VALUES (?,?,1)", (market, tf))
            con.commit()
            return
        before = oldest


def later_tasks(con, markets):
    """일봉을 다 받은 뒤에 정하는 60분봉/1분봉 대상."""
    s = load_settings()
    if not s.get("hour_markets"):
        s["hour_markets"] = top_markets_by_value(con, markets, TOP_HOUR_MARKETS)
        save_settings(s)
    tasks = [(m, "min60") for m in s["hour_markets"] if m in markets]
    tasks += [(m, "min1") for m in s.get("minute_markets", []) if m in markets]
    return tasks


def run_collection(stop_event=None, on_done=None):
    """모든 대상 코인을 차례로 수집. 이미 돌고 있으면 아무것도 안 함."""
    with _lock:
        if STATE["running"]:
            return False
        STATE.update(running=True, phase="코인 목록 확인 중", done=0, total=0, current="",
                     started_at=time.time(), finished_at=None, last_error="", requests=0)

    def work():
        con = None
        try:
            con = connect()
            markets = krw_markets()
            s = load_settings()
            n_later = len(s.get("hour_markets") or []) or TOP_HOUR_MARKETS
            n_later += len(s.get("minute_markets", []))
            STATE["total"] = len(markets) + n_later
            STATE["phase"] = "시세 수집 중"
            done = 0

            def run(tasks):
                nonlocal done
                for m, tf in tasks:
                    if stop_event and stop_event.is_set():
                        return
                    STATE["current"] = f"{m} {TIMEFRAMES[tf]['label']}"
                    try:
                        collect_one(con, m, tf, stop_event)
                    except Exception as e:
                        STATE["last_error"] = f"{m} {TIMEFRAMES[tf]['label']}: {type(e).__name__}: {e}"
                        print(f"[수집] 오류(건너뛰고 계속): {STATE['last_error']}")
                    done += 1
                    STATE["done"] = done

            run([(m, "day") for m in markets])
            later = later_tasks(con, markets)
            STATE["total"] = len(markets) + len(later)
            run(later)
            STATE["phase"] = "완료"
        except Exception as e:
            STATE["phase"] = "실패"
            STATE["last_error"] = f"{type(e).__name__}: {e}"
            print(f"[수집] 실패: {STATE['last_error']}")
        finally:
            if con is not None:
                con.close()
            STATE["running"] = False
            STATE["finished_at"] = time.time()
            STATE["current"] = ""
            if on_done:
                try:
                    on_done()
                except Exception as e:
                    print(f"[수집] 완료 후 작업 실패: {e}")

    threading.Thread(target=work, daemon=True).start()
    return True


def data_summary():
    """시간 단위별로 코인 수, 봉 수, 기간."""
    if not os.path.exists(DB_PATH):
        return {}
    con = connect()
    try:
        out = {}
        for tf, cnt_m, cnt, lo, hi in con.execute(
            "SELECT tf, COUNT(DISTINCT market), COUNT(*), MIN(ts), MAX(ts) FROM candles GROUP BY tf"
        ):
            out[tf] = {"markets": cnt_m, "rows": cnt,
                       "from": _dt.datetime.fromtimestamp(lo, _dt.timezone.utc).strftime("%Y-%m-%d"),
                       "to": _dt.datetime.fromtimestamp(hi, _dt.timezone.utc).strftime("%Y-%m-%d")}
        return out
    finally:
        con.close()
