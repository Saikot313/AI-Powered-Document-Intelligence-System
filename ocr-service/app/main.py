import os

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

from .embeddings import embed
from .processors import ProcessingError, process_file

UPLOAD_DIR = os.path.realpath(os.getenv("UPLOAD_DIR", "/data/uploads"))
app = FastAPI(title="OCR & Embedding Service")


class ExtractReq(BaseModel):
    path: str


class EmbedReq(BaseModel):
    texts: list[str]


@app.get("/health")
def health():
    return {"ok": True}


@app.post("/extract")
def extract(req: ExtractReq):
    path = os.path.realpath(req.path)
    if not path.startswith(UPLOAD_DIR + os.sep):
        raise HTTPException(400, "Invalid path")
    try:
        return process_file(path)
    except ProcessingError as e:
        raise HTTPException(422, str(e))


@app.post("/embed")
def embed_route(req: EmbedReq):
    return {"vectors": embed(req.texts)}