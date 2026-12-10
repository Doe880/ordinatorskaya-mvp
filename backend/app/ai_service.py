import httpx
from .config import settings


class AIUnavailableError(Exception):
    pass


async def routerai_chat(system_prompt: str, user_prompt: str, max_tokens: int = 1400) -> str:
    if not settings.routerai_api_key:
        raise AIUnavailableError("Не задан ROUTERAI_API_KEY. Добавьте ключ в backend/.env и перезапустите сервер.")
    base_url = settings.routerai_base_url.rstrip("/")
    payload = {
        "model": settings.routerai_model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        "temperature": 0.2,
        "max_tokens": max_tokens,
        "stream": False,
    }
    headers = {"Authorization": f"Bearer {settings.routerai_api_key}", "Content-Type": "application/json"}
    try:
        async with httpx.AsyncClient(timeout=100.0) as client:
            response = await client.post(f"{base_url}/chat/completions", json=payload, headers=headers)
            response.raise_for_status()
            data = response.json()
        return data["choices"][0]["message"]["content"].strip()
    except httpx.HTTPStatusError as exc:
        detail = exc.response.text[:1200]
        raise AIUnavailableError(f"RouterAI вернул ошибку {exc.response.status_code}: {detail}") from exc
    except (httpx.HTTPError, KeyError, IndexError, TypeError) as exc:
        raise AIUnavailableError(f"Не удалось получить ответ от RouterAI: {exc}") from exc
