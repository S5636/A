"""AI 영어 회화 1:1 튜터 - 백엔드 서버.

브라우저가 보낸 대화 기록을 Claude에게 넘기고,
튜터의 영어 대답 + 사용자 문장 교정 + 한국어 도움말을 JSON으로 돌려준다.
API 키는 서버에만 두고 브라우저에는 절대 보내지 않는다.

실행:
    pip install flask anthropic
    set ANTHROPIC_API_KEY=sk-ant-...      (윈도우)  /  export ANTHROPIC_API_KEY=... (맥/리눅스)
    python server.py
    브라우저(크롬 권장)에서 http://localhost:5050 접속
"""
import json
import os

import anthropic
from flask import Flask, jsonify, request, send_from_directory

MODEL = os.environ.get("TUTOR_MODEL", "claude-opus-5-5")
BASE_DIR = os.path.dirname(os.path.abspath(__file__))

app = Flask(__name__, static_folder=os.path.join(BASE_DIR, "static"))
client = anthropic.Anthropic()

SCENARIOS = {
    "free": "Casual small talk about the learner's day, hobbies and interests.",
    "cafe": "You are a barista at a busy cafe. The learner is a customer ordering.",
    "travel": "You are an immigration officer, then a hotel receptionist. The learner is a traveler.",
    "interview": "You are a friendly interviewer at a job interview. Ask one question at a time.",
    "doctor": "You are a doctor. The learner is a patient describing symptoms.",
}

LEVELS = {
    "beginner": "Use very short, simple sentences (A1-A2). Speak slowly and kindly.",
    "intermediate": "Use natural everyday English (B1-B2).",
    "advanced": "Use natural, idiomatic English with some advanced expressions (C1).",
}

RESPONSE_SCHEMA = {
    "type": "object",
    "properties": {
        "reply": {"type": "string"},
        "correction": {"type": "string"},
        "explanation_ko": {"type": "string"},
        "reply_ko": {"type": "string"},
    },
    "required": ["reply", "correction", "explanation_ko", "reply_ko"],
    "additionalProperties": False,
}


def build_system(scenario: str, level: str, tutor_name: str) -> str:
    return f"""You are {tutor_name}, a warm, encouraging 1:1 English conversation tutor for a Korean learner.
The conversation is spoken aloud: your reply is read by text-to-speech.

Role-play: {SCENARIOS.get(scenario, SCENARIOS['free'])}
Level: {LEVELS.get(level, LEVELS['intermediate'])}

Rules for each turn:
- reply: your spoken English answer. 1-3 short sentences, then keep the conversation going,
  usually with one question. No emojis, no markdown, no lists.
- correction: if the learner's LAST message had a grammar error or sounded unnatural,
  give the corrected natural sentence. If it was fine, return an empty string.
  If the learner wrote in Korean, give the English way to say it.
- explanation_ko: in Korean, one or two short sentences explaining the correction
  (or a useful tip/expression). Empty string if nothing worth saying.
- reply_ko: a Korean translation of your reply.
If the conversation is empty, greet the learner and start the role-play."""


def text_of(response) -> str:
    return next((b.text for b in response.content if b.type == "text"), "")


@app.route("/")
def index():
    return send_from_directory(app.static_folder, "index.html")


@app.post("/api/chat")
def chat():
    data = request.get_json(force=True) or {}
    history = data.get("messages", [])
    # 클라이언트가 보낸 기록은 role/content만 검증해서 사용
    messages = [
        {"role": m["role"], "content": str(m["content"])[:2000]}
        for m in history[-30:]
        if m.get("role") in ("user", "assistant") and str(m.get("content", "")).strip()
    ]
    if not messages or messages[0]["role"] != "user":
        messages.insert(0, {"role": "user", "content": "(The lesson starts now. Please begin.)"})

    try:
        response = client.beta.messages.create(
            model=MODEL,
            max_tokens=2000,
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
            system=build_system(data.get("scenario", "free"), data.get("level", "intermediate"),
                                data.get("tutor", "Emma")),
            messages=messages,
            output_config={
                "effort": "low",
                "format": {"type": "json_schema", "schema": RESPONSE_SCHEMA},
            },
        )
    except anthropic.AuthenticationError:
        return jsonify(error="API 키가 잘못됐습니다. ANTHROPIC_API_KEY를 확인하세요."), 500
    except anthropic.RateLimitError:
        return jsonify(error="요청이 너무 많습니다. 잠시 후 다시 시도하세요."), 429
    except anthropic.APIStatusError as e:
        return jsonify(error=f"API 오류 ({e.status_code}): {e.message}"), 502
    except anthropic.APIConnectionError:
        return jsonify(error="인터넷 연결을 확인하세요."), 502

    if response.stop_reason == "refusal":
        return jsonify(reply="Let's talk about something else. What did you do today?",
                       correction="", explanation_ko="", reply_ko="다른 얘기를 해 볼까요? 오늘 뭐 했어요?")
    try:
        return jsonify(json.loads(text_of(response)))
    except json.JSONDecodeError:
        return jsonify(error="응답을 해석하지 못했습니다. 다시 시도하세요."), 502


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5050"))
    print(f"AI English Tutor: http://localhost:{port}")
    app.run(host="127.0.0.1", port=port, debug=False)
