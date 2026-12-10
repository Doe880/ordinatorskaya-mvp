from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "Ординаторская API"
    secret_key: str = "CHANGE_ME_BEFORE_REAL_USE"
    access_token_minutes: int = 720
    database_url: str = "sqlite:///./ordinatorskaya.db"
    upload_dir: str = "./uploads"
    max_upload_mb: int = 15
    routerai_api_key: str = ""
    routerai_base_url: str = "https://routerai.ru/api/v1"
    routerai_model: str = "deepseek/deepseek-v4.1-flash-1017"
    seed_demo_data: bool = True
    default_answer_reward_rub: float = 1000.0
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    @property
    def cors_origin_list(self):
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


settings = Settings()
