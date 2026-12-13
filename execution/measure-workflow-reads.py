"""Summarise the request window of a single synthetic Edge assessment.

Use dedicated QA server logs for each run. Only aggregate metrics and resource
names are emitted. Never export raw request bodies, URLs, cookies or headers.
"""

import argparse
import collections
import json
from pathlib import Path
import re

RESOURCES = {
    "opportunities", "progress", "discovery", "profile", "knowledge", "readiness",
    "roadmap", "validations", "source-artifacts", "members", "numeric-claims",
    "cockpit", "interviews", "governance-decisions", "pilots", "assessments",
    "reports", "decision-state", "proposals", "programme", "evidence", "settings",
}


def completed_requests(path):
    with path.open(encoding="utf-8-sig", errors="replace") as log:
        for line in log:
            if not line.startswith("{"):
                continue
            try:
                data = json.loads(line)
            except json.JSONDecodeError:
                continue
            req, resp = data.get("req", {}), data.get("res", {})
            if "id" not in req or "statusCode" not in resp or "url" not in req:
                continue
            yield (
                req["id"], req["method"], req["url"].split("?")[0].rstrip("/"),
                resp["statusCode"], data["time"], data.get("responseTime", 0),
            )


def summarise(path, num_exports):
    rows = sorted(completed_requests(path))
    starts = [row for row in rows if row[1] == "POST" and row[2].endswith("/assessments") and row[3] == 201]
    if len(starts) != 1:
        raise ValueError("Use a log containing one newly created synthetic assessment.")
    start = starts[0]
    exports = [row for row in rows if row[0] > start[0] and row[1] == "POST" and row[2].endswith("/export") and row[3] == 200]
    if len(exports) < num_exports:
        raise ValueError("The selected export count was not reached.")
    stop = exports[num_exports - 1]
    run = [row for row in rows if start[0] <= row[0] <= stop[0]]
    reads = [row for row in run if row[1] == "GET"]
    milestones = {}
    for _, method, url, code, time, _ in run:
        if method == "GET" or code >= 400:
            continue
        for key, pattern in [
            ("intake", r"/inbox/apply$"), ("case_save", r"/opportunities/[^/]+$"),
            ("delivery", r"/delivery/programme$"), ("answer", r"/interviews/[^/]+/answer$"),
            ("decision", r"/governance-decisions$"), ("export", r"/export$"),
        ]:
            if re.search(pattern,url):
                milestones.setdefault(key,[]).append(round((time-start[4])/1000,1))
    return {
        "requests": len(run), "methods": dict(collections.Counter(row[1] for row in run)),
        "unchanged": sum(row[3] == 304 for row in reads),
        "failed": sum(row[3] >= 400 for row in run),
        "read_counts": dict(collections.Counter(
            name if (name := row[2].split("/")[-1]) in RESOURCES else "other" for row in reads
        ).most_common()),
        "elapsed_seconds_at_completion": milestones,
        "cumulative_read_service_ms": round(sum(row[5] for row in reads)),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("log", type=Path)
    parser.add_argument("--exports", type=int, choices=range(1, 8), default=1)
    args = parser.parse_args()
    print(json.dumps(summarise(args.log, args.exports), indent=2))
