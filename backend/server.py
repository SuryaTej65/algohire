from fastapi import FastAPI, APIRouter, UploadFile, File, HTTPException, Form
from fastapi.responses import FileResponse
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field, ConfigDict
from typing import List, Optional
import uuid
from datetime import datetime, timezone
from redis import Redis
from rq import Queue
import json

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

redis_conn = Redis(host='localhost', port=6379, decode_responses=False)
task_queue = Queue('video_processing', connection=redis_conn)

UPLOAD_DIR = ROOT_DIR / 'uploads'
OUTPUT_DIR = ROOT_DIR / 'outputs'
UPLOAD_DIR.mkdir(exist_ok=True)
OUTPUT_DIR.mkdir(exist_ok=True)

app = FastAPI()
api_router = APIRouter(prefix="/api")

class VideoResponse(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str
    filename: str
    originalName: str
    size: int
    uploadedAt: str
    status: str

class TaskResponse(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str
    videoId: str
    variant: str
    profile: str
    status: str
    progress: int
    createdAt: str
    completedAt: Optional[str] = None
    errorMessage: Optional[str] = None
    outputPath: Optional[str] = None

class VideoWithTasksResponse(BaseModel):
    model_config = ConfigDict(extra="ignore")
    video: VideoResponse
    tasks: List[TaskResponse]

@api_router.post("/videos/upload")
async def upload_video(
    file: UploadFile = File(...),
    variants: str = Form(...)
):
    try:
        variant_list = json.loads(variants)
        
        if file.size > 200 * 1024 * 1024:
            raise HTTPException(status_code=400, detail="File too large. Max 200MB.")
        
        allowed_extensions = ['.mp4', '.mov', '.webm']
        file_ext = Path(file.filename).suffix.lower()
        if file_ext not in allowed_extensions:
            raise HTTPException(status_code=400, detail="Invalid file type. Only MP4, MOV, WebM allowed.")
        
        video_id = str(uuid.uuid4())
        filename = f"{video_id}{file_ext}"
        file_path = UPLOAD_DIR / filename
        
        with open(file_path, "wb") as f:
            content = await file.read()
            f.write(content)
        
        video_doc = {
            "id": video_id,
            "filename": filename,
            "originalName": file.filename,
            "size": len(content),
            "uploadedAt": datetime.now(timezone.utc).isoformat(),
            "status": "uploaded"
        }
        await db.videos.insert_one(video_doc)
        
        task_ids = []
        for variant_config in variant_list:
            task_id = str(uuid.uuid4())
            task_doc = {
                "id": task_id,
                "videoId": video_id,
                "variant": variant_config["variant"],
                "profile": variant_config["profile"],
                "status": "queued",
                "progress": 0,
                "createdAt": datetime.now(timezone.utc).isoformat(),
                "completedAt": None,
                "errorMessage": None,
                "outputPath": None
            }
            await db.tasks.insert_one(task_doc)
            task_ids.append(task_id)
            
            from worker import process_video
            task_queue.enqueue(
                process_video,
                task_id=task_id,
                video_id=video_id,
                input_path=str(file_path),
                variant=variant_config["variant"],
                profile=variant_config["profile"],
                output_dir=str(OUTPUT_DIR)
            )
        
        return {
            "success": True,
            "videoId": video_id,
            "taskIds": task_ids,
            "message": f"Video uploaded. {len(task_ids)} tasks created."
        }
    
    except json.JSONDecodeError:
        raise HTTPException(status_code=400, detail="Invalid variants format")
    except Exception as e:
        logging.error(f"Upload error: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.get("/videos", response_model=List[VideoWithTasksResponse])
async def list_videos():
    videos = await db.videos.find({}, {"_id": 0}).sort("uploadedAt", -1).to_list(100)
    
    result = []
    for video in videos:
        tasks = await db.tasks.find({"videoId": video["id"]}, {"_id": 0}).to_list(100)
        result.append({
            "video": video,
            "tasks": tasks
        })
    
    return result

@api_router.get("/tasks/{video_id}", response_model=List[TaskResponse])
async def get_video_tasks(video_id: str):
    tasks = await db.tasks.find({"videoId": video_id}, {"_id": 0}).to_list(100)
    return tasks

@api_router.get("/tasks/{task_id}/download")
async def download_task(task_id: str):
    task = await db.tasks.find_one({"id": task_id}, {"_id": 0})
    
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    
    if task["status"] != "completed":
        raise HTTPException(status_code=400, detail="Task not completed")
    
    if not task.get("outputPath"):
        raise HTTPException(status_code=404, detail="Output file not found")
    
    output_path = Path(task["outputPath"])
    if not output_path.exists():
        raise HTTPException(status_code=404, detail="Output file not found on disk")
    
    return FileResponse(
        path=output_path,
        filename=output_path.name,
        media_type="video/mp4"
    )

@api_router.post("/tasks/{task_id}/retry")
async def retry_task(task_id: str):
    task = await db.tasks.find_one({"id": task_id}, {"_id": 0})
    
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    
    if task["status"] not in ["failed", "completed"]:
        raise HTTPException(status_code=400, detail="Can only retry failed tasks")
    
    video = await db.videos.find_one({"id": task["videoId"]}, {"_id": 0})
    if not video:
        raise HTTPException(status_code=404, detail="Video not found")
    
    input_path = UPLOAD_DIR / video["filename"]
    if not input_path.exists():
        raise HTTPException(status_code=404, detail="Source video file not found")
    
    await db.tasks.update_one(
        {"id": task_id},
        {"$set": {
            "status": "queued",
            "progress": 0,
            "errorMessage": None,
            "completedAt": None
        }}
    )
    
    from worker import process_video
    task_queue.enqueue(
        process_video,
        task_id=task_id,
        video_id=task["videoId"],
        input_path=str(input_path),
        variant=task["variant"],
        profile=task["profile"],
        output_dir=str(OUTPUT_DIR)
    )
    
    return {"success": True, "message": "Task requeued"}

app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)

logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()