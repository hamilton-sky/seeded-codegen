"""
Runs the app's background jobs (server/jobs.py, generated from the spec) on their intervals. Copied as is into a
generated Python app (server/scheduler.py) only when the spec declares jobs or webhooks. server/main.py starts it; the
app's tests call a job's ``run`` directly instead. The counterpart of the TypeScript app's src/server/scheduler.ts.
"""

import logging
import os
import threading
from collections.abc import Callable, Mapping
from dataclasses import dataclass

from server.db import Database

log = logging.getLogger("uvicorn.error")


@dataclass(frozen=True)
class JobContext:
    """What a custom job (server/jobs_custom.py) is called with: the app's database."""

    db: Database


@dataclass(frozen=True)
class Job:
    """A background job: its name, how often it runs (seconds) and what it does."""

    name: str
    every_s: float
    run: Callable[[Database], object]


def start_jobs(db: Database, jobs: tuple[Job, ...], env: Mapping[str, str] | None = None) -> Callable[[], None]:
    """
    Starts every job: each runs every ``every_s`` seconds, never twice at once (one thread per job, and a run that is
    still going delays the next). A run that raises is logged, and the job keeps its schedule. JOBS=off starts none.
    Answers a stop function: it ends the schedules and waits (a few seconds at most) for a run that is going, so no job
    runs, or logs, after it has returned.
    """
    environ: Mapping[str, str] = os.environ if env is None else env
    stop = threading.Event()
    if environ.get("JOBS") == "off":
        return stop.set

    def loop(job: Job) -> None:
        while not stop.wait(job.every_s):
            try:
                job.run(db)
            except Exception:
                log.exception("job %s failed", job.name)

    threads = [threading.Thread(target=loop, args=(job,), name=f"job-{job.name}", daemon=True) for job in jobs]
    for thread in threads:
        thread.start()

    def stop_and_join() -> None:
        stop.set()
        for thread in threads:
            if thread is not threading.current_thread():
                thread.join(timeout=5)

    return stop_and_join
