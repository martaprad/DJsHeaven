from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Configuración del backend cargada desde variables de entorno o archivo .env."""

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = "postgresql://djsheaven_app:change_me@localhost:5432/djsheaven"
    jwt_secret_key: str = "dev-only-change-this-secret-key-at-least-32-bytes"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 60 * 24 * 7  # 7 días para sesiones cómodas en desarrollo
    api_cors_origins: str = "http://localhost:4200,http://127.0.0.1:4200"
    show_admin_endpoints_in_docs: bool = True

    @property
    def cors_origins_list(self) -> list[str]:
        return [origin.strip() for origin in self.api_cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
