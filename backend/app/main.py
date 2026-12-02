from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import router
from app.core.config import settings
from app.db.base import Base
from app.db.session import engine
from app.models import entities  # noqa: F401 - registers ORM models


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)  # use Alembic migrations for production
    yield


app = FastAPI(title=settings.app_name, version="0.2.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Content-Type", "Authorization", "Idempotency-Key"],
)
app.include_router(router)


@app.get("/")
def root():
    return {"service": "vendorflow-api", "health": "/health", "api": "/api/v1", "docs": "/docs"}


@app.get("/health")
def health():
    return {
        "status": "ok",
        "service": "vendorflow-api",
        "environment": settings.environment,
        "providers": {
            "extraction": "openai" if settings.openai_api_key else "local_regex",
            "ocr": "azure_document_intelligence" if settings.documentintelligence_endpoint and settings.documentintelligence_api_key else None,
            "external_verification": None,
        },
        "demo_tools": settings.enable_demo_tools,
    }
