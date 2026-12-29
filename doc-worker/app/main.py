import json
import logging
import os
import threading
import time
from contextlib import asynccontextmanager

import httpx
import redis
from fastapi import FastAPI

from .extract import extract
from .tasks import process

queue = redis.Redis(host="redis", decode_responses=True)
client = httpx.Client(
    base_url="http://api:8080", headers={"X-Worker": os.environ["WORKER_KEY"], "X-Carbon": "1"}, timeout=90
)


def consume():
    while True:
        try:
            try:
                queue.xgroup_create("carbon.v1", "doc", "0", mkstream=True)
            except redis.ResponseError as error:
                if "BUSYGROUP" not in str(error):
                    raise
            while True:
                for stream, entries in queue.xreadgroup(
                    "doc", "cpu", {"carbon.v1": ">"}, block=5000, count=1
                ):
                    for key, fields in entries:
                        process(json.loads(fields["payload"]), client, extract)
                        queue.xack(stream, "doc", key)
                # PostgreSQL reissues any job whose lease has expired.
                for key, fields in queue.xautoclaim(
                    "carbon.v1", "doc", "cpu", 150000, "0-0", count=1
                )[1]:
                    process(json.loads(fields["payload"]), client, extract)
                    queue.xack("carbon.v1", "doc", key)
        except Exception:
            logging.exception("Consumer reconnect")
            time.sleep(2)


@asynccontextmanager
async def lifespan(app):
    thread = threading.Thread(target=consume, daemon=True)
    thread.start()
    yield


app = FastAPI(lifespan=lifespan)


@app.get("/health")
def health():
    return {"redis": queue.ping()}
