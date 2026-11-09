import concurrent.futures
import datetime
import hashlib
import json
from pathlib import Path
import re
import subprocess
import time
import tomllib
import urllib.request
import uuid


configuration = json.loads(Path("wrangler.p03.jsonc").read_text())
assert configuration["name"] == "keyora-p03-test"
database = configuration["d1_databases"][0]
assert database["database_name"] == "keyora-p03-test"
subprocess.run(["wrangler", "whoami"], check=True, stdout=subprocess.DEVNULL)
auth = tomllib.loads((Path.home() / ".config/.wrangler/config/default.toml").read_text())
endpoint = f"https://api.cloudflare.com/client/v4/accounts/{configuration['account_id']}/d1/database/{database['database_id']}/query"
source = Path("src/worker/db/credentials.ts").read_bytes()
statements = re.findall(r'"(UPDATE one_time_credentials [^"]+)"', source.decode())
assert len(statements) == 2
consume, failure = statements
report = {
    "capturedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
    "database": database["database_name"],
    "sourceSha256": hashlib.sha256(source).hexdigest(),
    "scope": "Remote D1 atomic SQL capability using the unchanged repository statements; not production authentication",
    "checks": [],
}


def query(sql, params):
    request = urllib.request.Request(endpoint, data=json.dumps({"sql": sql, "params": params}).encode(), headers={"Authorization": "Bearer " + auth["oauth_token"], "Content-Type": "application/json"})
    with urllib.request.urlopen(request, timeout=30) as response:
        result = json.load(response)
    assert result["success"] and all(item["success"] for item in result["result"])
    return result["result"][0]["results"]


def credential(expiry):
    identity = str(uuid.uuid4())
    query("INSERT INTO one_time_credentials (credential_id, account_id, expires_at) VALUES (?, ?, ?)", [identity, str(uuid.uuid4()), expiry])
    return identity


try:
    now = int(time.time() * 1000)
    identity = credential(now + 60000)
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _: query(consume, [now, identity, now]), range(2)))
    assert sum(len(rows) for rows in results) == 1
    report["checks"].append({"name": "two concurrent consumers produce exactly one success", "status": "passed"})
    identity = credential(now + 60000)
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(lambda _: query(failure, [identity]), range(8)))
    counts = sorted(row["failed_attempts"] for rows in results for row in rows)
    assert counts == [1, 2, 3, 4, 5]
    assert query(consume, [now, identity, now]) == []
    report["checks"].append({"name": "eight concurrent failures stop at five and block consumption", "status": "passed"})
    expired = credential(now - 1)
    assert query(consume, [now, expired, now]) == []
    report["checks"].append({"name": "expired credential cannot be consumed", "status": "passed"})
    print("PASS remote D1 atomic credential capability: 3 checks")
finally:
    output = Path("docs/evidence/p03-final/remote-credentials.json")
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(report, indent=2) + "\n")
