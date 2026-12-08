"""The process-wide MongoDB checkpointer (LangGraph's `checkpoints` and `checkpoint_writes`
collections, in the application database; docs/database.md)."""

from functools import lru_cache

from langgraph.checkpoint.mongodb import MongoDBSaver
from pymongo import MongoClient

from app.config import get_settings


@lru_cache
def get_checkpointer() -> MongoDBSaver:
    settings = get_settings()
    client: MongoClient[dict[str, object]] = MongoClient(
        settings.mongodb_uri, serverSelectionTimeoutMS=5000, appname="acadely-ai-engine"
    )
    return MongoDBSaver(client, db_name=settings.mongodb_db)
