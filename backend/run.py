"""Dev-Einstieg: python run.py (Backend auf HAUSBAUPLAN_PORT, Default 8146)."""
from app.main import app

if __name__ == "__main__":
    import uvicorn

    from app.config import HOST, PORT

    uvicorn.run(app, host=HOST, port=PORT, reload=False)
