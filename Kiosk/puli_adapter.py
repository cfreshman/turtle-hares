from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock
from uuid import uuid4
import json
import sys
import time

root = Path.home() / "dev/turtle-hares/puli30b-bench/model"
sys.path.insert(0, str(root))
from puli_mlx import Puli, generate
from transformers import AutoTokenizer

name = "loyal-puli-30b"
tokenizer = AutoTokenizer.from_pretrained(root, local_files_only=True)
model = Puli(root)
generation_lock = Lock()


def generate_reply(messages, max_tokens, temperature, **template_options):
    ids = tokenizer.apply_chat_template(messages, tokenize=True, return_dict=False,
               reasoning_strength="low", add_generation_prompt=True, **template_options)
    room = model.c["max_position_embeddings"] - len(ids) - 6
    limit = min(room, max(1, int(max_tokens)))
    if limit < 1:
        raise ValueError("Context is full")
    tokens = []
    with generation_lock:
        for chunk in generate(model, list(ids), limit, float(temperature)):
            tokens.extend(chunk)
    return tokens, len(ids)


def complete(messages, max_tokens, temperature):
    tokens, _ = generate_reply(messages, max_tokens, temperature)
    final = tokenizer.decode(tokens).split(" to=user<|message|>", 1)
    if len(final) != 2:
        raise ValueError("Missing final response")
    answer = final[1].split("<|eot|>")[0].split("<|eom|>")[0].strip()
    if not answer:
        raise ValueError("Empty response")
    return answer, len(tokens)


def atem_messages(messages):
    if not isinstance(messages, list) or not messages:
        raise ValueError("Expected a nonempty messages list")
    normalized = []
    for message in messages:
        role = message["role"]
        if role not in ("system", "user", "assistant", "tool"):
            raise ValueError("Unsupported message role")
        content = message.get("content")
        calls = message.get("tool_calls") if role == "assistant" else None
        if content is None and calls:
            content = ""
        if not isinstance(content, str) and not (
            isinstance(content, list) and all(
                isinstance(part, dict) and part.get("type") == "text"
                and isinstance(part.get("text"), str) for part in content
            )
        ):
            raise ValueError("Expected text content")
        converted = {**message, "content": content}
        if calls:
            converted["tool_calls"] = []
            for call in calls:
                fn = call["function"]
                arguments = fn["arguments"]
                if isinstance(arguments, str):
                    arguments = json.loads(arguments)
                if not isinstance(arguments, dict):
                    raise ValueError("Expected a JSON object for tool arguments")
                converted["tool_calls"].append({
                    **call, "function": {**fn, "arguments": arguments},
                })
        normalized.append(converted)
    return normalized


def native_message(tokens, tools, reply_id):
    parsed = tokenizer.parse_response(tokens, prefix="<|start|>assistant", tools=tools)
    content = parsed.get("content", "").strip()
    calls = []
    for index, call in enumerate(parsed.get("tool_calls", [])):
        fn = call["function"]
        calls.append({
            "id": f"call_{reply_id}_{index}", "type": "function",
            "function": {"name": fn["name"], "arguments": json.dumps(fn["arguments"])},
        })
    if calls:
        return {"role": "assistant", "content": content or None, "tool_calls": calls}, "tool_calls"
    if not content:
        raise ValueError("Missing final response or tool call")
    return {"role": "assistant", "content": content}, "stop"


