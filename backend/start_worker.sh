#!/bin/bash
cd /app/backend
source /root/.venv/bin/activate
export PYTHONPATH=/app/backend:$PYTHONPATH
rq worker video_processing --url redis://localhost:6379