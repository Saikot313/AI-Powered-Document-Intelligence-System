import os
from functools import lru_cache


@lru_cache(maxsize=1)
def _model():
    from sentence_transformers import SentenceTransformer
    return SentenceTransformer(os.getenv("EMBED_MODEL", "sentence-transformers/all-MiniLM-L6-v2"))


def embed(texts):
    return _model().encode(texts, batch_size=32, normalize_embeddings=True).tolist()