class Handler(BaseHTTPRequestHandler):
    def send_json(self, data, status=200):
        payload = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def send_chat_stream(self, metadata, message, finish_reason, usage, include_usage):
        def chunk(choices, **extra):
            data = {**metadata, "object": "chat.completion.chunk", "choices": choices, **extra}
            return f"data: {json.dumps(data)}\n\n"

        delta = {**message}
        if delta.get("tool_calls"):
            delta["tool_calls"] = [
                {"index": index, **call} for index, call in enumerate(delta["tool_calls"])
            ]
        if delta["content"] is None:
            del delta["content"]
        extra = {"usage": None} if include_usage else {}
        events = [
            chunk([{"index": 0, "delta": delta, "finish_reason": None}], **extra),
            chunk([{"index": 0, "delta": {}, "finish_reason": finish_reason}], **extra),
        ]
        if include_usage:
            events.append(chunk([], usage=usage))
        payload = ("".join(events) + "data: [DONE]\n\n").encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def native_chat(self, request):
        tools = request.get("tools")
        if request.get("tool_choice") == "none":
            tools = None
        elif request.get("tool_choice") not in (None, "auto"):
            self.send_error(400, "Only auto and none tool choices are supported")
            return
        try:
            messages = atem_messages(request.get("messages"))
        except (ValueError, KeyError, TypeError):
            self.send_error(400, "Invalid chat messages or tool arguments")
            return
        tokens, prompt_count = generate_reply(
            messages, request.get("max_completion_tokens", request.get("max_tokens", 1024)),
            request.get("temperature", 0), tools=tools,
        )
        reply_id = uuid4().hex
        message, finish_reason = native_message(tokens, tools, reply_id)
        metadata = {"id": f"chatcmpl-{reply_id}", "created": int(time.time()), "model": name}
        usage = {"prompt_tokens": prompt_count, "completion_tokens": len(tokens),
                 "total_tokens": prompt_count + len(tokens)}
        if request.get("stream"):
            self.send_chat_stream(metadata, message, finish_reason, usage,
                                  (request.get("stream_options") or {}).get("include_usage"))
        else:
            self.send_json({**metadata, "object": "chat.completion", "usage": usage,
                            "choices": [{"index": 0, "message": message,
                                         "finish_reason": finish_reason}]})

    def do_GET(self):
        if self.path == "/health":
            self.send_json({"ready": True, "model": name})
        elif self.path == "/v1/models":
            self.send_json({"object": "list", "data": [{"id": name, "object": "model", "owned_by": "local"}]})
        else:
            self.send_error(404)

    def do_POST(self):
        try:
            request = json.loads(self.rfile.read(int(self.headers.get("Content-Length", "0"))))
            if self.path == "/api/generate":
                if request.get("model") != name or request.get("stream") is not False:
                    self.send_error(400, "Expected the Puli nonstreaming route")
                    return
                messages = [{"role": "user", "content": request["prompt"]}]
                options = request.get("options", {})
                answer, count = complete(messages, options.get("num_predict", 1100), options.get("temperature", 0))
                self.send_json({"model": name, "response": answer, "done": True, "eval_count": count})
            elif self.path == "/v1/chat/completions":
                if request.get("model") != name:
                    self.send_error(400, "Expected Puli nonstreaming chat request")
                    return
                messages = request.get("messages")
                has_tool_history = isinstance(messages, list) and any(
                    isinstance(m, dict) and (m.get("role") == "tool" or m.get("tool_calls"))
                    for m in messages
                )
                if request.get("stream") or request.get("tools") or has_tool_history:
                    self.native_chat(request)
                    return
                if not isinstance(messages, list) or not messages or any(m.get("role") not in ("system", "user", "assistant") or not isinstance(m.get("content"), str) for m in messages):
                    self.send_error(400, "Expected system/user/assistant text messages")
                    return
                answer, count = complete(messages, request.get("max_tokens", 1024), request.get("temperature", 0))
                self.send_json({"id": "chatcmpl-local-puli", "object": "chat.completion", "model": name, "choices": [{"index": 0, "message": {"role": "assistant", "content": answer}, "finish_reason": "stop"}], "usage": {"prompt_tokens": 0, "completion_tokens": count, "total_tokens": count}})
            else:
                self.send_error(404)
        except Exception as err:
            print("Puli request failed:", type(err).__name__, flush=True)
            self.send_error(503, "Puli generation unavailable")


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), Handler).serve_forever()
