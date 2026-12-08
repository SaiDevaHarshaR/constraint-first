from fastapi import FastAPI
app = FastAPI(title="Constraint First API")
@app.get("/health")
def health():
    return {"status": "running"}