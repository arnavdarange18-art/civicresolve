from fastapi import FastAPI
from backend.app.main import app as civicresolve

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
app.mount("/api", civicresolve)
