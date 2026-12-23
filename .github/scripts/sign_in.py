import json
import sys
import urllib.request

api, phone, path = sys.argv[1:4]
body = json.dumps({"identifier": phone, "password": "DukaTest2026"}).encode()
request = urllib.request.Request(f"{api}/auth/login", body, {"Content-Type": "application/json", "User-Agent": "duka-ci"})
session = json.load(urllib.request.urlopen(request, timeout=90))
values = {"duka_access_token": session["accessToken"], "duka_refresh_token": session["refreshToken"]}
writes = "".join(f"localStorage.setItem({json.dumps(k)},{json.dumps(v)});sessionStorage.setItem({json.dumps(k)},{json.dumps(v)});" for k, v in values.items())
print(f"{writes}location.href={json.dumps(path)}")
