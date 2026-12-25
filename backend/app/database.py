import os
from pathlib import Path
import certifi
from dotenv import load_dotenv
from pymongo import MongoClient
from pymongo.errors import PyMongoError

# 1. backend/.env file se MONGO_URI load karein
BASE_DIR = Path(__file__).resolve().parent.parent
ENV_PATH = BASE_DIR / ".env"
load_dotenv(dotenv_path=ENV_PATH, override=True)

MONGO_URI = os.getenv("MONGO_URI")
if not MONGO_URI:
    raise ValueError(f"MONGO_URI is missing. Please add it to {ENV_PATH}")

# 2. MongoDB Atlas client aur database setup
client = MongoClient(
    MONGO_URI,
    tlsCAFile=certifi.where(),
    serverSelectionTimeoutMS=5000,
    connectTimeoutMS=5000,
)

db = client["quick_loo"]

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
        print("Connected to MongoDB Atlas!")
        return True
    except PyMongoError as exc:
        print(f"MongoDB connection failed: {exc}")
        return False


if __name__ == "__main__":
    test_connection()