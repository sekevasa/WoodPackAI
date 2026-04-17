from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    # App
    APP_NAME: str = "WoodPack AI"
    DEBUG: bool = False
    SECRET_KEY: str = "change-me-in-production"
    CORS_ORIGINS: str = "http://localhost:3000"

    # PostgreSQL
    DATABASE_URL: str = "postgresql+asyncpg://postgres:postgres@localhost:5432/woodpack"

    # Google OAuth
    GOOGLE_CLIENT_ID: str = ""
    GOOGLE_CLIENT_SECRET: str = ""
    GOOGLE_REDIRECT_URI: str = "http://localhost:8000/api/auth/callback"

    # Gmail - Agent email config (single account, extensible)
    GMAIL_USER_EMAIL: str = ""
    GMAIL_LABEL_SALES: str = "WoodPack/Sales"
    GMAIL_LABEL_PROCUREMENT: str = "WoodPack/Procurement"
    GMAIL_LABEL_PRODUCTION: str = "WoodPack/Production"

    # LLM
    OPENAI_API_KEY: str = ""
    LLM_MODEL: str = "gpt-4o"

    # Research
    TAVILY_API_KEY: str = ""

    # Tally (dummy for now)
    TALLY_BASE_URL: str = "http://localhost:9000/tally"
    TALLY_SYNC_ENABLED: bool = False

    # Production shift
    SHIFT_START_HOUR: int = 9
    SHIFT_END_HOUR: int = 18
    WORK_DAYS_PER_WEEK: int = 6  # Mon-Sat

    class Config:
        env_file = ".env"
        extra = "ignore"


settings = Settings()
