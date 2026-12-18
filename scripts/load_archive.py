"""Loads the message archive export (messages-*.parquet, conversations.parquet) into Postgres.

    uv run --with pyarrow --with numpy --with 'psycopg[binary]' --with pgvector \
        scripts/load_archive.py <export dir> <database url>
    scripts/load_archive.py --indexes <database url>    (only rebuild the vector indexes)

Replaces whatever the archive tables hold, then rebuilds the vector indexes. Run the server's
migrations first so the tables exist.
"""

import glob
import json
import os
import sys
import time
from datetime import datetime

import numpy as np
import psycopg
import pyarrow.parquet as pq
from pgvector import HalfVector
from pgvector.psycopg import register_vector

LABELS = ["racist", "antisemitic", "homophobic", "transphobic", "sexist", "ableist", "shameful",
          "harassment", "violent", "cancellable", "slur", "quoting", "joking"]

MESSAGE_COLUMNS = ["id", "channel_id", "permission_channel_id", "channel_name", "author_id", "author_name",
                   "sent_at", "text", "context", "labels", "scores", "conversation_id", "embedding"]
MESSAGE_TYPES = ["text", "text", "text", "text", "text", "text", "timestamptz", "text", "text", "text[]",
                 "jsonb", "text", "halfvec"]

CONVERSATION_COLUMNS = ["id", "channel_id", "permission_channel_id", "channel_name", "started_at", "ended_at",
                        "message_count", "authors", "embedding"]
CONVERSATION_TYPES = ["text", "text", "text", "text", "timestamptz", "timestamptz", "int4", "text[]", "halfvec"]

INDEXES = {
    "archive_messages_embedding_index":
        "CREATE INDEX archive_messages_embedding_index ON archive_messages USING hnsw (embedding halfvec_ip_ops)",
    "archive_conversations_embedding_index":
        "CREATE INDEX archive_conversations_embedding_index ON archive_conversations USING hnsw (embedding halfvec_ip_ops)",
}


def ts(value):
    return datetime.fromisoformat(value) if value else None


def batches(paths, columns):
    for path in paths:
        for batch in pq.ParquetFile(path).iter_batches(batch_size=5000, columns=columns):
            yield batch


def load_messages(conn, paths):
    score_columns = [f"score_{l}" for l in LABELS]
    columns = ["message_id", "channel_id", "permission_channel_id", "channel_name", "author_id", "author_name",
               "timestamp", "text", "embedded_text", "labels", "conversation_id", "embedding"] + score_columns
    n = 0
    with conn.cursor().copy(f"COPY archive_messages ({', '.join(MESSAGE_COLUMNS)}) FROM STDIN (FORMAT BINARY)") as copy:
        copy.set_types(MESSAGE_TYPES)
        for batch in batches(paths, columns):
            data = batch.to_pydict()
            vectors = np.asarray(batch.column("embedding").flatten().to_numpy(zero_copy_only=False),
                                 dtype=np.float16).reshape(-1, 1024)
            for i in range(batch.num_rows):
                scores = {f"score_{l}": round(float(data[f"score_{l}"][i] or 0), 4) for l in LABELS}
                copy.write_row([
                    data["message_id"][i], data["channel_id"][i], data["permission_channel_id"][i],
                    data["channel_name"][i], data["author_id"][i], data["author_name"][i],
                    ts(data["timestamp"][i]), data["text"][i], data["embedded_text"][i],
                    list(data["labels"][i] or []), psycopg.types.json.Jsonb(scores),
                    data["conversation_id"][i], HalfVector(vectors[i]),
                ])
            n += batch.num_rows
            print(f"  messages: {n}", flush=True)
    return n


def load_conversations(conn, path):
    columns = ["conversation_id", "channel_id", "permission_channel_id", "channel_name", "start", "end",
               "message_count", "authors", "embedding"]
    n = 0
    with conn.cursor().copy(f"COPY archive_conversations ({', '.join(CONVERSATION_COLUMNS)}) FROM STDIN (FORMAT BINARY)") as copy:
        copy.set_types(CONVERSATION_TYPES)
        for batch in batches([path], columns):
            data = batch.to_pydict()
            vectors = np.asarray(batch.column("embedding").flatten().to_numpy(zero_copy_only=False),
                                 dtype=np.float16).reshape(-1, 1024)
            for i in range(batch.num_rows):
                copy.write_row([
                    data["conversation_id"][i], data["channel_id"][i], data["permission_channel_id"][i],
                    data["channel_name"][i], ts(data["start"][i]), ts(data["end"][i]),
                    int(data["message_count"][i] or 0), list(data["authors"][i] or []), HalfVector(vectors[i]),
                ])
            n += batch.num_rows
    print(f"  conversations: {n}", flush=True)
    return n


def build_indexes(url):
    with psycopg.connect(url, autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute("SET maintenance_work_mem = '1GB'")
            for name, sql in INDEXES.items():
                t = time.time()
                cur.execute(f"DROP INDEX IF EXISTS {name}")
                try:
                    cur.execute("SET max_parallel_maintenance_workers = 3")
                    cur.execute(sql)
                except (psycopg.errors.DiskFull, psycopg.errors.OutOfMemory) as e:
                    # Parallel builds share memory through /dev/shm, which containers often keep small.
                    print(f"  {name}: parallel build failed ({e.__class__.__name__}), building serially", flush=True)
                    cur.execute(f"DROP INDEX IF EXISTS {name}")
                    cur.execute("SET max_parallel_maintenance_workers = 0")
                    cur.execute(sql)
                print(f"  {name}: {time.time() - t:.0f}s", flush=True)
            cur.execute("ANALYZE archive_messages")
            cur.execute("ANALYZE archive_conversations")


def main(directory, url):
    started = time.time()
    if directory == "--indexes":
        build_indexes(url)
        print(f"done in {time.time() - started:.0f}s", flush=True)
        return
    with psycopg.connect(url, autocommit=False) as conn:
        register_vector(conn)
        with conn.cursor() as cur:
            for name in INDEXES:
                cur.execute(f"DROP INDEX IF EXISTS {name}")
            cur.execute("TRUNCATE archive_messages, archive_conversations")
        load_messages(conn, sorted(glob.glob(os.path.join(directory, "messages-*.parquet"))))
        load_conversations(conn, os.path.join(directory, "conversations.parquet"))
        conn.commit()
        print(f"loaded in {time.time() - started:.0f}s; building indexes", flush=True)

    build_indexes(url)
    print(f"done in {time.time() - started:.0f}s", flush=True)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
