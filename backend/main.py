from contextlib import asynccontextmanager
from pathlib import Path
from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(dotenv_path=BASE_DIR / ".env", override=True)

from app.database import db
from app.routes import router as loos_router
from app import token_routes, route_routes, auth_routes, restroom_routes, help_routes, chat_routes, complaint_routes
from app.gemini_helper import resolve_gemini_model

STATIC_DIR = BASE_DIR / "static"
UPLOAD_DIR = STATIC_DIR / "uploads"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    try:
        auth_routes.ensure_seed_hotel_managers()
    except Exception as exc:
        print(f"Warning: could not seed hotel partners on startup: {exc}")
    try:
        resolve_gemini_model()
    except Exception as exc:
        print(f"Warning: could not resolve Gemini model on startup: {exc}")
    yield


app = FastAPI(title="Quick-Loo API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:3001",
        "http://127.0.0.1:3001",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")

app.include_router(loos_router)
app.include_router(token_routes.router)
app.include_router(token_routes.api_token_router)
app.include_router(route_routes.router)
app.include_router(auth_routes.router)
app.include_router(restroom_routes.router)
app.include_router(help_routes.router)
app.include_router(chat_routes.router)
app.include_router(complaint_routes.router)


@app.get("/")
def root():
    return {"message": "Welcome to Quick-Loo API"}


@app.get("/health")
def health_check():
    db.command("ping")
    return {"status": "ok", "database": "connected"}


@app.get("/map-ui")
def map_ui():
    return FileResponse(str(STATIC_DIR / "map.html"))
