import os
from pathlib import Path
import certifi
from dotenv import load_dotenv
from pymongo import MongoClient
from pymongo.errors import PyMongoError

# 1. Local ke liye backend/.env load karo, lekin Render/OS env vars ko override mat karo
BASE_DIR = Path(__file__).resolve().parent.parent
ENV_PATH = BASE_DIR / ".env"
if ENV_PATH.exists():
    load_dotenv(dotenv_path=ENV_PATH, override=False)

MONGO_URI = (os.getenv("MONGO_URI") or os.getenv("MONGODB_URI") or "").strip()
if not MONGO_URI:
    raise ValueError(
        f"MONGO_URI is missing. Set it in Render Environment Variables or {ENV_PATH}"
    )

DB_NAME = (os.getenv("DB_NAME") or "quick_loo").strip()

# 2. MongoDB Atlas client aur database setup
client = MongoClient(
    MONGO_URI,
    tlsCAFile=certifi.where(),
    serverSelectionTimeoutMS=5000,
    connectTimeoutMS=5000,
)

db = client[DB_NAME]

# 3. Quick Loo collections
users_collection = db["users"]
washrooms_collection = db["washrooms"]
slots_collection = db["slots"]
tokens_collection = db["tokens"]
sessions_collection = db["sessions"]
coupons_collection = db["coupons"]
hotel_complaints_collection = db["hotel_complaints"]


# 4. Connection check function
def test_connection() -> bool:
    try:
        client.admin.command("ping")
        print(f"Connected to MongoDB Atlas! (db={DB_NAME})")
        return True
    except PyMongoError as exc:
        print(f"MongoDB connection failed: {exc}")
        return False


if __name__ == "__main__":
    test_connection()