import sys

import requests

API = "http://localhost:4000/api"
name = sys.argv[1]
docs = requests.get(f"{API}/documents", params={"limit": 200}).json()["items"]
d = next(x for x in docs if x["originalName"] == name)
full = requests.get(f"{API}/documents/{d['id']}").json()
print(full.get("textPreview"))