from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "VendorFlow API"
    environment: str = "development"
    database_url: str = "sqlite:///./vendorflow.db"
    upload_dir: str = "./uploads"
    max_upload_mb: int = 15
    allowed_origins: str = "http://localhost:3000"
    openai_api_key: str | None = None
    openai_model: str = "gpt-6.2-astra"
    documentintelligence_endpoint: str | None = None
    documentintelligence_api_key: str | None = None
    bank_fingerprint_secret: str = "change-me-before-production"

    @property
    def cors_origins(self) -> list[str]:
        return [origin.strip() for origin in self.allowed_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
